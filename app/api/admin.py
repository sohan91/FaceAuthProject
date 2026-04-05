from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import desc
from app.database.connection import get_db
from app.database import models
from app.services import crypto
from app.config import settings
from typing import List

router = APIRouter()

@router.get("/dashboard-stats")
def get_dashboard_stats(db: Session = Depends(get_db)):
    total_users = db.query(models.User).count()
    total_logs = db.query(models.AuthLog).count()
    failed_attempts = db.query(models.AuthLog).filter(models.AuthLog.status != "SUCCESS").count()
    
    success_rate = 100
    if total_logs > 0:
        success_rate = ((total_logs - failed_attempts) / total_logs) * 100
        
    return {
        "total_users": total_users,
        "total_auth_attempts": total_logs,
        "failed_attempts": failed_attempts,
        "success_rate": round(success_rate, 2)
    }

@router.get("/users")
def get_users(db: Session = Depends(get_db)):
    users = db.query(models.User).order_by(desc(models.User.created_at)).all()
    result = []
    for u in users:
        result.append({
            "id": u.id,
            "name": crypto.decrypt(u.encrypted_full_name),
            "email": crypto.decrypt(u.encrypted_email),
            "created_at": u.created_at,
            "logins": u.face_encoding.successful_logins_count if u.face_encoding else 0
        })
    return result

@router.delete("/users/{user_id}")
def delete_user(user_id: int, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    # FIX: Delete all associated AuthLogs first to prevent ForeignKey IntegrityErrors
    db.query(models.AuthLog).filter(models.AuthLog.user_id == user_id).delete()
        
    if user.face_encoding:
        db.delete(user.face_encoding)
    
    db.delete(user)
    db.commit()
    return {"message": "User deleted successfully."}

@router.get("/logs")
def get_activity_logs(db: Session = Depends(get_db)):
    logs = db.query(models.AuthLog).order_by(desc(models.AuthLog.timestamp)).limit(100).all()
    result = []
    for log in logs:
        name = "Unknown Target"
        if log.user:
            name = crypto.decrypt(log.user.encrypted_full_name)
            
        result.append({
            "id": log.id,
            "user_name": name,
            "status": log.status,
            "similarity": log.similarity_score,
            "message": log.message,
            "timestamp": log.timestamp
        })
    return result

@router.get("/settings")
def get_system_settings():
    # In a real app, write to DB or ENV. For now, read current session settings.
    return {
        "twin_threshold": settings.TWIN_COSINE_THRESHOLD,
        "learning_threshold": settings.CONTINUOUS_LEARNING_THRESHOLD
    }

@router.put("/settings")
def update_system_settings(payload: dict):
    if "twin_threshold" in payload:
        settings.TWIN_COSINE_THRESHOLD = float(payload.get("twin_threshold"))
    if "learning_threshold" in payload:
        settings.CONTINUOUS_LEARNING_THRESHOLD = float(payload.get("learning_threshold"))
        
    return {"message": "System Settings updated."}
