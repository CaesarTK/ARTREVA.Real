// Admin Settings Page JavaScript
const API_URL = '/api';

let pendingSettingsConfirm = null;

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

function redirectToAdminSignin() {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('admin');
    localStorage.removeItem('adminLoggedIn');
    localStorage.removeItem('adminEmail');
    window.location.href = 'admin-signin.html';
}

function openSettingsConfirmModal(title, message, proceedLabel, onConfirm) {
    const modal = document.getElementById('adminSettingsConfirmModal');
    const titleEl = document.getElementById('settings-confirm-title');
    const msgEl = document.getElementById('settings-confirm-message');
    const proceedBtn = document.getElementById('settings-confirm-proceed');
    if (!modal || !titleEl || !msgEl || !proceedBtn) return;

    titleEl.textContent = title;
    msgEl.textContent = message;
    proceedBtn.textContent = proceedLabel || 'Confirm';
    pendingSettingsConfirm = onConfirm;
    modal.style.display = 'flex';
}

function closeSettingsConfirmModal() {
    const modal = document.getElementById('adminSettingsConfirmModal');
    if (modal) modal.style.display = 'none';
    pendingSettingsConfirm = null;
}

function showProfileStatus(message, isError = false) {
    const banner = document.getElementById('settings-profile-status');
    if (!banner) return;
    banner.textContent = message;
    banner.className = `admin-status-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
}

document.addEventListener('DOMContentLoaded', () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = getAdminToken();

    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        redirectToAdminSignin();
        return;
    }

    const storedAdmin = safeParseJson(localStorage.getItem('admin'), {});
    const adminName = storedAdmin.fullName || 'Admin';
    const avatarEl = document.querySelector('.admin-profile .admin-avatar');
    const labelEl = document.querySelector('.admin-profile span');
    if (avatarEl) avatarEl.textContent = adminName.charAt(0).toUpperCase();
    if (labelEl) labelEl.textContent = adminName;

    const nameInput = document.getElementById('profile-admin-name');
    const emailInput = document.getElementById('profile-admin-email');
    const roleInput = document.getElementById('profile-admin-role');
    if (nameInput && storedAdmin.fullName) nameInput.value = storedAdmin.fullName;
    if (emailInput && (storedAdmin.email || localStorage.getItem('adminEmail'))) {
        emailInput.value = storedAdmin.email || localStorage.getItem('adminEmail');
    }
    if (roleInput && storedAdmin.role) roleInput.value = storedAdmin.role;

    const cancelConfirmBtn = document.getElementById('settings-confirm-cancel');
    const proceedConfirmBtn = document.getElementById('settings-confirm-proceed');
    const confirmModal = document.getElementById('adminSettingsConfirmModal');
    if (cancelConfirmBtn) cancelConfirmBtn.addEventListener('click', closeSettingsConfirmModal);
    if (confirmModal) {
        confirmModal.addEventListener('click', (e) => {
            if (e.target === confirmModal) closeSettingsConfirmModal();
        });
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && confirmModal && confirmModal.style.display === 'flex') {
            closeSettingsConfirmModal();
        }
    });
    if (proceedConfirmBtn) {
        proceedConfirmBtn.addEventListener('click', async () => {
            const cb = pendingSettingsConfirm;
            closeSettingsConfirmModal();
            if (typeof cb === 'function') await cb();
        });
    }

    // Admin profile dropdown (logout)
    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        adminProfile.addEventListener('click', () => {
            openSettingsConfirmModal(
                'Sign out of Admin',
                'Are you sure you want to sign out of the Artreva Admin portal?',
                'Sign out',
                () => redirectToAdminSignin()
            );
        });
    }

    // Settings tabs
    const tabs = document.querySelectorAll('.settings-tab');
    const tabProfile = document.getElementById('tab-profile');
    const tabTeam = document.getElementById('tab-team');
    const tabPlatform = document.getElementById('tab-platform');
    const profileSection = document.getElementById('settings-profile-section');
    const securitySection = document.getElementById('settings-security-section');

    function activateSettingsTab(target) {
        const cleanTarget = ['profile', 'security', 'team', 'platform'].includes(target) ? target : 'profile';
        tabs.forEach(t => {
            t.classList.toggle('active', t.getAttribute('data-tab') === cleanTarget);
        });

        if (tabProfile) tabProfile.style.display = 'none';
        if (tabTeam) tabTeam.style.display = 'none';
        if (tabPlatform) tabPlatform.style.display = 'none';

        if (cleanTarget === 'team') {
            if (tabTeam) tabTeam.style.display = 'grid';
            loadAdmins();
        } else if (cleanTarget === 'platform') {
            if (tabPlatform) tabPlatform.style.display = 'grid';
        } else if (cleanTarget === 'security') {
            if (tabProfile) {
                tabProfile.style.display = 'grid';
                tabProfile.classList.add('single-col');
            }
            if (profileSection) profileSection.style.display = 'none';
            if (securitySection) securitySection.style.display = 'block';
        } else {
            if (tabProfile) {
                tabProfile.style.display = 'grid';
                tabProfile.classList.add('single-col');
            }
            if (profileSection) profileSection.style.display = 'block';
            if (securitySection) securitySection.style.display = 'none';
        }
    }

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            activateSettingsTab(tab.getAttribute('data-tab') || 'profile');
        });
    });

    const initialTab = new URLSearchParams(window.location.search).get('tab');
    activateSettingsTab(initialTab || 'profile');

    // Settings profile form
    const settingsForm = document.querySelector('#tab-profile .settings-form');
    if (settingsForm) {
        settingsForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const updatedName = (nameInput?.value || '').trim();
            const updatedEmail = (emailInput?.value || '').trim();
            const updatedAdmin = {
                ...storedAdmin,
                ...(updatedName ? { fullName: updatedName } : {}),
                ...(updatedEmail ? { email: updatedEmail } : {})
            };
            localStorage.setItem('admin', JSON.stringify(updatedAdmin));
            if (updatedName) {
                if (avatarEl) avatarEl.textContent = updatedName.charAt(0).toUpperCase();
                if (labelEl) labelEl.textContent = updatedName;
            }
            showProfileStatus('Workspace preferences saved.', false);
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
    const manageBtn = document.querySelector('#settings-security-section .btn-manage');
    if (manageBtn) {
        manageBtn.addEventListener('click', () => {
            const secBanner = document.getElementById('settings-security-status');
            if (secBanner) {
                secBanner.textContent = 'Two-factor authentication is enforced on administrator accounts.';
                secBanner.className = 'admin-status-banner success';
                secBanner.style.display = 'block';
            } else {
                showProfileStatus('Two-factor authentication is enforced on administrator accounts.', false);
            }
        });
    }

    const updatePasswordBtn = document.querySelector('.btn-update-password');
    if (updatePasswordBtn) {
        updatePasswordBtn.addEventListener('click', () => {
            activateSettingsTab('team');
            showAdminStatus('To rotate credentials, create or replace an administrator account below.', false);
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
    const token = getAdminToken();
    if (!token) {
        redirectToAdminSignin();
        return;
    }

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
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));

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
            const avatarEl = document.querySelector('.admin-profile .admin-avatar');
            const labelEl = document.querySelector('.admin-profile span');
            if (avatarEl) avatarEl.textContent = data.admin.fullName.charAt(0).toUpperCase();
            if (labelEl) labelEl.textContent = data.admin.fullName;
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
    const token = getAdminToken();
    if (!token) {
        redirectToAdminSignin();
        return;
    }
    const currentAdmin = safeParseJson(localStorage.getItem('admin'), {});

    try {
        const res = await fetch(`${API_URL}/admin/admins`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));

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
                ${admins.length > 1 ? `<button type="button" class="btn-delete-admin" data-admin-id="${escapeHtml(a.id)}" data-admin-name="${escapeHtml(a.fullName || a.email || 'Admin')}">Delete</button>` : ''}
            </div>
        `).join('');

        listEl.querySelectorAll('.btn-delete-admin').forEach(btn => {
            btn.addEventListener('click', () => {
                const targetId = btn.getAttribute('data-admin-id');
                const targetName = btn.getAttribute('data-admin-name') || 'this admin';
                openSettingsConfirmModal(
                    'Delete administrator account',
                    `Are you sure you want to remove ${targetName}?`,
                    'Delete admin',
                    () => deleteAdminAccount(targetId)
                );
            });
        });
    } catch (error) {
        console.error('Load admins error:', error);
        listEl.innerHTML = '<p>Error loading admins.</p>';
    }
}

async function deleteAdminAccount(id) {
    const token = getAdminToken();
    if (!token || !id) return;
    try {
        const res = await fetch(`${API_URL}/admin/admins/${encodeURIComponent(id)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showAdminStatus(data.message || 'Unable to delete admin.', true);
            return;
        }
        if (data.deletedSelf) {
            redirectToAdminSignin();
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
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

