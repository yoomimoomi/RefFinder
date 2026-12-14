"""POST /pose using scikit-learn's NearestNeighbors.

The frontend sends the mannequin's 14 joint positions in LSP order. They are normalized
like the data in Supabase (hip midpoint = origin, neck-to-hip-midpoint = 1 unit, y up),
turned into features, and matched against every skeleton in the image_skeletons view.

NEW (uploads): the approved photos in the uploads table are matched too, right next to the
2000 dataset images. Search this file for "NEW (uploads)" to see every change.

Save as routes/pose.py (replacing the numpy version). Needs: pip install scikit-learn numpy
"""
import logging  # NEW (uploads): used to report an upload problem without breaking the search
import threading

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sklearn.metrics import pairwise_distances
from sklearn.neighbors import NearestNeighbors
from supabase import Client

from database import get_supabase, public_url

router = APIRouter(prefix="/pose", tags=["pose"])

# --- settings -----------------------------------------------------------------------------
MODE = "hybrid"   # "coords" (joint positions), "directions" (bone angles) or "hybrid" (both)
ALPHA = 0.25       # hybrid only: weight of the positions (1 - ALPHA goes to the bone angles) MODIFIED from 0.5->0.25 # 25% joint positions, 75% bone angles
MIRROR = True    # True also searches left-right flipped copies; results then say "mirrored" Modified: TURNED ON. Doubles effective dataset to 4,000 poses
PAGE = 1000       # Supabase returns at most 1000 rows per request
PAIRS_CHUNK = 100 # names per image_pairs .in_() query, keeps the request URL short

# NEW (uploads): where the uploaded photos live (same bucket the /images route uses)
UPLOAD_BUCKET = "rf-uploads"

# Must match the order the frontend sends pose-export.jsx and the dataset
JOINT_NAMES = [
    "right_ankle", "right_knee", "right_hip", "left_hip", "left_knee", "left_ankle",
    "right_wrist", "right_elbow", "right_shoulder", "left_shoulder", "left_elbow", "left_wrist",
    "neck", "head_top",
]

IDX = {name: i for i, name in enumerate(JOINT_NAMES)}

R_HIP, L_HIP, NECK = IDX["right_hip"], IDX["left_hip"], IDX["neck"]
R_KNEE, L_KNEE = IDX["right_knee"], IDX["left_knee"]
R_ANKLE, L_ANKLE = IDX["right_ankle"], IDX["left_ankle"]

# child -> parent, the same tree as the mannequin
TREE = {
    "head_top": "neck", "right_shoulder": "neck", "left_shoulder": "neck",
    "right_elbow": "right_shoulder", "right_wrist": "right_elbow",
    "left_elbow": "left_shoulder", "left_wrist": "left_elbow",
    "right_hip": "neck", "left_hip": "neck",
    "right_knee": "right_hip", "right_ankle": "right_knee",
    "left_knee": "left_hip", "left_ankle": "left_knee",
}
BONES = list(TREE)
MIRROR_ORDER = [5, 4, 3, 2, 1, 0, 11, 10, 9, 8, 7, 6, 12, 13]   # swaps every left joint with its right one


# NEW (uploads) V

# Add near BONES = list(TREE)
JOINT_WEIGHTS = np.array([
    2.2, 2.2, 1.0,  # right_ankle, right_knee, right_hip
    1.0, 2.2, 2.2,  # left_hip, left_knee, left_ankle
    1.2, 1.0, 1.0,  # right_wrist, right_elbow, right_shoulder
    1.0, 1.0, 1.2,  # left_shoulder, left_elbow, left_wrist
    1.0, 0.6,       # neck, head_top (head tilt shouldn't dominate)
])

BONE_WEIGHTS = np.array([
    2.2 if ("knee" in b or "ankle" in b) else 1.0
    for b in BONES
])

# NEW (uploads)  ^

class Pose(BaseModel):
    # 14 joints in LSP order, mannequin model space (y up)
    joints: list[tuple[float, float, float]] = Field(min_length=14, max_length=14)
    offset: int = Field(0, ge=0)
    limit: int = Field(24, ge=1, le=100)


# Features Here
def normalize(X: np.ndarray) -> np.ndarray:
    # (N, 14, 2) -> hip-centered, torso length 1. Raises ValueError for a degenerate pose.
    hip = (X[:, R_HIP] + X[:, L_HIP]) / 2
    scale = np.linalg.norm(X[:, NECK] - hip, axis=1)
    if (scale < 1e-6).any():
        raise ValueError("neck is on the hip midpoint, cannot normalize")
    return (X - hip[:, None, :]) / scale[:, None, None]

# NEW (uploads)
def coords(X: np.ndarray) -> np.ndarray:
    return (X * JOINT_WEIGHTS[None, :, None]).reshape(len(X), -1)

# NEW (uploads)
def directions(X: np.ndarray) -> np.ndarray:
    v = np.stack([X[:, IDX[c]] - X[:, IDX[TREE[c]]] for c in BONES], axis=1)
    v = v / (np.linalg.norm(v, axis=2, keepdims=True) + 1e-9)
    return (v * BONE_WEIGHTS[None, :, None]).reshape(len(X), -1)

def block_scale(F: np.ndarray) -> float:
    # Typical size of a feature block, so two blocks can be mixed on equal footing.
    return float(np.sqrt(((F - F.mean(0)) ** 2).sum(1).mean()))

# NEW (uploads)
def sitting_features(X: np.ndarray) -> np.ndarray:
        # Captures leg elevation relative to hips and knee bend sharpness (6 nums).
        # Normalized X is already centered at hip midpoint (0, 0) with y pointing UP
        r_knee_y = X[:, R_KNEE, 1]
        l_knee_y = X[:, L_KNEE, 1]
        r_ankle_y = X[:, R_ANKLE, 1]
        l_ankle_y = X[:, L_ANKLE, 1]

        # Cosine of knee bend angle (thigh dot shin)
        def knee_bend(hip_i, knee_i, ankle_i):
            thigh = X[:, hip_i] - X[:, knee_i]
            shin = X[:, ankle_i] - X[:, knee_i]
            thigh_u = thigh / (np.linalg.norm(thigh, axis=1, keepdims=True) + 1e-9)
            shin_u = shin / (np.linalg.norm(shin, axis=1, keepdims=True) + 1e-9)
            return (thigh_u * shin_u).sum(axis=1)

        r_bend = knee_bend(R_HIP, R_KNEE, R_ANKLE)
        l_bend = knee_bend(L_HIP, L_KNEE, L_ANKLE)

        return np.stack([r_knee_y, l_knee_y, r_ankle_y, l_ankle_y, r_bend, l_bend], axis=1)
# NEW (uploads)

class PoseIndex:
    # NEW (uploads) (uploads): now also gets `sources` ("dataset" or "upload" for each pose) and a `signature`
    # that says which uploads were in the index when it was built (see upload_signature below)
    def __init__(self, names: list[str], poses: np.ndarray, sources: list[str], signature: tuple):
        db = np.concatenate([poses, poses[:, MIRROR_ORDER] * np.array([-1.0, 1.0])]) if MIRROR else poses
        self.names, self.n = names, len(poses)

        # NEW (uploads) V
        self.source_of = dict(zip(names, sources))   # image name -> "dataset" or "upload"
        self.signature = signature
        # NEW (uploads) ^

        self._sc, self._sd, self._ss = block_scale(coords(db)), block_scale(directions(db)), block_scale(sitting_features(db))
        features = self.features(db)
        self.nn = NearestNeighbors(algorithm="brute", metric="euclidean").fit(features)

        # distance between two unrelated poses, used to turn a distance into a 0-100 display score
        sample = features[:: max(1, len(features) // 200)]
        self.typical = float(np.median(pairwise_distances(sample, features)))

    def features(self, X: np.ndarray) -> np.ndarray:
            c = coords(X) / self._sc
            d = directions(X) / self._sd
            s = sitting_features(X) / self._ss

            # 25% raw positions, 45% bone angles, 30% leg elevation & knee fold
            return np.hstack([np.sqrt(0.25) * c, np.sqrt(0.45) * d, np.sqrt(0.30) * s])

    # NEW (uploads)
    def search(self, query: np.ndarray):
        # query: (14, 2) normalized joints. Returns (image, distance, mirrored) for every unique image, closest first.
        dist, idx = self.nn.kneighbors(self.features(query[None]), n_neighbors=self.nn.n_samples_fit_)

        seen = set()
        results = []
        for i, d in zip(idx[0], dist[0]):
            name = self.names[i % self.n]
            if name in seen:
                continue
            seen.add(name)
            results.append((name, float(d), bool(i >= self.n)))

        return results


# loading (once)
_state: dict = {}
_lock = threading.Lock()


# NEW (uploads) V
def has_full_pose(joints) -> bool:
    # # True if all 14 joints have a numeric x and y, so one odd row cannot break the whole search.
    try:
        return all(
            isinstance(joints[j]["x"], (int, float)) and isinstance(joints[j]["y"], (int, float))
            for j in JOINT_NAMES
        )
    except (KeyError, TypeError):
        return False


def fetch_uploads(supabase: Client) -> list[dict]:
    # The approved uploads, as {"image": file name in rf-uploads, "joints": ...} like the dataset rows.
    try:
        rows, offset = [], 0
        while True:
            res = (
                supabase.table("uploads")
                .select("path, joints")
                .eq("status", "approved")
                .order("created_at")
                .order("id")
                .range(offset, offset + PAGE - 1)
                .execute()
            )
            rows += res.data
            if len(res.data) < PAGE:
                break
            offset += PAGE
    except Exception:
        # uploads are a bonus: if they cannot be read, the search still works on the dataset
        logging.warning("Could not read the uploads table for the pose search", exc_info=True)
        return []
    return [{"image": r["path"], "joints": r["joints"]} for r in rows if has_full_pose(r["joints"])]


def upload_signature(supabase: Client) -> tuple:
    # (how many approved uploads, the NEW (uploads)est one's time). Cheap to ask on every request;
    # when it changes, a photo was added or removed, so the index is rebuilt to include it.
    try:
        res = (
            supabase.table("uploads")
            .select("created_at", count="exact")
            .eq("status", "approved")
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
    except Exception:
        logging.warning("Could not check the uploads table for the pose search", exc_info=True)
        return (0, None)
    return (res.count or 0, res.data[0]["created_at"] if res.data else None)


def upload_url(supabase: Client, path: str) -> str:
    return supabase.storage.from_(UPLOAD_BUCKET).get_public_url(path).rstrip("?")
# NEW (uploads) ^


def fetch_poses(supabase: Client):
    rows, offset = [], 0
    while True:
        res = (
            supabase.table("image_skeletons")
            .select("image, joints")
            .order("image")
            .range(offset, offset + PAGE - 1)
            .execute()
        )
        rows += res.data
        if len(res.data) < PAGE:
            break
        offset += PAGE
    if not rows:
        raise HTTPException(status_code=503, detail="No skeletons found in image_skeletons")
    
    # NEW (uploads) V  the approved uploads join the pool, after the 2000 dataset poses
    uploads = fetch_uploads(supabase)
    sources = ["dataset"] * len(rows) + ["upload"] * len(uploads)
    rows = rows + uploads
    # NEW (uploads) ^

    names = [r["image"] for r in rows]
    poses = np.array([[[r["joints"][j]["x"], r["joints"][j]["y"]] for j in JOINT_NAMES] for r in rows])
    return names, poses, sources  # NEW (uploads) (uploads): also returns where each pose came from


def get_index(supabase: Client) -> PoseIndex:
    # NEW (uploads) V  was: build the index once and keep it forever. Now it is rebuilt whenever
    # the set of approved uploads has changed, so a new photo can be found right after it is added.
    signature = upload_signature(supabase)
    index = _state.get("index")
    if index is None or index.signature != signature:
        with _lock:                       # two first requests at once should  NOT both load
            index = _state.get("index")
            if index is None or index.signature != signature:
                names, poses, sources = fetch_poses(supabase)
                _state["index"] = PoseIndex(names, poses, sources, signature)
    return _state["index"]
    # NEW (uploads) ^


# Route 
@router.post("")
def find_similar(body: Pose, supabase: Client = Depends(get_supabase)):
    points = np.array([j[:2] for j in body.joints], dtype=float)  # the dataset is 2D, so z is dropped
    try:
        query = normalize(points[None])[0]
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))

    index = get_index(supabase)
    ranked = index.search(query)
    found = ranked[body.offset : body.offset + body.limit]

    matched = [name for name, _, _ in found]

    # NEW (uploads) V  only the dataset images have rows in image_pairs (annotated versions)
    dataset_matched = [name for name in matched if index.source_of[name] == "dataset"]
    annotated = {}
    for start in range(0, len(dataset_matched), PAIRS_CHUNK):
        chunk = dataset_matched[start : start + PAIRS_CHUNK]
        pairs = supabase.table("image_pairs").select("path, annotated_path").in_("path", chunk).execute()
        annotated.update({r["path"]: r["annotated_path"] for r in pairs.data})
    # NEW (uploads) ^

    return {
        "total": len(ranked),
        "matches": [
            {
                "image": name,
                "distance": round(d, 4),
                "score": round(100 * np.exp(-((d / index.typical) ** 2) * 0.7)),  # display number only
                "mirrored": mirrored,
                "source": index.source_of[name],  # NEW (uploads): "dataset" or "upload"

                # NEW (uploads): uploaded photos are in the rf-uploads bucket, dataset images in rf-images
                "url": public_url(supabase, "regular", name) if index.source_of[name] == "dataset" else upload_url(supabase, name),

                # NEW (uploads): uploads have no annotated version, so this stays None for them
                "annotated_url": public_url(supabase, "annotated", annotated[name]) if annotated.get(name) else None,
            }
            for name, d, mirrored in found
        ]
    }