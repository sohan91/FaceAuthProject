import cv2
import numpy as np

def check_liveness(image_np: np.ndarray) -> tuple[bool, float]:
    """
    Evaluates if the presented face is practically real by assessing 
    the spatial Depth of Field (Variance of Laplacian).
    
    Holding up a 2D Smartphone screen or a printed photograph 
    often causes the camera to drop its focus variance entirely 
    due to moire patterns or flat depth profiles.
    """
    try:
        gray = cv2.cvtColor(image_np, cv2.COLOR_BGR2GRAY)
        
        # Calculate focus metric (Variance of the Laplacian)
        focus_measure = cv2.Laplacian(gray, cv2.CV_64F).var()
        
        # Extremely blurry images or flat 2D screens often fall below 65-80 variance
        # If the web camera focuses on a real 3D face, variance is predictably > 150
        is_real = focus_measure > 75.0
        
        return is_real, float(focus_measure)
    except Exception as e:
        return False, 0.0
