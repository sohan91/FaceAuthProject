const loginScreen = document.getElementById('login-screen');
const loadingScreen = document.getElementById('loading-screen');
const appScreen = document.getElementById('app-screen');
const toastContainer = document.getElementById('toast-container');
const todoForm = document.getElementById('todo-form');
const todoInput = document.getElementById('todo-input');
const todoList = document.getElementById('todo-list');
const userNameEl = document.getElementById('user-name');

let currentToken = localStorage.getItem('face_auth_token');
let globalTodos = [];
let currentFilter = 'all';

// API Base
const API_URL = '/api/todos';

window.onload = () => {
    // Check if we are handling a callback from SSO
    const urlParams = new URLSearchParams(window.location.search);
    const tokenFromUrl = urlParams.get('token');
    
    // Set Current Date in Widget
    const dateWidget = document.getElementById('date-widget');
    if(dateWidget) {
        const options = { weekday: 'long', month: 'long', day: 'numeric' };
        dateWidget.textContent = new Date().toLocaleDateString('en-US', options);
    }
    
    if (tokenFromUrl) {
        // Save the token
        currentToken = tokenFromUrl;
        localStorage.setItem('face_auth_token', currentToken);
        // Clear the URL for a clean look
        window.history.replaceState({}, document.title, "/static/index.html");
        
        switchView(loadingScreen);
        initDashboard();
    } else if (currentToken) {
        // Already logged in
        switchView(loadingScreen);
        initDashboard();
    } else {
        // Not logged in
        switchView(loginScreen);
    }
};

function switchView(viewEl) {
    document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
    viewEl.classList.remove('hidden');
}

function loginWithFace() {
    // Redirect to Central FaceAuth Provider
    const redirectUri = encodeURIComponent(`${window.location.origin}/static/index.html`);
    window.location.href = `http://localhost:8000/?redirect_uri=${redirectUri}`;
}

function logout() {
    localStorage.removeItem('face_auth_token');
    currentToken = null;
    switchView(loginScreen);
    showToast('success', 'Logged out successfully');
}

async function initDashboard() {
    try {
        // 1. Verify User from FaceAuth
        const userRes = await fetch('http://localhost:8000/api/v1/faces/me', {
            headers: { 'Authorization': `Bearer ${currentToken}` }
        });
        
        if (!userRes.ok) throw new Error('Session expired or invalid');
        
        const userData = await userRes.json();
        userNameEl.textContent = userData.name;
        
        // 2. Fetch Todos from TodoApp Backend
        await fetchTodos();
        
        switchView(appScreen);
        showToast('success', 'Welcome back, ' + userData.name);
    } catch(e) {
        // Token invalid
        logout();
        showToast('error', e.message);
    }
}

async function fetchTodos() {
    try {
        const res = await fetch(API_URL, {
            headers: { 'Authorization': `Bearer ${currentToken}` }
        });
        if(!res.ok) throw new Error('Failed to fetch tasks');
        globalTodos = await res.json();
        renderTodos();
    } catch(e) {
        showToast('error', e.message);
    }
}

todoForm.onsubmit = async (e) => {
    e.preventDefault();
    const title = todoInput.value.trim();
    if(!title) return;
    
    try {
        const res = await fetch(API_URL, {
            method: 'POST',
            headers: { 
                'Authorization': `Bearer ${currentToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ title })
        });
        
        if(!res.ok) throw new Error('Failed to create task');
        
        todoInput.value = '';
        fetchTodos();
    } catch(e) {
        showToast('error', e.message);
    }
};

async function toggleTodo(id, completed) {
    try {
        const res = await fetch(`${API_URL}/${id}`, {
            method: 'PUT',
            headers: { 
                'Authorization': `Bearer ${currentToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ completed })
        });
        if(!res.ok) throw new Error('Failed to update task');
        fetchTodos();
    } catch(e) {
        showToast('error', e.message);
        fetchTodos(); // Revert toggle
    }
}

async function deleteTodo(id) {
    try {
        const res = await fetch(`${API_URL}/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${currentToken}` }
        });
        if(!res.ok) throw new Error('Failed to delete task');
        fetchTodos();
    } catch(e) {
        showToast('error', e.message);
    }
}

function renderTodos() {
    let completedCount = 0;
    
    // Total Stats
    globalTodos.forEach(t => { if(t.completed) completedCount++; });
    
    // Apply Filter
    let displayTodos = globalTodos;
    if (currentFilter === 'pending') {
        displayTodos = globalTodos.filter(t => !t.completed);
    }
    
    todoList.innerHTML = displayTodos.map(t => {
        return `
        <li class="todo-item ${t.completed ? 'completed' : ''}">
            <input type="checkbox" class="todo-checkbox" ${t.completed ? 'checked' : ''} onchange="toggleTodo(${t.id}, this.checked)">
            <span class="todo-text">${escapeHtml(t.title)}</span>
            <button class="btn-delete" onclick="deleteTodo(${t.id})">
                <i class="fa-solid fa-trash-can"></i>
            </button>
        </li>
    `}).join('');
    
    // Update Stats
    const elTotal = document.getElementById('stat-total');
    const elComplete = document.getElementById('stat-completed');
    const elPending = document.getElementById('stat-pending');
    
    if(elTotal) elTotal.textContent = globalTodos.length;
    if(elComplete) elComplete.textContent = completedCount;
    if(elPending) elPending.textContent = (globalTodos.length - completedCount);
}

function showToast(type, msg) {
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.innerHTML = `<i class="fa-solid ${type === 'success'? 'fa-circle-check':'fa-circle-exclamation'}"></i> <div>${msg}</div>`;
    toastContainer.appendChild(t);
    setTimeout(() => { t.style.opacity='0'; setTimeout(()=>t.remove(), 300); }, 3000);
}

function escapeHtml(unsafe) {
    return unsafe
         .replace(/&/g, "&amp;")
         .replace(/</g, "&lt;")
         .replace(/>/g, "&gt;")
         .replace(/"/g, "&quot;")
         .replace(/'/g, "&#039;");
}

function setFilter(type) {
    currentFilter = type;
    document.getElementById('filter-all').classList.toggle('active', type === 'all');
    document.getElementById('filter-pending').classList.toggle('active', type === 'pending');
    renderTodos();
}

function handleSidebarItem(el) {
    document.querySelectorAll('.sidebar-nav a').forEach(a => a.classList.remove('active'));
    el.classList.add('active');
    if(!el.textContent.includes('Dashboard')) {
        showToast('success', `${el.textContent.trim()} module is Coming Soon!`);
    } else {
        showToast('success', `Dashboard activated`);
    }
}
