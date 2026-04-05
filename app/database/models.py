from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Float
from sqlalchemy.orm import relationship
from pgvector.sqlalchemy import Vector
from datetime import datetime
from app.database.connection import Base

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    
    # Store PII encrypted using AES in services/crypto.py before inserting
    encrypted_email = Column(String, unique=True, index=True, nullable=False)
    encrypted_full_name = Column(String, nullable=False)
    
    created_at = Column(DateTime, default=datetime.utcnow)
    
    # One to one relation for the current averaged valid embedding
    face_encoding = relationship("FaceEncoding", back_populates="user", uselist=False)


class FaceEncoding(Base):
    __tablename__ = "face_encodings"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    
    # ArcFace ResNet100 generates 512-dimensional embeddings
    embedding = Column(Vector(512), nullable=False) 
    
    last_updated = Column(DateTime, default=datetime.utcnow)
    successful_logins_count = Column(Integer, default=0)

    user = relationship("User", back_populates="face_encoding")

class AuthLog(Base):
    __tablename__ = "auth_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True) # Could be spoofing attempt
    
    status = Column(String, nullable=False) # e.g. "SUCCESS", "FAILED_MATCH", "SPOOF_DETECTED", "TIMED_OUT"
    similarity_score = Column(Float, nullable=True)
    message = Column(String, nullable=True)
    
    timestamp = Column(DateTime, default=datetime.utcnow)
    
    user = relationship("User")
