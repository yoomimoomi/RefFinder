import numpy as np
import pandas as pd

# ----------------------------------------------------------------------------
# Settings
# ----------------------------------------------------------------------------
INPUT_CSV = "joints_exd.csv"
OUTPUT_CSV = "joints_lspet_normalized.csv"
MIN_TORSO_PX = 20                 # poses with a smaller torso length are flagged
IMAGE_NAME_FMT = "im{:05d}.jpg"   # verify against your actual image filenames

# ----------------------------------------------------------------------------
# Step 1: Load data and set up joint metadata
# ----------------------------------------------------------------------------
JOINTS = [
    "right_ankle", "right_knee", "right_hip",
    "left_hip", "left_knee", "left_ankle",
    "right_wrist", "right_elbow", "right_shoulder",
    "left_shoulder", "left_elbow", "left_wrist",
    "neck", "head_top",
]
IDX = {j: i for i, j in enumerate(JOINTS)}

BODY_GROUPS = {
    "right_leg": ["right_ankle", "right_knee", "right_hip"],
    "left_leg": ["left_ankle", "left_knee", "left_hip"],
    "right_arm": ["right_wrist", "right_elbow", "right_shoulder"],
    "left_arm": ["left_wrist", "left_elbow", "left_shoulder"],
    "torso_head": ["neck", "head_top"],
}
JOINT_TO_GROUP = {j: g for g, js in BODY_GROUPS.items() for j in js}

df = pd.read_csv(INPUT_CSV)

N = len(df)
print(f"Loaded {N} images")

xy_cols = [f"{j}_{a}" for j in JOINTS for a in ("x", "y")]
vis_cols = [f"{j}_visible" for j in JOINTS]

coords = df[xy_cols].to_numpy(float).reshape(-1, 14, 2).copy()   # (N, 14, 2)
visible = df[vis_cols].to_numpy(float) == 1                       # (N, 14) bool

# ----------------------------------------------------------------------------
# Step 2: Handle non-visible joints
# ----------------------------------------------------------------------------
# Sanity check: only 0/1 should appear in the flag columns
flag_values = np.unique(df[vis_cols].to_numpy(float))
print(f"Unique flag values: {flag_values}")

n_hidden = int((~visible).sum())
print(f"Non-visible joints: {n_hidden} of {visible.size} "
      f"({100 * n_hidden / visible.size:.2f}%)")
print("Visibility rate per joint:")
print(pd.Series(visible.mean(axis=0), index=JOINTS).round(4).to_string())

# Replace placeholder coordinates with NaN so they can't corrupt the math
coords[~visible] = np.nan

# ----------------------------------------------------------------------------
# Step 3: Normalize (origin = mid-hip, scale = torso length, y up)
# ----------------------------------------------------------------------------
def normalize(coords):
    """coords: (N, 14, 2) in pixels, NaN for non-visible joints.
    Returns normalized coords (N, 14, 2) and torso length in pixels (N,).
    A pose missing a hip or the neck comes out entirely NaN."""
    mid_hip = (coords[:, IDX["right_hip"]] + coords[:, IDX["left_hip"]]) / 2   # (N, 2)
    neck = coords[:, IDX["neck"]]
    torso_len = np.linalg.norm(neck - mid_hip, axis=1)                         # (N,)
    torso_len = np.where(torso_len > 0, torso_len, np.nan)                     # avoid divide-by-zero

    out = (coords - mid_hip[:, None, :]) / torso_len[:, None, None]
    out[:, :, 1] *= -1     # flip y so "up" is positive
    return out, torso_len


norm, torso_len = normalize(coords)

can_normalize = np.isfinite(torso_len)
pose_ok = can_normalize & (torso_len > MIN_TORSO_PX)

print("\nTorso length percentiles (px) [0, 1, 50, 99, 100]:")
print(np.nanpercentile(torso_len, [0, 1, 50, 99, 100]))
print(f"Poses that cannot be normalized (hidden hip/neck): {int((~can_normalize).sum())}")
print(f"Poses with torso < {MIN_TORSO_PX}px: {int((can_normalize & (torso_len <= MIN_TORSO_PX)).sum())}")
print(f"Usable poses (pose_ok): {int(pose_ok.sum())} of {N}")

# ----------------------------------------------------------------------------
# Step 4: Long format, keeping only visible joints from normalizable poses
# ----------------------------------------------------------------------------
image_id = df["image"].to_numpy()

df_norm = pd.DataFrame({
    "image_id": np.repeat(image_id, 14),
    "image": np.repeat([IMAGE_NAME_FMT.format(int(i)) for i in image_id], 14),
    "joint": np.tile(JOINTS, N),
    "x": norm[:, :, 0].ravel(),
    "y": norm[:, :, 1].ravel(),
    "visible": visible.ravel(),
    "torso_len": np.repeat(torso_len, 14),
    "pose_ok": np.repeat(pose_ok, 14),
})
df_norm["group"] = df_norm["joint"].map(JOINT_TO_GROUP)

# Keep only visible joints. Joints from poses that could not be normalized have
# NaN x/y, so they are dropped here too.
n_before = len(df_norm)
df_norm = df_norm[df_norm["visible"] & df_norm[["x", "y"]].notna().all(axis=1)]
df_norm = df_norm.drop(columns="visible").reset_index(drop=True)
print(f"\nKept {len(df_norm)} of {n_before} joint rows (visible and normalizable)")

# ----------------------------------------------------------------------------
# Step 5: Save
# ----------------------------------------------------------------------------
df_norm.to_csv(OUTPUT_CSV, index=False, float_format="%.4f")
print(f"Saved {len(df_norm)} rows to {OUTPUT_CSV}")