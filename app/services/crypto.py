from cryptography.fernet import Fernet
from app.config import settings

f = Fernet(settings.ENCRYPTION_KEY.encode('utf-8'))

def encrypt(data: str) -> str:
    if not data:
        return data
    return f.encrypt(data.encode('utf-8')).decode('utf-8')

def decrypt(token: str) -> str:
    if not token:
        return token
    return f.decrypt(token.encode('utf-8')).decode('utf-8')
