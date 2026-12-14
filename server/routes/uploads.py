# What is NEW or CHANGED here compared with the first version of this file (search for "uploads"):
#   NEW      anyone can upload without a key; a group key can be required with UPLOAD_REQUIRE_KEY
#   NEW      new uploads are approved at once (UPLOAD_AUTO_APPROVE), they used to wait as 'pending'
#   NEW      each joint also stores its group and parent, and an optional z (depth), like the dataset's joints
#   NEW      GET /uploads/config tells the frontend whether to ask for a key
"""POST /uploads: add a photo and its joints to the library.

The browser finds the 14 joints with MediaPipe and sends them with a JPEG of the photo. This route
is the only thing that can write: it validates everything, stores the file in the rf-uploads bucket
and the pose in the uploads table using the SECRET key.

Who may upload (server/.env locally, and Project Settings -> Environment Variables on Vercel):
  UPLOAD_REQUIRE_KEY=false   anyone can upload (default)
  UPLOAD_REQUIRE_KEY=true    only people who send the group's key (X-Upload-Key header)
  UPLOAD_KEY=<a long random string you share with your group>   needed when the key is required
  UPLOAD_AUTO_APPROVE=true   new uploads show in the library at once (default); false = 'pending'
  SUPABASE_URL, SUPABASE_SECRET_KEY   always needed; the secret key is from Supabase -> Project
                                      Settings -> API Keys and must never go in client code or in
                                      a variable that starts with VITE_.
Changes to these variables take effect after a redeploy.
"""

import base64
import binascii
import hmac
import os
import threading
import uuid
import numpy as np
import io
 
from PIL import Image, UnidentifiedImageError
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field
from supabase import Client, create_client

router = APIRouter(prefix="/uploads", tags=["uploads"])

BUCKET = "rf-uploads"
MAX_IMAGE_BYTES = 1_500_000      # the browser sends a 1600 px JPEG, normally 200-600 KB    
MIN_TORSO_PX = 15                # smaller than this and the pose is not usable
MAX_NORMALIZED = 20              # the dataset's largest value is about 11 torso lengths
MAX_INPUT_BYTES = 10_000_000
MAX_IMAGE_DIMENSION = 1600
JPEG_QUALITY = 90

# Same order as the search and the frontend export
JOINT_NAMES = [
    "right_ankle", "right_knee", "right_hip", "left_hip", "left_knee", "left_ankle",
    "right_wrist", "right_elbow", "right_shoulder", "left_shoulder", "left_elbow", "left_wrist",
    "neck", "head_top",
]
R_HIP, L_HIP, NECK = 2, 3, 12

# NEW: the same group and parent for every joint as the dataset's image_skeletons (identical on all 2000 rows),
# so an uploaded pose has exactly the same shape as a dataset pose.
JOINT_META = {
    "neck": ("torso_head", None),
    "head_top": ("torso_head", "neck"),
    "right_hip": ("right_leg", "neck"),
    "right_knee": ("right_leg", "right_hip"),
    "right_ankle": ("right_leg", "right_knee"),
    "left_hip": ("left_leg", "right_hip"),
    "left_knee": ("left_leg", "left_hip"),
    "left_ankle": ("left_leg", "left_knee"),
    "right_shoulder": ("right_arm", "neck"),
    "right_elbow": ("right_arm", "right_shoulder"),
    "right_wrist": ("right_arm", "right_elbow"),
    "left_shoulder": ("left_arm", "neck"),
    "left_elbow": ("left_arm", "left_shoulder"),
    "left_wrist": ("left_arm", "left_elbow"),
}


class Upload(BaseModel):
    image: str                                                          # base64 of a JPEG, no data: prefix
    # CHANGED: was list[tuple[float, float]]. Each joint can now be [x, y] or [x, y, z].

    joints: list[list[float]] = Field(min_length=14, max_length=14)   # [x, y] or [x, y, z]: pixels, y pointing UP, z toward the camera
    visible: list[bool] = Field(min_length=14, max_length=14)


# --- checks -------------------------------------------------------------------------------
# NEW: reads an on/off setting from the environment. Unset or blank uses the default.
def flag(name: str, default: str) -> bool:
    value = os.environ.get(name, "").strip().lower()
    if not value:                                                       # unset or blank: use the default
        value = default
    return value in ("1", "true", "yes", "on")


# Key is only checked when UPLOAD_REQUIRE_KEY=true, so by default anyone can upload
def check_key(supplied):
    if not flag("UPLOAD_REQUIRE_KEY", "false"):
        return                                                          # open to everyone
    expected = os.environ.get("UPLOAD_KEY")
    if not expected:
        raise HTTPException(status_code=503, detail="Group uploads are not set up on this server")
    if not supplied or not hmac.compare_digest(supplied.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Wrong upload key")


def decode_jpeg(encoded: str) -> bytes:
    if len(encoded) > MAX_INPUT_BYTES * 4 // 3 + 16:
        raise HTTPException(status_code=413, detail="Image is too large")

    try:
        data = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=422, detail="image is not valid base64")

    if len(data) > MAX_INPUT_BYTES:
        raise HTTPException(status_code=413, detail="Image is too large")

    if not data.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=415, detail="Only JPEG images are accepted")

    return data

# Resize and compress a JPEG when needed, preserving its aspect ratio.
def process_image(data: bytes) -> bytes:

    try:
        with Image.open(io.BytesIO(data)) as img:
            if img.format != "JPEG":
                raise HTTPException(status_code=415, detail="Only JPEG images are accepted")

            img.verify()

        with Image.open(io.BytesIO(data)) as img:
            img = img.convert("RGB")

    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, ValueError):
        raise HTTPException(status_code=415, detail="Invalid JPEG image")

    width, height = img.size

    # Keep original if it already meets both limits
    if len(data) <= MAX_IMAGE_BYTES and max(width, height) <= MAX_IMAGE_DIMENSION:
        return data

    # Resize proportionally, NEVER enlarging the image
    scale = min(1.0, MAX_IMAGE_DIMENSION / max(width, height))
    new_size = (round(width * scale), round(height * scale))

    if new_size != img.size:
        img = img.resize(new_size, Image.Resampling.LANCZOS)

    # Try progressively lower JPEG quality
    for quality in range(JPEG_QUALITY, 39, -5):
        output = io.BytesIO()
        img.save(output, format="JPEG", quality=quality, optimize=True)
        result = output.getvalue()

        if len(result) <= MAX_IMAGE_BYTES:
            return result

    raise HTTPException(
        status_code=413,
        detail="Image cannot be compressed sufficiently"
    )



# CHANGED: was: [x, y] only, stored as x, y and visible.
# Now it also takes [x, y, z] (depth) and stores group and parent, so an upload has the same
# shape as a row of image_skeletons.
def normalized_joints(points, visible) -> dict:
    # Pixel joints -> the dataset's convention (hip midpoint is 0,0, torso length 1, y up).
    # Each point is [x, y] or [x, y, z]. z (depth, larger = closer to the camera) is shifted and
    # scaled the same way, and is only stored when every point has it.
    if len(visible) != 14 or any(len(p) not in (2, 3) for p in points) or len({len(p) for p in points}) != 1:
        raise HTTPException(status_code=422, detail="joints must be 14 [x, y] or [x, y, z] points")
    pts = np.array(points, dtype=float)
    if pts.shape[0] != 14 or not np.isfinite(pts).all():
        raise HTTPException(status_code=422, detail="joints must be 14 finite points")
    hip = (pts[R_HIP] + pts[L_HIP]) / 2
    torso = float(np.linalg.norm(pts[NECK, :2] - hip[:2]))               # torso length is measured in x and y only
    if torso < MIN_TORSO_PX:
        raise HTTPException(status_code=422, detail="The person is too small in the photo to use")
    norm = (pts - hip) / torso
    if np.abs(norm).max() > MAX_NORMALIZED:
        raise HTTPException(status_code=422, detail="That pose does not look right")
    stored = {}
    for i, name in enumerate(JOINT_NAMES):
        joint = {"x": round(float(norm[i, 0]), 4), "y": round(float(norm[i, 1]), 4)}
        if norm.shape[1] == 3:
            joint["z"] = round(float(norm[i, 2]), 4)
        joint["group"], joint["parent"] = JOINT_META[name]
        joint["visible"] = bool(visible[i])
        stored[name] = joint
    return stored


# --- the write client (secret key, created on first use) ------------------------------------
_state: dict = {}
_lock = threading.Lock()


def service_client() -> Client:
    if "client" not in _state:
        with _lock:
            if "client" not in _state:
                url, key = os.environ.get("SUPABASE_URL"), os.environ.get("SUPABASE_SECRET_KEY")
                if not url or not key:
                    raise HTTPException(status_code=503, detail="Uploads are not turned on for this server")
                _state["client"] = create_client(url, key)
    return _state["client"]


# --- route --------------------------------------------------------------------------------
@router.post("", status_code=201)
def add_upload(body: Upload, x_upload_key: str | None = Header(default=None)):
    check_key(x_upload_key)
    data = decode_jpeg(body.image)
    data = process_image(data)
    stored = normalized_joints(body.joints, body.visible)

# NEW (uploads): new uploads are approved at once (it was always 'pending'). Set UPLOAD_AUTO_APPROVE=false to review them.
    status = "approved" if flag("UPLOAD_AUTO_APPROVE", "true") else "pending"
    client = service_client()
    path = f"{uuid.uuid4().hex}.jpg"                                    # random, so it cannot be guessed

    try:
        client.storage.from_(BUCKET).upload(path, data, {"content-type": "image/jpeg", "upsert": "false"})
    except Exception:
        raise HTTPException(status_code=502, detail="Could not store the photo")

    try:
        res = client.table("uploads").insert({"path": path, "joints": stored, "status": status}).execute()
    except Exception:
        try:
            client.storage.from_(BUCKET).remove([path])                 # do not leave a photo with no row
        except Exception:
            pass
        raise HTTPException(status_code=502, detail="Could not save the pose")

    return {"id": res.data[0]["id"], "path": path, "status": status}


# NEW: lets the frontend know whether to show the group key field
@router.get("/config")
def upload_config():
    """Lets the frontend know whether to ask for a key."""
    return {"requires_key": flag("UPLOAD_REQUIRE_KEY", "false")}