from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from supabase import Client
from database import get_supabase, COLUMNS, public_url

router = APIRouter(prefix="/images", tags=["images"])

# NEW (uploads): the bucket the uploaded photos are stored in
# (the dataset images stay in rf-images and rf-images-annotated)
UPLOAD_BUCKET = "rf-uploads"


# NEW (uploads): the public address of an uploaded photo
def upload_url(supabase: Client, path: str) -> str:
    # some supabase-py versions leave a trailing "?" on public URLs
    return supabase.storage.from_(UPLOAD_BUCKET).get_public_url(path).rstrip("?")


# NEW (uploads): approved uploads shaped like library items (used by kind="uploaded" and kind="all")
def list_uploads(supabase: Client, start: int, count: int, newest_first: bool) -> list[dict]:
    # RLS already hides pending/rejected rows from the public key; the filter makes it explicit
    res = (
        supabase.table("uploads")
        .select("id, path, joints, created_at")  # CHANGED: created_at added, for "Added Dec 6"
        .eq("status", "approved")
        .order("created_at", desc=newest_first)
        .order("id")
        .range(start, start + count - 1)
        .execute()
    )
    return [
        {
            "id": row["id"],
            "path": row["path"],
            "url": upload_url(supabase, row["path"]),
            "joints": row["joints"],
            "created_at": row["created_at"],  # NEW (uploads): when it was uploaded
            "source": "uploaded",
        }
        for row in res.data
    ]


@router.get("")
def list_images(
    # CHANGED: kind can now also be "uploaded" or "all" (it was only "regular" or "annotated")
    kind: Literal["regular", "annotated", "uploaded", "all"] = "regular",
    limit: int = Query(20, ge=1, le=1000),
    offset: int = Query(0, ge=0),
    supabase: Client = Depends(get_supabase),
):
    # NEW (uploads) V:  the newest approved uploads first, plus how many there are
    # (used by the minimizable "Uploaded photos" section in the library)
    if kind == "uploaded":
        upload_total = (
            supabase.table("uploads")
            .select("id", count="exact")
            .eq("status", "approved")
            .limit(1)
            .execute()
        ).count or 0
        return {"images": list_uploads(supabase, offset, limit, newest_first=True), "total": upload_total}
    # NEW (uploads) ^

    # NEW (uploads) V:  the whole library in one list: the dataset images first, then the uploads

    if kind == "all":
        # The dataset images first, then the uploads (oldest first, so the newest is the very last image)
        # Pages run straight from one into the other.
        column = COLUMNS["regular"]
        # how many of each there are, so a page can start in one and finish in the other
        regular_total = (
            supabase.table("image_pairs")
            .select(column, count="exact")
            .not_.is_(column, "null")
            .limit(1)
            .execute()
        ).count or 0
        upload_total = (
            supabase.table("uploads")
            .select("id", count="exact")
            .eq("status", "approved")
            .limit(1)
            .execute()
        ).count or 0

        images: list[dict] = []
        if offset < regular_total:
            stop = min(offset + limit, regular_total)
            res = (
                supabase.table("image_pairs")
                .select(column)
                .not_.is_(column, "null")
                .order(column)
                .range(offset, stop - 1)
                .execute()
            )
            images = [
                {"path": row[column], "url": public_url(supabase, "regular", row[column]), "source": "regular"}
                for row in res.data
            ]

        # whatever room is left on this page is filled with uploads
        room = limit - len(images)
        if room > 0 and upload_total:
            images += list_uploads(supabase, max(0, offset - regular_total), room, newest_first=False)

        # "total" lets the frontend show "page 3 of 101" and jump to the last page
        return {"images": images, "total": regular_total + upload_total}
    
    # NEW (uploads) ^

    column = COLUMNS[kind]
    res = (
        supabase.table("image_pairs")
        .select(column)
        .not_.is_(column, "null")
        .order(column)
        .range(offset, offset + limit - 1)
        .execute()
    )
    return {
        "images": [
            {"path": row[column], "url": public_url(supabase, kind, row[column])}
            for row in res.data
        ]
    }


@router.get("/pair/{path:path}")
def get_pair(path: str, supabase: Client = Depends(get_supabase)):
    res = supabase.table("image_pairs").select("*").eq("path", path).limit(1).execute()
    if not res.data:
        # NEW (uploads) V:  was: straight to the 404. Now an approved upload with this file name
        # opens too, with its joints (uploads have no annotated image).
        # not a dataset image: maybe an approved upload (random uuid file names, so no clash)
        up = (
            supabase.table("uploads")
            .select("path, joints")
            .eq("path", path)
            .eq("status", "approved")
            .limit(1)
            .execute()
        )
        if up.data:
            return {
                "regular_url": upload_url(supabase, up.data[0]["path"]),
                "annotated_url": None,
                "joints": up.data[0]["joints"],
            }
        
        # NEW (uploads) ^

        raise HTTPException(status_code=404, detail="Image not found")
    row = res.data[0]
    return {
        "regular_url": public_url(supabase, "regular", row["path"]),
        "annotated_url": (
            public_url(supabase, "annotated", row["annotated_path"])
            if row["annotated_path"] else None
        ),
    }