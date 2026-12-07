// Admin Settings Page JavaScript
const API_URL = '/api';

document.addEventListener('DOMContentLoaded', () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = localStorage.getItem('adminToken');

    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        window.location.href = 'admin-signin.html';
        return;
    }

    const storedAdmin = JSON.parse(localStorage.getItem('admin') || '{}');
    const nameInput = document.getElementById('profile-admin-name');
    const emailInput = document.getElementById('profile-admin-email');
    const roleInput = document.getElementById('profile-admin-role');
    if (nameInput && storedAdmin.fullName) nameInput.value = storedAdmin.fullName;
    if (emailInput && (storedAdmin.email || localStorage.getItem('adminEmail'))) {
        emailInput.value = storedAdmin.email || localStorage.getItem('adminEmail');
    }
    if (roleInput && storedAdmin.role) roleInput.value = storedAdmin.role;

    // Admin profile dropdown (logout)
    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        adminProfile.addEventListener('click', () => {
            if (confirm('Do you want to sign out?')) {
                localStorage.removeItem('adminToken');
                localStorage.removeItem('admin');
                localStorage.removeItem('adminLoggedIn');
                localStorage.removeItem('adminEmail');
                window.location.href = 'admin-signin.html';
            }
        });
    }

    // Settings tabs
    const tabs = document.querySelectorAll('.settings-tab');
    const tabProfile = document.getElementById('tab-profile');
    const tabTeam = document.getElementById('tab-team');

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');

            const target = tab.getAttribute('data-tab');
            if (target === 'team') {
                if (tabProfile) tabProfile.style.display = 'none';
                if (tabTeam) tabTeam.style.display = 'grid';
                loadAdmins();
            } else {
                if (tabTeam) tabTeam.style.display = 'none';
                if (tabProfile) tabProfile.style.display = 'grid';
            }
        });
    });

    // Settings profile form
    const settingsForm = document.querySelector('#tab-profile .settings-form');
    if (settingsForm) {
        settingsForm.addEventListener('submit', (e) => {
            e.preventDefault();
            alert('Settings saved successfully!');
        });
    }

    // Replace current admin form
    const replaceForm = document.getElementById('replace-admin-form');
    const addAdminBtn = document.getElementById('add-admin-btn');

    if (replaceForm) {
        replaceForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            await submitAdminAction('/admin/admins/replace', true);
        });
    }

    if (addAdminBtn) {
        addAdminBtn.addEventListener('click', async () => {
            await submitAdminAction('/admin/admins', false);
        });
    }

    // Security buttons
    const manageBtn = document.querySelector('.btn-manage');
    if (manageBtn) {
        manageBtn.addEventListener('click', () => {
            alert('Two-factor authentication management coming soon!');
        });
    }

    const updatePasswordBtn = document.querySelector('.btn-update-password');
    if (updatePasswordBtn) {
        updatePasswordBtn.addEventListener('click', () => {
            alert('Password update feature coming soon!');
        });
    }
});

function showAdminStatus(message, isError = false) {
    const banner = document.getElementById('admin-action-status');
    if (!banner) return;
    banner.textContent = message;
    banner.className = `admin-status-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
}

async function submitAdminAction(endpoint, isReplace) {
    const fullName = document.getElementById('new-admin-name').value.trim();
    const email = document.getElementById('new-admin-email').value.trim();
    const password = document.getElementById('new-admin-password').value;
    const token = localStorage.getItem('adminToken');

    if (!fullName || !email || password.length < 8) {
        showAdminStatus('Please enter a valid name, email, and password (at least 8 characters).', true);
        return;
    }

    try {
        const res = await fetch(`${API_URL}${endpoint}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ fullName, email, password })
        });
        const data = await res.json();

        if (!res.ok || !data.success) {
            showAdminStatus(data.message || 'Operation failed.', true);
            return;
        }

        if (isReplace && data.token && data.admin) {
            localStorage.setItem('adminToken', data.token);
            localStorage.setItem('admin', JSON.stringify(data.admin));
            localStorage.setItem('adminEmail', data.admin.email);
            const nameInput = document.getElementById('profile-admin-name');
            const emailInput = document.getElementById('profile-admin-email');
            if (nameInput) nameInput.value = data.admin.fullName;
            if (emailInput) emailInput.value = data.admin.email;
        }

        document.getElementById('replace-admin-form').reset();
        showAdminStatus(data.message || 'Admin updated successfully!');
        await loadAdmins();
    } catch (error) {
        console.error('Admin action error:', error);
        showAdminStatus('Unable to connect to server.', true);
    }
}

async function loadAdmins() {
    const listEl = document.getElementById('admins-list');
    if (!listEl) return;
    const token = localStorage.getItem('adminToken');
    const currentAdmin = JSON.parse(localStorage.getItem('admin') || '{}');

    try {
        const res = await fetch(`${API_URL}/admin/admins`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();

        if (!res.ok || !data.success) {
            listEl.innerHTML = '<p>Unable to load admins.</p>';
            return;
        }

        const admins = data.admins || [];
        listEl.innerHTML = admins.map(a => `
            <div class="admin-list-item">
                <div class="admin-list-meta">
                    <strong>${escapeHtml(a.fullName || 'Admin')}${a.id === currentAdmin.id ? ' (You)' : ''}</strong>
                    <span>${escapeHtml(a.email || '')} · ${escapeHtml(a.role || 'super-admin')}</span>
                </div>
                ${admins.length > 1 ? `<button type="button" class="btn-delete-admin" onclick="deleteAdminAccount('${a.id}')">Delete</button>` : ''}
            </div>
        `).join('');
    } catch (error) {
        console.error('Load admins error:', error);
        listEl.innerHTML = '<p>Error loading admins.</p>';
    }
}

async function deleteAdminAccount(id) {
    const token = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/admins/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showAdminStatus(data.message || 'Unable to delete admin.', true);
            return;
        }
        if (data.deletedSelf) {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
            return;
        }
        showAdminStatus('Admin deleted successfully.');
        await loadAdmins();
    } catch (error) {
        console.error('Delete admin error:', error);
        showAdminStatus('Unable to delete admin.', true);
    }
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
