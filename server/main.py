from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from routes import images, health, joints, pose, uploads

app = FastAPI(title="Supabase Python Backend")

origins = [
    "http://localhost:5173",
    "http://localhost:3000",
    "https://ref-finder-omega.vercel.app",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(images.router)
app.include_router(health.router)
app.include_router(pose.router)
app.include_router(uploads.router) # new router for image uploads


@app.get("/")
async def root():
    return {"message": "Hello World"}