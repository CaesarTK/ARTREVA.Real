// Admin Users Management JavaScript
const API_URL = '/api';

let allUsers = [];
let pendingAction = null;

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

document.addEventListener('DOMContentLoaded', () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = getAdminToken();
    const storedAdmin = safeParseJson(localStorage.getItem('admin'), {});

    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        redirectToAdminSignin();
        return;
    }

    const displayNameEl = document.getElementById('admin-display-name');
    const avatarEl = document.getElementById('admin-avatar-initial');
    const adminName = storedAdmin.fullName || 'Admin';
    if (displayNameEl) displayNameEl.textContent = adminName;
    if (avatarEl) avatarEl.textContent = adminName.charAt(0).toUpperCase();

    const logoutTrigger = document.getElementById('admin-logout-trigger');
    if (logoutTrigger) {
        logoutTrigger.addEventListener('click', () => {
            openConfirmModal(
                'Sign out of Admin',
                'Are you sure you want to sign out of the Artreva Admin portal?',
                'Sign out',
                false,
                () => {
                    localStorage.removeItem('adminToken');
                    localStorage.removeItem('admin');
                    localStorage.removeItem('adminLoggedIn');
                    localStorage.removeItem('adminEmail');
                    window.location.href = 'admin-signin.html';
                }
            );
        });
    }

    const searchInput = document.getElementById('user-search');
    const topSearchInput = document.getElementById('top-user-search');
    const roleFilter = document.getElementById('roleFilter');
    const statusFilter = document.getElementById('statusFilter');
    const refreshBtn = document.getElementById('refresh-users-btn');

    const urlParams = new URLSearchParams(window.location.search);
    const urlRole = urlParams.get('role');
    const urlStatus = urlParams.get('status');
    const urlSearch = urlParams.get('search');
    if (roleFilter && urlRole) roleFilter.value = urlRole;
    if (statusFilter && urlStatus) statusFilter.value = urlStatus;
    if (urlSearch) {
        if (searchInput) searchInput.value = urlSearch;
        if (topSearchInput) topSearchInput.value = urlSearch;
    }

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            if (topSearchInput) topSearchInput.value = searchInput.value;
            applyFilters();
        });
    }
    if (topSearchInput) {
        topSearchInput.addEventListener('input', () => {
            if (searchInput) searchInput.value = topSearchInput.value;
            applyFilters();
        });
    }
    if (roleFilter) roleFilter.addEventListener('change', applyFilters);
    if (statusFilter) statusFilter.addEventListener('change', applyFilters);
    if (refreshBtn) refreshBtn.addEventListener('click', loadUsers);

    const cancelBtn = document.getElementById('confirm-modal-cancel');
    const proceedBtn = document.getElementById('confirm-modal-proceed');
    if (cancelBtn) cancelBtn.addEventListener('click', closeConfirmModal);
    if (proceedBtn) {
        proceedBtn.addEventListener('click', async () => {
            const action = pendingAction;
            closeConfirmModal();
            if (typeof action === 'function') {
                await action();
            }
        });
    }

    loadUsers();
});

async function loadUsers() {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    const tbody = document.getElementById('users-table-body');

    if (tbody) {
        tbody.innerHTML = `
            <tr class="empty-state-row">
                <td colspan="5"><div class="empty-state"><p>Loading user accounts...</p></div></td>
            </tr>
        `;
    }

    try {
        const res = await fetch(`${API_URL}/admin/users?limit=200`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            },
            cache: 'no-store'
        });

        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }

        const data = await res.json().catch(() => ({}));
        if (!data.success) {
            showBanner(data.message || 'Unable to load users.', true);
            allUsers = [];
        } else {
            allUsers = Array.isArray(data.users) ? data.users : [];
        }

        updateStats(allUsers);
        applyFilters();
    } catch (error) {
        console.error('Load users error:', error);
        showBanner('Error loading user accounts. Please try again.', true);
        if (tbody) {
            tbody.innerHTML = `
                <tr class="empty-state-row">
                    <td colspan="5"><div class="empty-state"><p>Error loading user accounts</p></div></td>
                </tr>
            `;
        }
    }
}

function updateStats(users) {
    const total = users.length;
    const active = users.filter(u => (u.status || 'active') === 'active').length;
    const clients = users.filter(u => (u.role || 'client') === 'client').length;
    const restricted = users.filter(u => u.status === 'suspended' || u.status === 'deactivated').length;

    const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
    };

    setVal('total-users', total);
    setVal('active-users', active);
    setVal('client-users', clients);
    setVal('restricted-users', restricted);
}

function applyFilters() {
    const query = (document.getElementById('user-search')?.value || '').trim().toLowerCase();
    const roleVal = (document.getElementById('roleFilter')?.value || 'all').toLowerCase();
    const statusVal = (document.getElementById('statusFilter')?.value || 'all').toLowerCase();

    let filtered = [...allUsers];

    if (roleVal !== 'all') {
        filtered = filtered.filter(u => (u.role || 'client').toLowerCase() === roleVal);
    }

    if (statusVal !== 'all') {
        filtered = filtered.filter(u => (u.status || 'active').toLowerCase() === statusVal);
    }

    if (query) {
        filtered = filtered.filter(u => {
            const name = (u.full_name || '').toLowerCase();
            const email = (u.email || '').toLowerCase();
            const id = (u.id || '').toLowerCase();
            return name.includes(query) || email.includes(query) || id.includes(query);
        });
    }

    renderUsers(filtered);
}

function renderUsers(users) {
    const tbody = document.getElementById('users-table-body');
    const countEl = document.getElementById('users-results-count');
    if (!tbody) return;

    if (users.length === 0) {
        tbody.innerHTML = `
            <tr class="empty-state-row">
                <td colspan="5">
                    <div class="empty-state">
                        <p>No user accounts found</p>
                        <p class="empty-state-hint">Registered client and artist accounts will appear here</p>
                    </div>
                </td>
            </tr>
        `;
        if (countEl) countEl.style.display = 'none';
        return;
    }

    tbody.innerHTML = users.map(user => {
        const name = user.full_name || 'User';
        const email = user.email || 'No email';
        const initial = name.charAt(0).toUpperCase();
        const role = (user.role || 'client').toLowerCase();
        const roleLabel = role.charAt(0).toUpperCase() + role.slice(1);
        const status = (user.status || 'active').toLowerCase();
        const badgeClass = status === 'active' ? 'active' : status === 'suspended' ? 'suspended' : 'deactivated';
        const statusLabel = status === 'active' ? 'Active' : status === 'suspended' ? 'Suspended' : 'Deactivated';
        const joinedDate = formatDate(user.created_at);

        const safeNameAttr = escapeHtml(name).replace(/'/g, '&#39;');
        const safeEmailAttr = escapeHtml(email).replace(/'/g, '&#39;');

        return `
            <tr>
                <td>
                    <div class="artist-info">
                        <div class="artist-avatar-placeholder">${escapeHtml(initial)}</div>
                        <div class="artist-details">
                            <span class="artist-name">${escapeHtml(name)}</span>
                            <span class="artist-email">${escapeHtml(email)}</span>
                        </div>
                    </div>
                </td>
                <td>${escapeHtml(roleLabel)}</td>
                <td><span class="status-badge ${badgeClass}">${statusLabel}</span></td>
                <td>${joinedDate}</td>
                <td>
                    <div class="action-buttons">
                        ${status === 'active' ? `
                            <button type="button" class="btn-view js-user-status-btn" style="background:#FEF3C7;color:#92400E;border-color:#FCD34D;" data-user-id="${escapeHtml(user.id)}" data-next-status="suspended" data-user-name="${escapeHtml(name)}" data-user-email="${escapeHtml(email)}">Suspend</button>
                            <button type="button" class="btn-view js-user-status-btn" style="background:#E5E7EB;color:#374151;border-color:#D1D5DB;" data-user-id="${escapeHtml(user.id)}" data-next-status="deactivated" data-user-name="${escapeHtml(name)}" data-user-email="${escapeHtml(email)}">Deactivate</button>
                        ` : `
                            <button type="button" class="btn-view js-user-status-btn" style="background:#D1FAE5;color:#065F46;border-color:#A7F3D0;" data-user-id="${escapeHtml(user.id)}" data-next-status="active" data-user-name="${escapeHtml(name)}" data-user-email="${escapeHtml(email)}">Activate</button>
                        `}
                        <button type="button" class="btn-view js-user-delete-btn" style="background:#FEE2E2;color:#991B1B;border-color:#FCA5A5;" data-user-id="${escapeHtml(user.id)}" data-user-name="${escapeHtml(name)}" data-user-email="${escapeHtml(email)}">Delete</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('.js-user-status-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            promptUserStatus(
                btn.getAttribute('data-user-id') || '',
                btn.getAttribute('data-next-status') || '',
                btn.getAttribute('data-user-name') || 'User',
                btn.getAttribute('data-user-email') || ''
            );
        });
    });

    tbody.querySelectorAll('.js-user-delete-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            promptDeleteUser(
                btn.getAttribute('data-user-id') || '',
                btn.getAttribute('data-user-name') || 'User',
                btn.getAttribute('data-user-email') || ''
            );
        });
    });

    if (countEl) {
        countEl.textContent = `Showing ${users.length} user${users.length === 1 ? '' : 's'}`;
        countEl.style.display = 'block';
    }
}

function promptUserStatus(userId, nextStatus, name, email) {
    const label = nextStatus === 'active' ? 'Reactivate' : nextStatus === 'deactivated' ? 'Deactivate' : 'Suspend';
    const desc = nextStatus === 'active'
        ? `Allow ${name} (${email}) to sign in and use their account again?`
        : `${label} ${name} (${email})? They will be blocked from signing in until reactivated.`;

    openConfirmModal(`${label} user account`, desc, label, nextStatus !== 'active', async () => {
        await updateUserStatus(userId, nextStatus);
    });
}

function promptDeleteUser(userId, name, email) {
    openConfirmModal(
        'Delete user account permanently',
        `Are you sure you want to permanently delete ${name} (${email})? This removes their login, profile, and artist records and cannot be undone.`,
        'Delete permanently',
        true,
        async () => {
            await deleteUserAccount(userId);
        }
    );
}

async function updateUserStatus(userId, status) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    try {
        const res = await fetch(`${API_URL}/admin/users/${encodeURIComponent(userId)}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ status })
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to update user status.', true);
            return;
        }
        showBanner(data.message || 'User status updated.', false);
        await loadUsers();
    } catch (error) {
        console.error('Update status error:', error);
        showBanner('Error updating user status.', true);
    }
}

async function deleteUserAccount(userId) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    try {
        const res = await fetch(`${API_URL}/admin/users/${encodeURIComponent(userId)}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to delete user account.', true);
            return;
        }
        showBanner(data.message || 'User deleted permanently.', false);
        await loadUsers();
    } catch (error) {
        console.error('Delete user error:', error);
        showBanner('Error deleting user account.', true);
    }
}

function openConfirmModal(title, message, proceedText, isDanger, onConfirm) {
    const modal = document.getElementById('user-confirm-modal');
    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const proceedBtn = document.getElementById('confirm-modal-proceed');
    if (!modal || !titleEl || !msgEl || !proceedBtn) return;

    titleEl.textContent = title;
    msgEl.textContent = message;
    proceedBtn.textContent = proceedText;
    proceedBtn.style.backgroundColor = isDanger ? '#DC2626' : '#D94F30';
    pendingAction = onConfirm;
    modal.style.display = 'flex';
}

function closeConfirmModal() {
    const modal = document.getElementById('user-confirm-modal');
    if (modal) modal.style.display = 'none';
    pendingAction = null;
}

function showBanner(message, isError) {
    const banner = document.getElementById('user-action-banner');
    if (!banner) return;
    banner.textContent = message;
    banner.style.display = 'block';
    banner.style.background = isError ? '#FEE2E2' : '#D1FAE5';
    banner.style.color = isError ? '#991B1B' : '#065F46';
    banner.style.border = isError ? '1px solid #FCA5A5' : '1px solid #A7F3D0';
}

function formatDate(dateString) {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
