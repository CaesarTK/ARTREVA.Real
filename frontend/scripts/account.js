// Account Page JavaScript
const API_URL = '/api';

let currentUser = {};
let selectedAvatarChoice = '';
let pendingAvatarFile = null;
let infoConfirmCallback = null;

function safeParseJson(raw, fallback = {}) {
    try {
        return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
        return fallback;
    }
}

function getCleanToken() {
    const raw = localStorage.getItem('token');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function redirectToSignin(noticeMessage = '') {
    try {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        if (noticeMessage) sessionStorage.setItem('authNotice', noticeMessage);
    } catch (_e) {}
    window.location.replace('signin.html');
}

document.addEventListener('DOMContentLoaded', async () => {
    const token = getCleanToken();
    currentUser = safeParseJson(localStorage.getItem('user'), {});

    if (!token) {
        redirectToSignin();
        return;
    }

    renderUserHeader();
    initEditProfileModal();
    initInfoModal();
    bindActions();
    await syncUserFromServer();
});

async function syncUserFromServer() {
    const token = getCleanToken();
    if (!token) return;
    try {
        const res = await fetch(`${API_URL}/auth/me?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || res.status === 403) {
            redirectToSignin(data.message || 'Your session expired. Please sign in again.');
            return;
        }
        if (res.ok && data.success && data.user) {
            currentUser = { ...currentUser, ...data.user };
            localStorage.setItem('user', JSON.stringify(currentUser));
            renderUserHeader();
        }
    } catch (_err) {}
}

function renderUserHeader() {
    const name = currentUser.fullName || 'User';
    const email = currentUser.email || '';
    const role = currentUser.role || 'client';
    const avatarUrl = currentUser.avatarUrl || '';

    document.getElementById('user-name').textContent = name;
    document.getElementById('user-email').textContent = email;

    const rolePill = document.getElementById('user-role-pill');
    if (rolePill) rolePill.textContent = role === 'artist' ? 'Verified Artist' : 'Client';

    const avatarWrap = document.getElementById('account-avatar-wrap');
    if (avatarWrap) {
        if (avatarUrl) {
            avatarWrap.innerHTML = `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}">`;
        } else {
            avatarWrap.innerHTML = `<span style="font-size:1.85rem;font-weight:700;color:#2B2D42;">${escapeHtml(name.charAt(0).toUpperCase())}</span>`;
        }
    }

    const artistTitle = document.getElementById('artist-option-title');
    const artistDesc = document.getElementById('artist-option-desc');
    if (role === 'artist') {
        if (artistTitle) artistTitle.textContent = 'My Artist Studio & Portfolio';
        if (artistDesc) artistDesc.textContent = 'Manage your artist profile, avatar, and portfolio works';
    } else {
        if (artistTitle) artistTitle.textContent = 'Become an Artist';
        if (artistDesc) artistDesc.textContent = 'Apply to sell your artwork on Artreva';
    }
}

function bindActions() {
    const artistBtn = document.getElementById('artist-action-btn');
    if (artistBtn) {
        artistBtn.addEventListener('click', () => {
            if (currentUser.role === 'artist') {
                window.location.href = 'artist-profile.html';
            } else {
                window.location.href = 'artist-application.html';
            }
        });
    }

    const pwBtn = document.getElementById('change-password-btn');
    if (pwBtn) {
        pwBtn.addEventListener('click', async () => {
            if (!currentUser.email) return;
            openInfoModal(
                'Reset Password',
                `Send a password reset email to ${currentUser.email}?`,
                'Send reset link',
                async () => {
                    try {
                        const res = await fetch(`${API_URL}/auth/forgot-password`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email: currentUser.email })
                        });
                        const data = await res.json();
                        showBanner(data.message || 'Check your email for the password reset link.', !res.ok || !data.success);
                    } catch (_err) {
                        showBanner('Unable to send reset email right now.', true);
                    }
                }
            );
        });
    }

    const helpBtn = document.getElementById('help-center-btn');
    if (helpBtn) {
        helpBtn.addEventListener('click', () => {
            openInfoModal(
                'Artreva Help Center',
                'Browse verified artists from Explore, message any artist directly from Messages, and submit custom commission requests with reference images. Agreed commission prices are paid through Paystack Checkout and cleared after delivery confirmation.'
            );
        });
    }

    const supportBtn = document.getElementById('contact-support-btn');
    if (supportBtn) {
        supportBtn.addEventListener('click', () => {
            openInfoModal(
                'Contact Support',
                'Need help with a commission or artist account? Reach our support desk at support@artreva.com.'
            );
        });
    }

    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            openInfoModal(
                'Log Out',
                'Are you sure you want to log out of your Artreva account?',
                'Log out',
                () => {
                    localStorage.removeItem('token');
                    localStorage.removeItem('user');
                    localStorage.removeItem('adminToken');
                    localStorage.removeItem('admin');
                    window.location.href = 'index.html';
                }
            );
        });
    }
}

function initEditProfileModal() {
    const openBtn = document.getElementById('edit-profile-btn');
    const modal = document.getElementById('editProfileModal');
    const closeBtn = document.getElementById('close-edit-profile-modal');
    const cancelBtn = document.getElementById('cancel-edit-profile-modal');
    const uploadInput = document.getElementById('account-avatar-upload');
    const form = document.getElementById('edit-profile-form');
    const suggestionBtns = document.querySelectorAll('#account-suggested-avatars .suggested-avatar-option');

    const closeModal = () => {
        if (modal) modal.style.display = 'none';
    };

    if (openBtn) {
        openBtn.addEventListener('click', () => {
            pendingAvatarFile = null;
            selectedAvatarChoice = currentUser.avatarUrl || '';
            document.getElementById('account-edit-fullname').value = currentUser.fullName || '';
            updateModalAvatarPreview(selectedAvatarChoice, currentUser.fullName || 'U');

            suggestionBtns.forEach(btn => {
                btn.classList.toggle('selected', btn.getAttribute('data-avatar') === selectedAvatarChoice);
            });

            if (modal) modal.style.display = 'flex';
        });
    }

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }

    suggestionBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            pendingAvatarFile = null;
            if (uploadInput) uploadInput.value = '';
            selectedAvatarChoice = btn.getAttribute('data-avatar') || '';
            suggestionBtns.forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            updateModalAvatarPreview(selectedAvatarChoice, document.getElementById('account-edit-fullname').value);
        });
    });

    if (uploadInput) {
        uploadInput.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            pendingAvatarFile = file;
            suggestionBtns.forEach(b => b.classList.remove('selected'));
            const reader = new FileReader();
            reader.onload = (ev) => {
                updateModalAvatarPreview(ev.target.result, document.getElementById('account-edit-fullname').value);
            };
            reader.readAsDataURL(file);
        });
    }

    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const token = getCleanToken();
            const saveBtn = document.getElementById('save-account-profile-btn');
            if (!token) {
                redirectToSignin('Please sign in again.');
                return;
            }

            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = 'Saving...';
            }

            try {
                let finalAvatarUrl = selectedAvatarChoice;

                if (pendingAvatarFile) {
                    const fd = new FormData();
                    fd.append('avatar', pendingAvatarFile);
                    const upRes = await fetch(`${API_URL}/auth/avatar`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${token}` },
                        body: fd
                    });
                    const upData = await upRes.json().catch(() => ({}));
                    if (upRes.status === 401 || upRes.status === 403) {
                        redirectToSignin(upData.message || 'Your session expired.');
                        return;
                    }
                    if (!upRes.ok || !upData.success) {
                        throw new Error(upData.message || 'Unable to upload profile image');
                    }
                    finalAvatarUrl = upData.avatarUrl;
                }

                const fullName = document.getElementById('account-edit-fullname').value.trim();
                const res = await fetch(`${API_URL}/auth/profile`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({
                        fullName,
                        avatarUrl: finalAvatarUrl
                    })
                });
                const data = await res.json().catch(() => ({}));
                if (res.status === 401 || res.status === 403) {
                    redirectToSignin(data.message || 'Your session expired.');
                    return;
                }
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Unable to update profile');
                }

                currentUser = { ...currentUser, ...data.user };
                localStorage.setItem('user', JSON.stringify(currentUser));
                renderUserHeader();
                closeModal();
                showBanner('Profile and avatar updated.', false);
            } catch (err) {
                showBanner(err.message || 'Error updating profile.', true);
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.textContent = 'Save changes';
                }
            }
        });
    }
}

function updateModalAvatarPreview(url, name) {
    const preview = document.getElementById('account-modal-avatar-preview');
    if (!preview) return;
    if (url) {
        preview.innerHTML = `<img src="${escapeHtml(url)}" alt="${escapeHtml(name)}" style="width:100%;height:100%;object-fit:cover;display:block;">`;
    } else {
        preview.innerHTML = `<span>${escapeHtml(String(name || 'U').charAt(0).toUpperCase())}</span>`;
    }
}

function initInfoModal() {
    const modal = document.getElementById('accountInfoModal');
    const closeBtn = document.getElementById('close-info-modal');
    const cancelBtn = document.getElementById('info-modal-cancel');
    const confirmBtn = document.getElementById('info-modal-confirm');

    const closeModal = () => {
        if (modal) modal.style.display = 'none';
        infoConfirmCallback = null;
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }
    if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
            const cb = infoConfirmCallback;
            closeModal();
            if (typeof cb === 'function') await cb();
        });
    }
}

function openInfoModal(title, message, confirmLabel = null, onConfirm = null) {
    const modal = document.getElementById('accountInfoModal');
    const titleEl = document.getElementById('info-modal-title');
    const bodyEl = document.getElementById('info-modal-body');
    const cancelBtn = document.getElementById('info-modal-cancel');
    const confirmBtn = document.getElementById('info-modal-confirm');

    if (titleEl) titleEl.textContent = title;
    if (bodyEl) bodyEl.textContent = message;

    infoConfirmCallback = onConfirm;
    if (cancelBtn) cancelBtn.style.display = onConfirm ? 'inline-flex' : 'none';
    if (confirmBtn) confirmBtn.textContent = confirmLabel || 'OK';
    if (modal) modal.style.display = 'flex';
}

function showBanner(msg, isError) {
    const banner = document.getElementById('account-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.className = `inline-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
    setTimeout(() => {
        banner.style.display = 'none';
    }, 4500);
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
