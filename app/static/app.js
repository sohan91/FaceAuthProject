// DOM Elements
const video = document.getElementById('video-stream');
const uiStatusText = document.getElementById('camera-status-text'); // NEW: For "Face Detected"
const canvas = document.getElementById('canvas');
const loginView = document.getElementById('login-view');
const appView = document.getElementById('app-view');
const actionBtn = document.getElementById('action-btn');
const toastContainer = document.getElementById('toast-container');
const challengeBox = document.getElementById('challenge-box');
const challengeText = document.getElementById('challenge-text');
const challengeFill = document.getElementById('challenge-fill');

// State
let authMode = 'login';
let isCameraReady = false;
let challengeActive = false;
let currentChallenge = null;
let faceMeshHandler = null;
let currentUserId = null;
let currentUserName = null;
let mediaStream = null;
let mpCameraInstance = null; // NEW: Track the MediaPipe Camera
let currentLivenessToken = null;

// Parse redirect_uri for SSO
const urlParams = new URLSearchParams(window.location.search);
const redirectUri = urlParams.get('redirect_uri');

// Liveness thresholds
const EAR_THRESHOLD = 0.22;
const MAR_THRESHOLD = 0.5;
const YAW_THRESHOLD = 0.4;

function dist(p1, p2) { return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2)); }
function calculateEAR(lms, u, d, l, r) { return dist(lms[u], lms[d]) / dist(lms[l], lms[r]); }

function analyzeLiveness(landmarks) {
    let avgEAR = (calculateEAR(landmarks,159,145,33,133) + calculateEAR(landmarks,386,374,362,263)) / 2;
    let mar = dist(landmarks[13], landmarks[14]) / dist(landmarks[78], landmarks[308]);
    let yawRatio = dist(landmarks[1], landmarks[234]) / dist(landmarks[1], landmarks[454]);
    return { avgEAR, mar, yawRatio };
}

async function initFaceMesh() {
    const faceMesh = new FaceMesh({locateFile: (f) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${f}`});
    faceMesh.setOptions({maxNumFaces: 1, refineLandmarks: true, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5});
    faceMesh.onResults((res) => {
        // Explicitly update UI with Face Detected status
        if(res.multiFaceLandmarks && res.multiFaceLandmarks.length > 0) {
            if(!challengeActive) {
                if (uiStatusText && uiStatusText.innerText !== "Face Detected") uiStatusText.innerText = "Face Detected";
            }
        } else {
            if(!challengeActive && uiStatusText) uiStatusText.innerText = "Waiting for Face...";
        }

        if (!challengeActive || !res.multiFaceLandmarks?.length) return;
        
        let s = analyzeLiveness(res.multiFaceLandmarks[0]);
        if (currentChallenge === 'blink' && s.avgEAR < EAR_THRESHOLD) completeChallenge();
        else if (currentChallenge === 'smile' && s.mar > MAR_THRESHOLD) completeChallenge();
        else if (currentChallenge === 'turn_left' && s.yawRatio > (1.0 + YAW_THRESHOLD)) completeChallenge();
        else if (currentChallenge === 'turn_right' && s.yawRatio < (1.0 - YAW_THRESHOLD)) completeChallenge();
    });
    return faceMesh;
}

async function startCamera() {
    try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ video: { width: {ideal:1280}, height: {ideal:720}, facingMode: "user"} });
        video.srcObject = mediaStream;
        video.onloadedmetadata = async () => {
            isCameraReady = true;
            
            // Only initialize the ML model once per browser session to prevent WebGL crash
            if (!faceMeshHandler) {
                faceMeshHandler = await initFaceMesh();
            }
            
            // Stop the old camera loop if it exists
            if (mpCameraInstance) {
                mpCameraInstance.stop();
            }
            
            mpCameraInstance = new Camera(video, { 
                onFrame: async () => { 
                    if(isCameraReady && faceMeshHandler) await faceMeshHandler.send({image: video}); 
                }, 
                width: 1280, height: 720 
            });
            mpCameraInstance.start();
        };
    } catch (e) { showToast("error", "Camera access denied or unavailable."); }
}

function stopCamera() {
    isCameraReady = false;
    if(mpCameraInstance) {
        mpCameraInstance.stop();
    }
    if(mediaStream) {
        mediaStream.getTracks().forEach(t => t.stop());
        video.srcObject = null;
    }
}

function setAuthMode(m) {
    authMode = m;
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(`tab-${m}`).classList.add('active');
    
    document.getElementById('register-fields').classList.toggle('hidden', m !== 'register');
    document.getElementById('action-text').textContent = m === 'register' ? "Enroll Identity" : "Verify Identity";
}

function captureBlob() {
    return new Promise((res) => {
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        canvas.toBlob(blob => res(blob), 'image/jpeg', 0.9);
    });
}

async function initiateAuthSequence() {
    if (!isCameraReady) return showToast("error", "Camera initializing...");
    if (authMode === 'register' && (!document.getElementById('fullname').value || !document.getElementById('email').value)) {
        return showToast("error", "Please provide name and email.");
    }

    actionBtn.disabled = true;
    
    // FETCH CRYPTOGRAPHIC TOKEN FROM BACKEND
    try {
        const tokenRes = await fetch("/api/v1/faces/request-challenge");
        const tokenData = await tokenRes.json();
        currentLivenessToken = tokenData.liveness_token;
    } catch(e) {
        actionBtn.disabled = false;
        return showToast("error", "API Error: Could not request handshake token.");
    }

    const tasks = [ {id:'blink', text:'Please Blink to Verify'}, {id:'turn_left', text:'Turn Head Left'} ];
    let rnd = tasks[Math.floor(Math.random() * tasks.length)];
    currentChallenge = rnd.id;
    
    challengeBox.classList.remove('hidden');
    challengeText.textContent = rnd.text;
    challengeFill.style.width = '0%';
    challengeActive = true;

    setTimeout(() => {
        if(challengeActive) {
            challengeActive = false;
            challengeBox.classList.add('hidden');
            showToast("error", "Liveness verification timeout.");
            actionBtn.disabled = false;
        }
    }, 6000);
}

async function completeChallenge() {
    if(!challengeActive) return;
    challengeActive = false;
    challengeFill.style.width = '100%';
    
    setTimeout(async () => {
        challengeBox.classList.add('hidden');
        await executeBackendReq();
    }, 400);
}

async function executeBackendReq() {
    document.getElementById('action-text').textContent = "Processing Biometrics...";
    if (uiStatusText) uiStatusText.innerText = "Authenticating... Please wait.";
    
    try {
        const formData = new FormData();
        formData.append("file", await captureBlob(), "face.jpg");
        formData.append("liveness_token", currentLivenessToken);

        let endpoint = authMode === 'register' ? "/api/v1/faces/register-face" : "/api/v1/faces/authenticate-face";
        if (authMode === 'register') {
            formData.append("full_name", document.getElementById('fullname').value);
            formData.append("email", document.getElementById('email').value);
        }

        const res = await fetch(endpoint, { method: "POST", body: formData });
        const data = await res.json();

        if (!res.ok) throw new Error(data.detail || "Authentication Failed");

        showToast("success", authMode === 'register' ? "User Registered Successfully" : "Authentication Successful");
        if (uiStatusText) uiStatusText.innerText = "Success. Access Granted.";
        
        if (authMode === 'register') {
            setAuthMode('login');
        } else {
            // Save global user state on log in
            currentUserId = data.user_id;
            currentUserName = data.name;
            
            stopCamera(); // Turn off webcam for active dashboard session
            if (redirectUri) {
                 window.location.href = `${redirectUri}?token=${data.access_token}`;
            } else {
                document.getElementById('current-user-name').textContent = currentUserName;
                transitionToApp();
            }
        }
    } catch (e) {
        showToast("error", e.message);
        if (uiStatusText) uiStatusText.innerText = "Failed: " + e.message;
    } finally {
        actionBtn.disabled = false;
        document.getElementById('action-text').textContent = authMode === 'register' ? "Enroll Identity" : "Verify Identity";
    }
}

// === ADMIN DASHBOARD SPA LOGIC ===

function transitionToApp() {
    loginView.classList.add('hidden');
    appView.classList.remove('hidden');
    loadPage('dashboard', document.querySelector('.nav-link.active'));
}

function logout() {
    currentUserId = null;
    currentUserName = null;
    appView.classList.add('hidden');
    loginView.classList.remove('hidden');
    startCamera(); // Re-arm the camera
    showToast("success", "Session terminated safely.");
}

async function loadPage(pageId, navEl) {
    document.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
    if(navEl) navEl.classList.add('active');
    
    document.querySelectorAll('.page-section').forEach(p => p.classList.add('hidden'));
    document.getElementById(`sec-${pageId}`).classList.remove('hidden');

    try {
        if (pageId === 'dashboard') await loadDashboardStats();
        if (pageId === 'users') await loadUsers();
        if (pageId === 'logs') await loadLogs();
        if (pageId === 'settings') await loadSettings();
    } catch(e) { showToast("error", "Failed to load dashboard data." + e.message); }
}

async function loadDashboardStats() {
    const res = await fetch("/api/v1/admin/dashboard-stats");
    const data = await res.json();
    document.getElementById('stat-users').innerText = data.total_users;
    document.getElementById('stat-attempts').innerText = data.total_auth_attempts;
    document.getElementById('stat-success-rate').innerText = `${data.success_rate}%`;
    document.getElementById('stat-fails').innerText = data.failed_attempts;
}

async function loadUsers() {
    const res = await fetch("/api/v1/admin/users");
    const data = await res.json();
    const tbody = document.getElementById('users-tbody');
    tbody.innerHTML = data.map(u => `
        <tr>
            <td>${u.id}</td>
            <td><strong>${u.name}</strong></td>
            <td>${u.email}</td>
            <td>${u.logins}</td>
            <td>${new Date(u.created_at).toLocaleDateString()}</td>
            <td><button class="delete-btn" onclick="deleteUser(${u.id})"><i class="fa-solid fa-trash"></i></button></td>
        </tr>
    `).join('');
}

// Custom Modal Wrapper
function showConfirmModal(title, desc, isCritical = false) {
    return new Promise((resolve) => {
        const modal = document.getElementById('custom-modal');
        document.getElementById('modal-title').textContent = title;
        document.getElementById('modal-desc').textContent = desc;
        
        const confirmBtn = document.getElementById('modal-confirm');
        confirmBtn.className = isCritical ? 'btn btn-primary' : 'btn btn-primary';
        if(isCritical) confirmBtn.style.background = 'var(--danger)'; 
        else confirmBtn.style.background = ''; // reset

        modal.classList.remove('hidden');

        document.getElementById('modal-cancel').onclick = () => { modal.classList.add('hidden'); resolve(false); };
        confirmBtn.onclick = () => { modal.classList.add('hidden'); resolve(true); };
    });
}

async function deleteUser(id) {
    let proceed = false;
    if(id === currentUserId) {
        proceed = await showConfirmModal(
            "CRITICAL: Delete Own Account?", 
            "You are about to delete YOUR OWN biometric data. This will instantly log you out and permanently purge your data. Proceed?",
            true
        );
    } else {
        proceed = await showConfirmModal(
            "Delete Target User?", 
            "Are you sure you want to completely delete this user's biometric data?",
            false
        );
    }
    
    if(!proceed) return;
    
    try {
        const res = await fetch(`/api/v1/admin/users/${id}`, {method: "DELETE"});
        if (!res.ok) {
            const data = await res.json();
            throw new Error(data.detail || "Database Error");
        }
        
        // Critical self-delete handler
        if(id === currentUserId) {
            showToast("error", "CRITICAL: Self-deletion complete. Identity Purged. Logging out.");
            setTimeout(() => { logout(); }, 2000);
            return;
        }
        
        showToast("success", "User removed successfully");
        // FIX: Force reload the list to clean up the UI
        await loadUsers();
    } catch (e) {
        showToast("error", "Failed to remove user: " + e.message);
    }
}

async function loadLogs() {
    const res = await fetch("/api/v1/admin/logs");
    const data = await res.json();
    const tbody = document.getElementById('logs-tbody');
    tbody.innerHTML = data.map(l => {
        let badgeClass = l.status === "SUCCESS" ? "SUCCESS" : (l.status === "SPOOF_DETECTED" ? "SPOOF_DETECTED" : "FAILED_MATCH");
        let sim = l.similarity !== null ? (l.similarity * 100).toFixed(2) + "%" : "N/A";
        return `
        <tr>
            <td>${new Date(l.timestamp).toLocaleString()}</td>
            <td>${l.user_name}</td>
            <td>${l.message || l.status}</td>
            <td>${sim}</td>
            <td><span class="badge ${badgeClass}">${l.status}</span></td>
        </tr>
    `}).join('');
}

async function loadSettings() {
    const res = await fetch("/api/v1/admin/settings");
    const data = await res.json();
    document.getElementById('set-twin').value = data.twin_threshold;
    document.getElementById('set-learn').value = data.learning_threshold;
}

async function saveSettings() {
    const payload = {
        twin_threshold: parseFloat(document.getElementById('set-twin').value),
        learning_threshold: parseFloat(document.getElementById('set-learn').value)
    };
    await fetch("/api/v1/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    showToast("success", "Settings Saved Successfully.");
}

function showToast(type, msg) {
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<i class="fa-solid ${type === 'success'? 'fa-circle-check':'fa-circle-exclamation'}"></i> <div>${msg}</div>`;
    toastContainer.appendChild(t);
    setTimeout(() => { t.style.opacity='0'; setTimeout(()=>t.remove(), 300); }, 3000);
}

async function activateCamera() {
    const splash = document.getElementById('camera-splash');
    const startBtn = document.getElementById('start-camera-btn');
    
    startBtn.disabled = true;
    startBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Initializing...';

    try {
        mediaStream = await navigator.mediaDevices.getUserMedia({ video: { width: {ideal:1280}, height: {ideal:720}, facingMode: "user"} });
        video.srcObject = mediaStream;
        video.onloadedmetadata = async () => {
            isCameraReady = true;
            
            // Hide splash, show live feed
            splash.classList.add('hidden');
            actionBtn.disabled = false;

            if (uiStatusText) uiStatusText.innerText = "Waiting for Face...";

            if (!faceMeshHandler) {
                faceMeshHandler = await initFaceMesh();
            }
            if (mpCameraInstance) mpCameraInstance.stop();
            mpCameraInstance = new Camera(video, { 
                onFrame: async () => { 
                    if(isCameraReady && faceMeshHandler) await faceMeshHandler.send({image: video}); 
                }, 
                width: 1280, height: 720 
            });
            mpCameraInstance.start();
        };
    } catch (e) { 
        startBtn.disabled = false;
        startBtn.innerHTML = '<i class="fa-solid fa-camera"></i> Start Camera';
        showToast("error", "Camera access denied or unavailable."); 
    }
}

async function startCamera() {
    // Re-arm camera on logout — go back to splash for a fresh start
    const splash = document.getElementById('camera-splash');
    if (splash) splash.classList.remove('hidden');
    actionBtn.disabled = true;
    isCameraReady = false;
    if(mpCameraInstance) mpCameraInstance.stop();
    if(mediaStream) {
        mediaStream.getTracks().forEach(t => t.stop());
        video.srcObject = null;
    }
    const startBtn = document.getElementById('start-camera-btn');
    if(startBtn) {
        startBtn.disabled = false;
        startBtn.innerHTML = '<i class="fa-solid fa-camera"></i> Start Camera';
    }
    if (uiStatusText) uiStatusText.innerText = "Waking Camera...";
}

function stopCamera() {
    isCameraReady = false;
    if(mpCameraInstance) mpCameraInstance.stop();
    if(mediaStream) {
        mediaStream.getTracks().forEach(t => t.stop());
        video.srcObject = null;
    }
}

window.onload = () => {
    // Ensure button is disabled until camera is manually activated
    actionBtn.disabled = true;
};
