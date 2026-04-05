// FaceLogin SDK for Third-Party Integration
class FaceAuthSDK {
    constructor(config) {
        // Backend URL pointing to the FastAPI biometric server
        this.backendUrl = config.backendUrl || 'http://localhost:8000';
        // Callbacks
        this.onSuccess = config.onSuccess || function(data) { console.log("Auth Success", data); };
        this.onError = config.onError || function(err) { console.error("Auth Error", err); };
        
        // Internal styling
        this._injectStyles();
    }

    _injectStyles() {
        if(document.getElementById('faceauth-sdk-styles')) return;
        const style = document.createElement('style');
        style.id = 'faceauth-sdk-styles';
        style.textContent = `
            .faceauth-btn {
                background: linear-gradient(135deg, #5c3ce6, #00d2ff);
                color: #fff;
                padding: 12px 24px;
                border: none;
                border-radius: 12px;
                font-size: 16px;
                font-weight: bold;
                cursor: pointer;
                display: inline-flex;
                align-items: center;
                gap: 10px;
                transition: transform 0.2s, box-shadow 0.2s;
            }
            .faceauth-btn:hover {
                transform: translateY(-2px);
                box-shadow: 0 8px 20px rgba(92, 60, 230, 0.4);
            }
            .faceauth-modal-overlay {
                position: fixed;
                top: 0; left: 0; right: 0; bottom: 0;
                background: rgba(0,0,0,0.8);
                backdrop-filter: blur(8px);
                display: flex;
                align-items: center;
                justify-content: center;
                z-index: 999999;
            }
            .faceauth-modal-content {
                background: #1a1c23;
                padding: 30px;
                border-radius: 20px;
                text-align: center;
                color: #fff;
                font-family: sans-serif;
                box-shadow: 0 0 40px rgba(0,0,0,0.5);
                border: 1px solid rgba(255,255,255,0.1);
            }
            .faceauth-video {
                width: 320px;
                height: 240px;
                border-radius: 12px;
                background: #000;
                object-fit: cover;
                transform: scaleX(-1);
                margin: 20px 0;
                border: 2px solid #5c3ce6;
            }
        `;
        document.head.appendChild(style);
    }

    injectButton(containerId) {
        const container = document.getElementById(containerId);
        if (!container) return;
        
        const btn = document.createElement('button');
        btn.className = "faceauth-btn";
        btn.innerHTML = `🧬 Login via Biometrics`;
        btn.onclick = () => this.openAuthScanner();
        
        container.appendChild(btn);
    }

    async openAuthScanner() {
        // Create Modal Overlay
        const overlay = document.createElement('div');
        overlay.className = "faceauth-modal-overlay";
        
        const content = document.createElement('div');
        content.className = "faceauth-modal-content";
        content.innerHTML = `
            <h3>Secure Verification</h3>
            <p style="color:#aaa; font-size: 0.9em; margin-top:5px;">Look directly at the camera</p>
            <video id="faceauth-vid" class="faceauth-video" autoplay playsinline></video>
            <canvas id="faceauth-canvas" style="display:none;"></canvas>
            <div style="display:flex; gap:10px; justify-content:center;">
                <button id="faceauth-cancel" style="padding:10px; background:transparent; border:1px solid #555; color:#fff; border-radius:8px; cursor:pointer;">Cancel</button>
                <button id="faceauth-verify" style="padding:10px 20px; background:#5c3ce6; border:none; color:#fff; border-radius:8px; cursor:pointer; font-weight:bold;">Verify Identity</button>
            </div>
        `;
        
        overlay.appendChild(content);
        document.body.appendChild(overlay);

        const video = document.getElementById('faceauth-vid');
        const canvas = document.getElementById('faceauth-canvas');
        const verifyBtn = document.getElementById('faceauth-verify');
        const cancelBtn = document.getElementById('faceauth-cancel');
        
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
            video.srcObject = stream;
        } catch (err) {
            this.onError("Camera permission denied.");
            document.body.removeChild(overlay);
            return;
        }

        const closeScanner = () => {
            if (stream) stream.getTracks().forEach(track => track.stop());
            document.body.removeChild(overlay);
        };

        cancelBtn.onclick = closeScanner;

        verifyBtn.onclick = async () => {
            verifyBtn.innerHTML = "Scanning...";
            verifyBtn.disabled = true;

            // Capture Frame
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext('2d').drawImage(video, 0, 0);
            
            canvas.toBlob(async (blob) => {
                const formData = new FormData();
                formData.append("file", blob, "scan.jpg");

                try {
                    const response = await fetch(`${this.backendUrl}/api/v1/faces/authenticate-face`, {
                        method: 'POST',
                        body: formData
                    });
                    
                    const data = await response.json();
                    
                    if(response.ok) {
                        closeScanner();
                        this.onSuccess(data);
                    } else {
                        throw new Error(data.detail || "Verification Failed");
                    }
                } catch(error) {
                    this.onError(error.message);
                    verifyBtn.innerHTML = "Retry Verification";
                    verifyBtn.disabled = false;
                    verifyBtn.style.background = "#ff3366";
                }
            }, 'image/jpeg');
        };
    }
}

// Expose to global window object
window.FaceAuthSDK = FaceAuthSDK;
