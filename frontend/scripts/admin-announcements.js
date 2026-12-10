// Admin Announcements Page JavaScript
const API_URL = '/api';
let allAnnouncements = [];
let activeFilter = 'all';

function getAdminToken() {
    const raw = localStorage.getItem('adminToken');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function redirectToAdminSignin() {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminLoggedIn');
    window.location.href = 'admin-signin.html';
}

document.addEventListener('DOMContentLoaded', () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = getAdminToken();
    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        redirectToAdminSignin();
        return;
    }

    initLogoutModal();
    initForm();
    initFilterTabs();
    loadAnnouncements();
});

function initLogoutModal() {
    let storedAdmin = {};
    try { storedAdmin = JSON.parse(localStorage.getItem('admin') || '{}'); } catch (_e) {}

    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        const avatar = adminProfile.querySelector('.admin-avatar');
        const label = adminProfile.querySelector('span');
        const name = storedAdmin.fullName || 'Admin';
        if (avatar) avatar.textContent = name.charAt(0).toUpperCase();
        if (label) label.textContent = name;
        adminProfile.addEventListener('click', () => {
            const modal = document.getElementById('adminLogoutModal');
            if (modal) modal.style.display = 'flex';
        });
    }

    const cancelBtn = document.getElementById('cancel-admin-logout');
    const confirmBtn = document.getElementById('confirm-admin-logout');
    const modal = document.getElementById('adminLogoutModal');

    if (cancelBtn && modal) {
        cancelBtn.addEventListener('click', () => { modal.style.display = 'none'; });
    }
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.style.display = 'none';
        });
    }
    if (confirmBtn) {
        confirmBtn.addEventListener('click', () => {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
        });
    }
}

function initFilterTabs() {
    const tabs = document.querySelectorAll('.announcement-tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            activeFilter = tab.getAttribute('data-filter') || 'all';
            renderAnnouncements();
        });
    });
}

function initForm() {
    const form = document.getElementById('createAnnouncementForm');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const adminToken = getAdminToken();
        if (!adminToken) {
            redirectToAdminSignin();
            return;
        }

        const title = (document.getElementById('announcementTitle')?.value || '').trim();
        const audience = (document.getElementById('announcementAudience')?.value || 'artists').trim();
        const message = (document.getElementById('announcementMessage')?.value || '').trim();
        const submitBtn = document.getElementById('submitAnnouncementBtn');

        if (!title || !message) {
            showBanner('Please enter both a title and a message.', true);
            return;
        }

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Sending...';
        }

        try {
            const res = await fetch(`${API_URL}/admin/announcements`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({ title, audience, message })
            });

            if (res.status === 401 || res.status === 403) {
                redirectToAdminSignin();
                return;
            }

            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                throw new Error(data.message || 'Unable to send announcement');
            }

            form.reset();
            showBanner(data.message || 'Announcement sent successfully.', false);
            await loadAnnouncements();
        } catch (err) {
            showBanner(err.message || 'Error sending announcement.', true);
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Send announcement';
            }
        }
    });
}

async function loadAnnouncements() {
    const adminToken = getAdminToken();
    if (!adminToken) return;

    try {
        const res = await fetch(`${API_URL}/admin/announcements?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${adminToken}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        allAnnouncements = (data.success && Array.isArray(data.announcements)) ? data.announcements : [];
        renderAnnouncements();
    } catch (err) {
        console.error('Load announcements error:', err);
    }
}

function renderAnnouncements() {
    const container = document.getElementById('announcements-list-items');
    if (!container) return;

    const filtered = allAnnouncements.filter(a => {
        if (activeFilter === 'artists') return a.audience === 'artists';
        if (activeFilter === 'general') return a.audience === 'all' || a.audience === 'clients';
        return true;
    });

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                </svg>
                <p>No announcements yet</p>
                <p class="empty-state-hint">Create an announcement using the form on the right</p>
            </div>
        `;
        return;
    }

    container.innerHTML = `<div class="announcement-cards-stack">
        ${filtered.map(a => {
            const aud = a.audience || 'all';
            const badgeText = aud === 'artists' ? 'Artists Only' : aud === 'clients' ? 'Users Only' : 'General (All Users & Artists)';
            const dateStr = a.createdAt ? new Date(a.createdAt).toLocaleString() : '';
            return `
                <div class="announcement-card-item">
                    <div class="announcement-card-header">
                        <span class="announcement-card-title">${escapeHtml(a.title)}</span>
                        <span class="announcement-audience-badge ${escapeHtml(aud)}">${escapeHtml(badgeText)}</span>
                    </div>
                    <div class="announcement-card-body">${escapeHtml(a.message)}</div>
                    <div class="announcement-card-footer">
                        <span>Sent ${escapeHtml(dateStr)}</span>
                        <button type="button" class="btn-view delete-announcement-btn" data-id="${escapeHtml(a.id)}" style="padding:0.3rem 0.65rem;font-size:0.78rem;background:#FEE2E2;color:#991B1B;border-color:#FCA5A5;">Delete</button>
                    </div>
                </div>
            `;
        }).join('')}
    </div>`;

    container.querySelectorAll('.delete-announcement-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-id');
            if (!id) return;
            await deleteAnnouncement(id);
        });
    });
}

async function deleteAnnouncement(id) {
    const adminToken = getAdminToken();
    if (!adminToken) return;

    try {
        const res = await fetch(`${API_URL}/admin/announcements/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        if (res.ok) {
            showBanner('Announcement deleted.', false);
            await loadAnnouncements();
        }
    } catch (_err) {
        showBanner('Unable to delete announcement.', true);
    }
}

function showBanner(msg, isError) {
    const banner = document.getElementById('announcement-action-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.style.display = 'block';
    banner.style.background = isError ? '#FEE2E2' : '#D1FAE5';
    banner.style.color = isError ? '#991B1B' : '#065F46';
    banner.style.border = isError ? '1px solid #FCA5A5' : '1px solid #A7F3D0';
    setTimeout(() => { banner.style.display = 'none'; }, 5000);
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
