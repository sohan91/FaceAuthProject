import pytest
import numpy as np
from app.services.face_recognition import calculate_cosine_similarity
from app.config import settings

def test_twin_differentiation_threshold():
    """
    Mock test for twin vector comparison.
    In a full test, real dataset vectors would be loaded.
    We ensure two different identities (even twins) do not exceed the
    strict threshold of 0.70.
    """
    # Generate mock vectors
    twin_a_vector = np.random.rand(512)
    twin_b_vector = np.random.rand(512)
    
    twin_a_vector /= np.linalg.norm(twin_a_vector)
    twin_b_vector /= np.linalg.norm(twin_b_vector)

    score = calculate_cosine_similarity(twin_a_vector, twin_b_vector)
    
    # Assert that different identities fail the threshold check
    assert score < settings.TWIN_COSINE_THRESHOLD, f"Failed: Score {score} was too high"
