from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from app.api import face, admin
from app.database.connection import engine
from app.database import models

# Ensure pgvector extension exists before creating tables
try:
    with engine.connect() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        conn.commit()
    # Create tables
    models.Base.metadata.create_all(bind=engine)
except Exception as e:
    print(f"Warning: Could not initialize database schemas automatically: {e}")

app = FastAPI(
    title="High-Security Facial Auth API",
    description="Advanced biometric authentication with liveness check and twin resilience.",
    version="1.0.0"
)

# Allow external projects to integrate the SDK by enabling CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # Wildcards cannot be used with allow_credentials=True securely in some contexts
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(face.router, prefix="/api/v1/faces", tags=["Facial Biometrics"])
app.include_router(admin.router, prefix="/api/v1/admin", tags=["Dashboard Administration"])

# Mount the static directory to serve the frontend UI
app.mount("/", StaticFiles(directory="app/static", html=True), name="static")
