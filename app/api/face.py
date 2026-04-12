from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import select

from app.database.connection import get_db
from app.database import models
from app.services import crypto, anti_spoofing, face_recognition
from app.api.auth import create_access_token, decode_access_token
from app.config import settings
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

import cv2
import numpy as np
import uuid
import time
from datetime import datetime

router = APIRouter()
security = HTTPBearer()

# Memory store for active challenges {uuid: timestamp}
active_challenges = {}
CHALLENGE_TIMEOUT_SECONDS = 15

@router.get("/request-challenge")
def request_liveness_challenge():
    """Hand a unique token to the frontend to prove it ran the MediaPipe timeout loop."""
    token = str(uuid.uuid4())
    active_challenges[token] = time.time()
    
    # Clean up expired tokens to prevent memory leak
    expired = [k for k, v in active_challenges.items() if time.time() - v > CHALLENGE_TIMEOUT_SECONDS * 2]
    for k in expired:
        del active_challenges[k]
        
    return {"liveness_token": token}

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security), db: Session = Depends(get_db)):
    token = credentials.credentials
    payload = decode_access_token(token)
    if payload is None:
        raise HTTPException(status_code=401, detail="Invalid token")
        
    user_id = payload.get("user_id")
    if user_id is not None:
        user = db.query(models.User).filter(models.User.id == user_id).first()
    else:
        # Fallback for old tokens (scan due to non-deterministic Fernet)
        email = payload.get("sub")
        if email is None:
            raise HTTPException(status_code=401, detail="Invalid token payload")
        users = db.query(models.User).all()
        user = next((u for u in users if crypto.decrypt(u.encrypted_email) == email), None)
        
    if user is None:
        raise HTTPException(status_code=401, detail="User not found")
    return user

async def parse_image(file: UploadFile) -> np.ndarray:
    contents = await file.read()
    nparr = np.frombuffer(contents, np.uint8)
    img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=400, detail="Invalid image file format")
    return img

@router.get("/me")
async def get_me(current_user: models.User = Depends(get_current_user)):
    return {
        "user_id": current_user.id,
        "email": crypto.decrypt(current_user.encrypted_email),
        "name": crypto.decrypt(current_user.encrypted_full_name)
    }

@router.post("/register-face")
async def register_face(
    email: str = Form(...),
    full_name: str = Form(...),
    liveness_token: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db)
):
    # 0. API Liveness Token Check
    if liveness_token not in active_challenges:
        raise HTTPException(status_code=403, detail="Missing or invalid Liveness Token. Spoof blocked.")
        
    issue_time = active_challenges.pop(liveness_token)
    if time.time() - issue_time > CHALLENGE_TIMEOUT_SECONDS:
        raise HTTPException(status_code=403, detail="Liveness Token Expired (Took too long). Spoof blocked.")

    enc_email = crypto.encrypt(email)
    
    # Check if user exists
    existing_user = db.query(models.User).filter(models.User.encrypted_email == enc_email).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")

    img = await parse_image(file)
    
    # 1. Anti-Spoofing Check (OpenCV Blur Detection)
    is_real, spoof_score = anti_spoofing.check_liveness(img)
    if not is_real:
        raise HTTPException(status_code=403, detail=f"Liveness check failed (2D Screen detected). Score: {spoof_score}")
        
    # 2. Extract Embedding
    try:
        embedding = face_recognition.extract_face_embedding(img)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
        
    # 3. DB Insert
    new_user = models.User(
        encrypted_email=enc_email,
        encrypted_full_name=crypto.encrypt(full_name)
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    
    new_encoding = models.FaceEncoding(
        user_id=new_user.id,
        embedding=embedding.tolist()
    )
    db.add(new_encoding)
    
    # Log Registration
    db.add(models.AuthLog(
        user_id=new_user.id, status="SUCCESS", 
        similarity_score=1.0, message="Subject Enrollment"
    ))
    db.commit()
    
    return {"message": "User registered successfully", "user_id": new_user.id}


@router.post("/authenticate-face")
async def authenticate_face(
    liveness_token: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db)
):
    # 0. API Liveness Token Check
    if liveness_token not in active_challenges:
        db.add(models.AuthLog(status="SPOOF_DETECTED", message="No Active Liveness Token Found"))
        db.commit()
        raise HTTPException(status_code=403, detail="Spoof blocked: Raw REST API hit detected.")
        
    issue_time = active_challenges.pop(liveness_token)
    if time.time() - issue_time > CHALLENGE_TIMEOUT_SECONDS:
        db.add(models.AuthLog(status="SPOOF_DETECTED", message="Liveness Token timeout span exceeded"))
        db.commit()
        raise HTTPException(status_code=403, detail="Spoof blocked: Liveness execution timeout.")

    img = await parse_image(file)
    
    # Anti-spoofing
    is_real, spoof_score = anti_spoofing.check_liveness(img)
    if not is_real:
        db.add(models.AuthLog(status="SPOOF_DETECTED", message=f"OpenCV Blur/2D Metric False: {spoof_score}"))
        db.commit()
        raise HTTPException(status_code=403, detail="Spoofing attack detected (2D Image).")
        
    try:
        incoming_embedding = face_recognition.extract_face_embedding(img)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
        
    # DB Search
    closest_match = db.query(models.FaceEncoding).order_by(
        models.FaceEncoding.embedding.cosine_distance(incoming_embedding.tolist())
    ).first()
    
    if not closest_match:
        db.add(models.AuthLog(status="FAILED_MATCH", message="No faces in database"))
        db.commit()
        raise HTTPException(status_code=401, detail="Authentication failed. No faces in database.")
        
    cosine_sim = face_recognition.calculate_cosine_similarity(
        np.array(closest_match.embedding), incoming_embedding
    )
    
    if cosine_sim < settings.TWIN_COSINE_THRESHOLD:
        db.add(models.AuthLog(
            user_id=closest_match.user_id, status="FAILED_MATCH",
            similarity_score=cosine_sim, message="Threshold rejected"
        ))
        db.commit()
        raise HTTPException(status_code=401, detail="Authentication failed. Identity not verified.")

        
    # Continuous learning updates the baseline to combat facial aging
    if cosine_sim >= settings.CONTINUOUS_LEARNING_THRESHOLD:
        old_vec = np.array(closest_match.embedding)
        # Momentum-based moving average
        new_vec = old_vec * 0.95 + incoming_embedding * 0.05
        new_vec = new_vec / np.linalg.norm(new_vec) # Normalize back to sphere surface
        
        closest_match.embedding = new_vec.tolist()
        closest_match.successful_logins_count += 1
        closest_match.last_updated = datetime.utcnow()
        
    db.add(models.AuthLog(
        user_id=closest_match.user_id, status="SUCCESS",
        similarity_score=cosine_sim, message="Face Verified"
    ))
    db.commit()
        
    user = closest_match.user
    
    # JWT Generation
    access_token = create_access_token({
        "sub": crypto.decrypt(user.encrypted_email),
        "user_id": user.id
    })
    
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "name": crypto.decrypt(user.encrypted_full_name),
        "similarity": cosine_sim,
        "user_id": user.id
    }

@router.put("/update-face")
async def update_face(
    file: UploadFile = File(...),
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Update face embedding for an existing authenticated user (requires valid JWT token)"""
    img = await parse_image(file)
    
    is_real, _ = anti_spoofing.check_liveness(img)
    if not is_real:
        raise HTTPException(status_code=403, detail="Spoof detected during update.")
        
    try:
        new_embedding = face_recognition.extract_face_embedding(img)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
        
    encoding_record = db.query(models.FaceEncoding).filter(models.FaceEncoding.user_id == current_user.id).first()
    encoding_record.embedding = new_embedding.tolist()
    encoding_record.last_updated = datetime.utcnow()
    db.commit()
    
    return {"message": "Facial biometric data updated successfully."}

@router.delete("/delete-face")
async def delete_face(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Delete all user biometric data and their account (requires valid JWT token)"""
    encoding_record = db.query(models.FaceEncoding).filter(models.FaceEncoding.user_id == current_user.id).first()
    if encoding_record:
        db.delete(encoding_record)
        
    db.delete(current_user)
    db.commit()
    
    return {"message": "Account and biometric data successfully deleted."}
