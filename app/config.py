from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    PROJECT_NAME: str = "High-Security Facial Auth API"
    DATABASE_URL: str = "postgresql://user:password@db:5432/facelogin"
    SECRET_KEY: str = "your_super_secret_jwt_key_here"  # Change in production!
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    
    # Encryption key for securing biometric PII (needs to be exactly 32 url-safe base64-encoded bytes)
    # Generate: from cryptography.fernet import Fernet; Fernet.generate_key()
    ENCRYPTION_KEY: str = "uP7mR5T0HXVHg1D5eS_0D3kF4kO-a7Qp_2n9gJ7uL1o="
    
    # Face model constants
    TWIN_COSINE_THRESHOLD: float = 0.70  # Aggressive threshold to differentiate twins
    ANTI_SPOOF_THRESHOLD: float = 0.85
    CONTINUOUS_LEARNING_THRESHOLD: float = 0.90 # When to perform moving average

    class Config:
        env_file = ".env"

settings = Settings()
