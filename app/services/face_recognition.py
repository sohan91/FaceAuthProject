import insightface
from insightface.app import FaceAnalysis
import numpy as np
from numpy.linalg import norm

# Initialize InsightFace (ArcFace backend ResNet100)
# buffalo_l includes RetinaFace (detection) and ArcFace (recognition)
face_app = FaceAnalysis(name='buffalo_l') 
face_app.prepare(ctx_id=-1, det_size=(640, 640)) # Use CPU (-1) for generic support

def extract_face_embedding(image_np: np.ndarray) -> np.ndarray:
    """
    Takes a loaded image (OpenCV BGR format) and extracts a highly
    accurate 512-dimensional embedding using ArcFace.
    """
    faces = face_app.get(image_np)
    
    if len(faces) == 0:
        raise ValueError("No face detected in the image.")
    if len(faces) > 1:
        raise ValueError("Multiple faces detected. Please ensure only one face is visible.")
        
    return faces[0].embedding

def calculate_cosine_similarity(emb1: np.ndarray, emb2: np.ndarray) -> float:
    """
    Calculates the cosine similarity between two 512-d embeddings.
    Values closer to 1 indicate identical persons (like twins).
    """
    return float(np.dot(emb1, emb2) / (norm(emb1) * norm(emb2)))
