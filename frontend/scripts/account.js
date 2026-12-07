// Account Page JavaScript
const API_URL = '/api';

document.addEventListener('DOMContentLoaded', async () => {
    const token = localStorage.getItem('token');
    let user = JSON.parse(localStorage.getItem('user') || '{}');

    if (!token) {
        window.location.href = 'signin.html';
        return;
    }

    try {
        const res = await fetch(`${API_URL}/auth/me`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.ok) {
            const data = await res.json();
            if (data.success && data.user) {
                user = data.user;
                localStorage.setItem('user', JSON.stringify(user));
            }
        }
    } catch (_err) {}

    document.getElementById('user-name').textContent = user.fullName || 'User';
    document.getElementById('user-email').textContent = user.email || 'user@example.com';

    const artistBtn = document.querySelector('button[onclick="becomeArtist()"]');
    if (artistBtn && user.role === 'artist') {
        const title = artistBtn.querySelector('.option-title');
        const desc = artistBtn.querySelector('.option-desc');
        if (title) title.textContent = 'Open Artist Studio';
        if (desc) desc.textContent = 'Post works, view client messages, and manage commission requests';
        artistBtn.onclick = () => {
            window.location.href = 'artist-studio.html';
        };
    }
});

function editProfile() {
    alert('Edit Profile feature coming soon!');
}

function changePassword() {
    alert('Change Password feature coming soon!');
}

function becomeArtist() {
    window.location.href = 'artist-application.html';
}

function helpCenter() {
    alert('Help Center coming soon!');
}

function contactSupport() {
    alert('Contact Support: support@artreva.com');
}

function logout() {
    if (confirm('Are you sure you want to log out?')) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('adminToken');
        localStorage.removeItem('admin');
        window.location.href = 'index.html';
    }
}
