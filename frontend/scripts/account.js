// Account Page JavaScript
const API_URL = '/api';

document.addEventListener('DOMContentLoaded', async () => {
    const rawToken = localStorage.getItem('token');
    const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';
    let user = JSON.parse(localStorage.getItem('user') || '{}');

    if (!token) {
        localStorage.removeItem('token');
        window.location.href = 'signin.html';
        return;
    }

    try {
        const res = await fetch(`${API_URL}/auth/me`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.status === 401 || res.status === 403) {
            const errData = await res.json().catch(() => ({}));
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            if (errData.message) sessionStorage.setItem('authNotice', errData.message);
            window.location.replace('signin.html');
            return;
        }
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

                if (st === 'approved' && !app.artist_activated && app.approval_action_status !== 'rejected' && app.approval_action_status !== 'declined') {
                    heading = 'Artist Application Approved!';
                    bodyText = 'Congratulations, you are approved to be an artist on Artreva. Welcome on board!';
                    borderColor = '#16A34A';
                    actionHtml = `
                        <div style="display:flex;gap:0.6rem;flex-wrap:wrap;margin-top:0.65rem;">
                            <button type="button" class="btn-sm btn-green" onclick="acceptArtistUpdateFromAccount(this)">Accept</button>
                            <button type="button" class="btn-sm btn-outline" style="border-color:#FCA5A5;color:#991B1B;" onclick="rejectArtistUpdateFromAccount(this)">Reject</button>
                            <a href="messages.html" class="btn-sm btn-outline" style="display:inline-block;text-decoration:none;">Open Messages</a>
                        </div>
                    `;
                } else if (st === 'approved' && (app.approval_action_status === 'rejected' || app.approval_action_status === 'declined')) {
                    heading = 'Artist Invitation Declined';
                    bodyText = 'You declined the switch to an Artist Page. Your account remains a regular user account.';
                    borderColor = '#6B7280';
                    actionHtml = '';
                } else if (st === 'approved' && app.artist_activated) {
                    heading = 'Verified Artist Account Active';
                    bodyText = 'Your Artist Page is live. Manage your artist profile, gallery, and commission requests.';
                    borderColor = '#16A34A';
                    actionHtml = `<a href="artist-studio.html" class="btn-sm btn-navy" style="display:inline-block;margin-top:0.65rem;text-decoration:none;">Open Artist Page</a>`;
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
                    if (title) title.textContent = st === 'approved' ? 'Artist Approval Status' : 'Artist Application Status';
                    if (desc) desc.textContent = st === 'pending'
                        ? 'Under review — response within 48 hours'
                        : (st === 'approved' ? 'Accept or reject switching to your Artist Page' : 'View application status');
                }
            }
        }
    } catch (_err) {}
});

async function acceptArtistUpdateFromAccount(btn) {
    const token = localStorage.getItem('token');
    if (!token) return;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Activating...';
    }
    try {
        const res = await fetch(`${API_URL}/artists/accept-update`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (res.ok && data.success) {
            if (data.user) localStorage.setItem('user', JSON.stringify(data.user));
            window.location.replace('artist-studio.html');
            return;
        }
        showAccountNotice(data.message || 'Unable to activate artist profile.');
    } catch (_err) {
        showAccountNotice('Unable to connect to server.');
    }
    if (btn) {
        btn.disabled = false;
        btn.textContent = 'Accept';
    }
}

async function rejectArtistUpdateFromAccount(btn) {
    const token = localStorage.getItem('token');
    if (!token) return;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Updating...';
    }
    try {
        const res = await fetch(`${API_URL}/artists/reject-update`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (res.ok && data.success) {
            if (data.user) localStorage.setItem('user', JSON.stringify(data.user));
            window.location.reload();
            return;
        }
        showAccountNotice(data.message || 'Unable to update invitation.');
    } catch (_err) {
        showAccountNotice('Unable to connect to server.');
    }
    if (btn) {
        btn.disabled = false;
        btn.textContent = 'Reject';
    }
}

function showAccountNotice(message) {
    const statusCard = document.getElementById('artist-app-status-card');
    if (statusCard) {
        statusCard.style.display = 'block';
        statusCard.style.borderLeftColor = '#D94F30';
        statusCard.innerHTML = `<div style="color:#2B2D42;font-size:0.95rem;font-weight:500;">${escapeHtml(message)}</div>`;
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function editProfile() {
    showAccountNotice('Profile details are synced from your registered account.');
}

function changePassword() {
    window.location.href = 'signin.html';
}

function becomeArtist() {
    window.location.href = 'artist-application.html';
}

function helpCenter() {
    showAccountNotice('Need help? Reach out to Artreva support at support@artreva.com.');
}

function contactSupport() {
    showAccountNotice('Support email: support@artreva.com');
}

function logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('adminToken');
    localStorage.removeItem('admin');
    window.location.href = 'index.html';
}
