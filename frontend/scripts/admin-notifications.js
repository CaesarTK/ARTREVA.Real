// Admin Notifications Page JavaScript
let allNotifications = [];
let currentTab = 'all';
let currentFilter = 'all';

function safeParseJson(raw, fallback = {}) {
    try {
        return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
        return fallback;
    }
}

function getAdminToken() {
    const raw = localStorage.getItem('adminToken');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

document.addEventListener('DOMContentLoaded', async () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = getAdminToken();
    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        localStorage.removeItem('adminToken');
        localStorage.removeItem('adminLoggedIn');
        window.location.href = 'admin-signin.html';
        return;
    }

    const storedAdmin = safeParseJson(localStorage.getItem('admin'), {});
    const adminProfile = document.querySelector('.admin-profile');
    const logoutModal = document.getElementById('adminLogoutModal');
    const cancelLogoutBtn = document.getElementById('cancel-admin-logout');
    const confirmLogoutBtn = document.getElementById('confirm-admin-logout');
    if (adminProfile) {
        const avatar = adminProfile.querySelector('.admin-avatar');
        const label = adminProfile.querySelector('span');
        const name = storedAdmin.fullName || 'Admin';
        if (avatar) avatar.textContent = name.charAt(0).toUpperCase();
        if (label) label.textContent = name;

        adminProfile.addEventListener('click', () => {
            if (logoutModal) {
                logoutModal.style.display = 'flex';
            }
        });
    }
    if (cancelLogoutBtn && logoutModal) {
        cancelLogoutBtn.addEventListener('click', () => {
            logoutModal.style.display = 'none';
        });
    }
    if (logoutModal) {
        logoutModal.addEventListener('click', (e) => {
            if (e.target === logoutModal) logoutModal.style.display = 'none';
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && logoutModal.style.display === 'flex') {
                logoutModal.style.display = 'none';
            }
        });
    }
    if (confirmLogoutBtn) {
        confirmLogoutBtn.addEventListener('click', () => {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
        });
    }

    const urlTab = new URLSearchParams(window.location.search).get('tab');
    if (urlTab && ['all', 'unread', 'archived'].includes(urlTab)) {
        currentTab = urlTab;
    }

    const tabs = document.querySelectorAll('.notif-tab');
    tabs.forEach(tab => {
        tab.classList.toggle('active', (tab.getAttribute('data-tab') || 'all') === currentTab);
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentTab = tab.getAttribute('data-tab') || 'all';
            renderNotificationsList();
        });
    });

    const filterSelect = document.getElementById('notif-activity-filter');
    if (filterSelect) {
        filterSelect.addEventListener('change', () => {
            currentFilter = filterSelect.value || 'all';
            renderNotificationsList();
        });
    }

    const markReadBtn = document.querySelector('.btn-mark-read');
    if (markReadBtn) {
        markReadBtn.addEventListener('click', async () => {
            if (window.AdminNotificationsHelper) {
                window.AdminNotificationsHelper.markAllRead(allNotifications);
                window.dispatchEvent(new CustomEvent('adminNotificationsUpdated'));
            }
            await refreshNotifications();
        });
    }

    window.addEventListener('adminNotificationsUpdated', refreshNotifications);
    await refreshNotifications();
});

async function refreshNotifications() {
    if (!window.AdminNotificationsHelper) return;
    allNotifications = await window.AdminNotificationsHelper.fetchAdminNotifications();
    window.AdminNotificationsHelper.updateBadgeCounts(allNotifications);
    renderNotificationsList();
}

function renderNotificationsList() {
    const container = document.querySelector('.notifications-list');
    if (!container) return;

    let items = [...allNotifications];

    if (currentTab === 'unread') {
        items = items.filter(i => i.unread && !i.archived);
    } else if (currentTab === 'archived') {
        items = items.filter(i => i.archived);
    } else {
        items = items.filter(i => !i.archived);
    }

    if (currentFilter !== 'all') {
        items = items.filter(i => i.type === currentFilter);
    }

    if (items.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                </svg>
                <p>No notifications here</p>
                <p class="empty-state-hint">Important artist and user updates will appear here</p>
            </div>
        `;
        return;
    }

    container.innerHTML = items.map(item => {
        const safeHref = /^[a-z0-9-]+\.html$/i.test(item.href || '') ? item.href : 'admin-notifications.html';
        return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:1rem 1.25rem;border-radius:12px;border:1px solid #E5E7EB;margin-bottom:0.75rem;background:${item.unread ? '#FFF7ED' : '#FFFFFF'};">
            <div style="display:flex;align-items:flex-start;gap:0.875rem;min-width:0;flex:1;">
                <span style="width:10px;height:10px;border-radius:50%;margin-top:6px;flex-shrink:0;background:${item.unread ? '#D94F30' : '#D1D5DB'};"></span>
                <div>
                    <div style="font-weight:${item.unread ? '600' : '500'};color:#2B2D42;font-size:0.98rem;">${escapeHtml(item.title)}</div>
                    <div style="color:#6B6B7B;font-size:0.85rem;margin-top:0.2rem;">${escapeHtml(item.subtitle)} · ${item.createdAt ? new Date(item.createdAt).toLocaleString() : 'Recently'}</div>
                </div>
            </div>
            <div style="display:flex;gap:0.5rem;flex-shrink:0;">
                <a href="${escapeHtml(safeHref)}" class="btn-view" style="text-decoration:none;">Open</a>
                ${item.unread ? `<button type="button" class="btn-view js-notif-read" data-notif-id="${escapeHtml(item.id)}">Mark read</button>` : ''}
                ${!item.archived ? `<button type="button" class="btn-view js-notif-archive" data-notif-id="${escapeHtml(item.id)}">Archive</button>` : ''}
            </div>
        </div>
    `;
    }).join('');

    container.querySelectorAll('.js-notif-read').forEach(btn => {
        btn.addEventListener('click', () => markOneRead(btn.getAttribute('data-notif-id') || ''));
    });
    container.querySelectorAll('.js-notif-archive').forEach(btn => {
        btn.addEventListener('click', () => archiveOne(btn.getAttribute('data-notif-id') || ''));
    });
}

async function markOneRead(id) {
    if (window.AdminNotificationsHelper) {
        window.AdminNotificationsHelper.markRead(id);
        window.dispatchEvent(new CustomEvent('adminNotificationsUpdated'));
    }
    await refreshNotifications();
}

async function archiveOne(id) {
    if (window.AdminNotificationsHelper) {
        window.AdminNotificationsHelper.archiveItem(id);
        window.dispatchEvent(new CustomEvent('adminNotificationsUpdated'));
    }
    await refreshNotifications();
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
