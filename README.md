# RefFinder

RefFinder is an app to help artists and creatives find references to study anatomy and hone their craft.

[https://ref-finder-omega.vercel.app/](https://ref-finder-omega.vercel.app/)

---

![Project Screenshot](client/public/reffinder.png)

---

Table of Contents

1. [RefFinder](#RefFinder)
   - [Key features](#features)
   - [Tech Stack](#stack)
2. [Getting started](#getting-started)
   - [Prerequisites](#prerequisites)
   - [Setup](#setup)
   - [Layout](#layout)
3. [Credits](#credits)

## Features

1. **Find references.** Build a pose on the mannequin by dragging any of its 14 joints; each bone follows your cursor as you move it. For finer control, use the slider panel to set exact X, Y, and Z rotation for each joint, or start from one of three preset poses. Once your pose is set, the RefFinder finds real-life photos that match it.
2. **Save your references** Keep the references you want to revisit by saving them. They're stored in your browser, so you can preview them anytime from the Saved tab.
3. **Share your own photos.** Help grow the database by uploading your photos in the Upload tab. Each image is analyzed with MediaPipe to extract its pose, so other users can discover and use it as a reference.

## Stack

- **Client** — React 19 + Vite, Tailwind CSS v4, `@react-three/fiber` / `drei` / `three` for the 3D viewport, `lucide-react` icons.
- **Server** — FastAPI (Python 3.12), NumPy and scikit-learn for pose matching, Supabase for image storage and skeleton data.
- **Data** — the [Leeds Sports Pose dataset](http://sam.johnson.io/research/lsp.html) (2,000 photos, 14 annotated joints each). See [Credits](#credits).

## Getting started

### Prerequisites

- Node.js 20+ and npm
- Python 3.12
- A Supabase project with the `image_pairs` and `image_skeletons` tables/views and the `rf-images` / `rf-images-annotated` storage buckets

### Backend

```bash
cd server
python -m venv .venv
.venv\Scripts\activate        # macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env           # then fill in SUPABASE_URL and SUPABASE_KEY
uvicorn main:app --reload --port 8000
```

The API is then at `http://localhost:8000`, with interactive docs at `http://localhost:8000/docs`. `GET /health/supabase` is the quickest way to confirm your credentials, tables and buckets are reachable.

For notebook and data-prep work (pandas, scipy, Jupyter), install `requirements-dev.txt` instead.

### Frontend

```bash
cd client
npm install
npm run dev
```

Vite serves the app on `http://localhost:5173`, which is already in the backend's CORS allowlist. By default the pose search calls the deployed backend; point it at your local server with a `client/.env.local`:

```
VITE_API_URL=http://localhost:8000
```

Other scripts: `npm run build`, `npm run preview`, `npm run lint`.

## Layout

```
client/                 React + Vite frontend
  src/components/
    pose-finder.jsx     Top-level UI: workspace, library and saved views
    viewport.jsx        3D mannequin, rig, joint dragging, rotation sliders
    pose-export.jsx     Converts rotations to LSP joints and calls POST /pose
    image-library.jsx   Paginated browser for the full image library
    upload-page.jsx     Photo upload plus a paginated grid of uploaded photos
    saved-images.jsx    Bookmarked references (localStorage)
    image-viewer.jsx    Full-size image modal
  src/assets/
    mannequin.fbx       Mannequin mesh, split into limb/body parts for skinning

server/                 FastAPI backend
  main.py               App setup, CORS, router registration
  database.py           Supabase client, storage buckets, public URL helper
  routes/pose.py        Nearest-neighbor pose search
  routes/images.py      Image listing and regular/annotated pairs
  routes/joints.py      Raw joint annotations for one image
  routes/health.py      Service, Supabase and image-URL health checks
  joints.csv            Raw LSP joint annotations
  joints_normalized.csv Hip-centered, torso-normalized joints (long format)
  notebook/             Exploration of the pose matching approach
```

Joints are always in LSP order: right ankle, right knee, right hip, left hip, left knee, left ankle, right wrist, right elbow, right shoulder, left shoulder, left elbow, left wrist, neck, head top.

## Credits

Pose data and photographs come from the Leeds Sports Pose dataset by Sam Johnson and Mark Everingham.

> Sam Johnson and Mark Everingham. "Clustered Pose and Nonlinear Appearance Models for Human Pose Estimation." In *Proceedings of the 21st British Machine Vision Conference* (BMVC 2010). doi:10.5244/C.24.12
