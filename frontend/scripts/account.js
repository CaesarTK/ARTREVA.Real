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
    const statusCard = document.getElementById('artist-app-status-card');

    if (user.role === 'artist') {
        if (artistBtn) {
            const title = artistBtn.querySelector('.option-title');
            const desc = artistBtn.querySelector('.option-desc');
            if (title) title.textContent = 'Open Artist Studio';
            if (desc) desc.textContent = 'Post works, view client messages, and manage commission requests';
            artistBtn.onclick = () => {
                window.location.href = 'artist-studio.html';
            };
        }
    }

    try {
        const appRes = await fetch(`${API_URL}/artists/application`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (appRes.ok) {
            const appData = await appRes.json();
            if (appData.success && appData.application && statusCard) {
                const app = appData.application;
                const st = (app.application_status || 'pending').toLowerCase();
                let heading = 'Artist Application Under Review';
                let bodyText = 'Thank you for applying! A response will be sent within 48 hours — Artreva.';
                let borderColor = '#D94F30';
                let actionHtml = `<a href="artist-application.html" class="btn-sm btn-outline" style="display:inline-block;margin-top:0.65rem;text-decoration:none;">View Application Status</a>`;

                if (st === 'approved' && !app.artist_activated) {
                    heading = 'Artist Application Approved!';
                    bodyText = 'Check Messages to accept the update and switch your account to your Artist Page.';
                    borderColor = '#16A34A';
                    actionHtml = `<a href="messages.html" class="btn-sm btn-green" style="display:inline-block;margin-top:0.65rem;text-decoration:none;">Go to Messages</a>`;
                } else if (st === 'approved' && app.artist_activated) {
                    heading = 'Verified Artist Account Active';
                    bodyText = 'Your Artist Studio is live. Post works and manage commission requests.';
                    borderColor = '#16A34A';
                    actionHtml = `<a href="artist-studio.html" class="btn-sm btn-navy" style="display:inline-block;margin-top:0.65rem;text-decoration:none;">Open Artist Studio</a>`;
                } else if (st === 'rejected') {
                    heading = 'Artist Application Declined';
                    bodyText = app.rejection_reason ? `Reason: ${app.rejection_reason}` : 'Your artist application was declined.';
                    borderColor = '#DC2626';
                }

                statusCard.style.borderLeftColor = borderColor;
                statusCard.innerHTML = `
                    <div style="font-weight:700;color:#2B2D42;font-size:1.05rem;margin-bottom:0.35rem;">${escapeHtml(heading)}</div>
                    <div style="color:#4B5563;font-size:0.93rem;line-height:1.5;">${escapeHtml(bodyText)}</div>
                    ${actionHtml}
                `;
                statusCard.style.display = 'block';

                if (artistBtn && user.role !== 'artist') {
                    const title = artistBtn.querySelector('.option-title');
                    const desc = artistBtn.querySelector('.option-desc');
                    if (title) title.textContent = st === 'approved' ? 'Activate Artist Page' : 'Artist Application Status';
                    if (desc) desc.textContent = st === 'pending'
                        ? 'Under review — response within 48 hours'
                        : (st === 'approved' ? 'Open Messages to accept update' : 'View application status');
                }
            }
        }
    } catch (_err) {}
});

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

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
