// Admin Image Collections Directory Hub (Links strictly to separated Landing Page & User Gallery managers)
const API_URL = '/api';

function getAdminToken() {
    const raw = localStorage.getItem('adminToken');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function redirectToAdminSignin() {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminLoggedIn');
    window.location.href = 'admin-signin.html';
}

function safeParseJson(raw, fallback = {}) {
    try {
        return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
        return fallback;
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = getAdminToken();
    const storedAdmin = safeParseJson(localStorage.getItem('admin'), {});

    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        redirectToAdminSignin();
        return;
    }

    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        const avatar = adminProfile.querySelector('.admin-avatar');
        const label = adminProfile.querySelector('span');
        const name = storedAdmin.fullName || 'Admin';
        if (avatar) avatar.textContent = name.charAt(0).toUpperCase();
        if (label) label.textContent = name;
        adminProfile.addEventListener('click', () => {
            const logoutModal = document.getElementById('adminLogoutModal');
            if (logoutModal) logoutModal.style.display = 'flex';
        });
    }

    const cancelLogout = document.getElementById('cancel-admin-logout');
    const confirmLogout = document.getElementById('confirm-admin-logout');
    if (cancelLogout) {
        cancelLogout.addEventListener('click', () => {
            const logoutModal = document.getElementById('adminLogoutModal');
            if (logoutModal) logoutModal.style.display = 'none';
        });
    }
    if (confirmLogout) {
        confirmLogout.addEventListener('click', () => {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
        });
    }

    try {
        const [landRes, ugRes] = await Promise.all([
            fetch(`${API_URL}/landing-images/admin`, {
                headers: { 'Authorization': `Bearer ${adminToken}` },
                cache: 'no-store'
            }),
            fetch(`${API_URL}/user-gallery/admin`, {
                headers: { 'Authorization': `Bearer ${adminToken}` },
                cache: 'no-store'
            })
        ]);

        if (landRes.status === 401 || landRes.status === 403 || ugRes.status === 401 || ugRes.status === 403) {
            redirectToAdminSignin();
            return;
        }

        const landData = await landRes.json().catch(() => ({}));
        const ugData = await ugRes.json().catch(() => ({}));

        const landStats = document.getElementById('hub-landing-stats');
        if (landStats && Array.isArray(landData.items)) {
            const enabled = landData.items.filter(i => i.enabled !== false).length;
            landStats.textContent = `${enabled} enabled / ${landData.items.length} total landing images`;
        }

        const ugStats = document.getElementById('hub-ug-stats');
        if (ugStats && Array.isArray(ugData.items)) {
            const enabled = ugData.items.filter(i => i.enabled !== false).length;
            const cats = Array.isArray(ugData.categories) ? ugData.categories.length : 0;
            ugStats.textContent = `${enabled} enabled / ${ugData.items.length} gallery images · ${cats} categories`;
        }
    } catch (_err) {
        const landStats = document.getElementById('hub-landing-stats');
        const ugStats = document.getElementById('hub-ug-stats');
        if (landStats) landStats.textContent = 'Ready to manage landing page images';
        if (ugStats) ugStats.textContent = 'Ready to manage user gallery images';
    }
});
