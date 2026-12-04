from scipy.io import loadmat
import numpy as np
import pandas as pd

#store the mat file in the data variable
data = loadmat(r"/Users/faithlin/RefFinder/server/joints_exd.mat")

#extract the joints key from the mat file
x = data['joints']

# Rearrange dimensions (since a df is 2D)
x = np.transpose(x, (2, 0, 1))

# Define joint names (so the output csv file has the joint labels)
joint_names = [
    "right_ankle", "right_knee", "right_hip",
    "left_hip", "left_knee", "left_ankle",
    "right_wrist", "right_elbow", "right_shoulder",
    "left_shoulder", "left_elbow", "left_wrist",
    "neck", "head_top"
]

# Create dictionary for DataFrame
columns = {"image": np.arange(1, x.shape[0] + 1)}

for i, joint in enumerate(joint_names):
    columns[f"{joint}_x"] = x[:, i, 0]
    columns[f"{joint}_y"] = x[:, i, 1]
    columns[f"{joint}_occluded"] = x[:, i, 2]

# Create DataFrame
df = pd.DataFrame(columns)

# Export CSV
df.to_csv(r"/Users/faithlin/RefFinder/server/joints_exd.csv", index=False) 


