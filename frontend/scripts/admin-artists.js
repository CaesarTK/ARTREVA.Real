// Admin Artists Page JavaScript
const API_URL = '/api';

let allApplications = [];
let activeApplicationId = null;
let pendingReplaceTarget = null;
let portfolioLightboxItems = [];
let portfolioLightboxIndex = 0;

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

document.addEventListener('DOMContentLoaded', () => {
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

    // Filters & URL query param prefill
    const searchInput = document.getElementById('artistSearch');
    const statusFilter = document.getElementById('statusFilter');
    const specialtyFilter = document.getElementById('specialtyFilter');
    const sortFilter = document.getElementById('sortFilter');

    const urlParams = new URLSearchParams(window.location.search);
    const urlStatus = urlParams.get('status');
    const urlSearch = urlParams.get('search');
    if (statusFilter && urlStatus) statusFilter.value = urlStatus;
    if (searchInput && urlSearch) searchInput.value = urlSearch;

    loadApplications();

    [searchInput, statusFilter, specialtyFilter, sortFilter].forEach(el => {
        if (!el) return;
        const evt = el.tagName === 'INPUT' ? 'input' : 'change';
        el.addEventListener(evt, applyFilters);
    });

    // Invite artist button
    const inviteBtn = document.querySelector('.invite-artist-btn');
    if (inviteBtn) {
        inviteBtn.addEventListener('click', () => {
            window.location.href = 'artist-application.html';
        });
    }

    // Modal controls
    const modal = document.getElementById('applicationModal');
    const closeTopBtn = document.getElementById('close-application-modal');
    const closeFooterBtn = document.getElementById('modal-close-footer-btn');
    const approveBtn = document.getElementById('modal-approve-btn');
    const rejectOpenBtn = document.getElementById('modal-reject-open-btn');
    const cancelRejectBtn = document.getElementById('cancel-reject-btn');
    const confirmRejectBtn = document.getElementById('confirm-reject-btn');

    if (closeTopBtn) closeTopBtn.addEventListener('click', closeApplicationModal);
    if (closeFooterBtn) closeFooterBtn.addEventListener('click', closeApplicationModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeApplicationModal();
        });
    }

    if (approveBtn) {
        approveBtn.addEventListener('click', async () => {
            if (activeApplicationId) {
                await approveArtist(activeApplicationId);
            }
        });
    }

    if (rejectOpenBtn) {
        rejectOpenBtn.addEventListener('click', () => {
            showRejectBox();
        });
    }

    if (cancelRejectBtn) {
        cancelRejectBtn.addEventListener('click', () => {
            const box = document.getElementById('modal-reject-section');
            if (box) box.style.display = 'none';
        });
    }

    if (confirmRejectBtn) {
        confirmRejectBtn.addEventListener('click', async () => {
            if (!activeApplicationId) return;
            const reasonEl = document.getElementById('modal-reject-reason');
            const reason = (reasonEl?.value || '').trim() || 'Application did not meet current portfolio criteria';
            await submitRejection(activeApplicationId, reason);
        });
    }

    initPortfolioControls();
});

async function loadApplications(retryCount = 0) {
    const adminToken = getAdminToken();
    const tbody = document.getElementById('artistsTableBody');

    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }

    try {
        const res = await fetch(`${API_URL}/admin/artists/applications?status=all&limit=100&_t=${Date.now()}`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            },
            cache: 'no-store'
        });

        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }

        const data = await res.json().catch(() => null);
        if (!res.ok || !data || !data.success) {
            if (res.status >= 500 && retryCount < 1) {
                await new Promise(r => setTimeout(r, 600));
                return loadApplications(retryCount + 1);
            }
            throw new Error(data?.message || `Unable to load artist applications (${res.status})`);
        }

        allApplications = Array.isArray(data.applications) ? data.applications : [];
        applyFilters();
    } catch (error) {
        if (retryCount < 1 && error instanceof TypeError) {
            await new Promise(r => setTimeout(r, 600));
            return loadApplications(retryCount + 1);
        }
        console.error('Error loading artist applications:', error);
        showBanner(error.message || 'Error loading artist applications.', true);
        if (tbody) {
            tbody.innerHTML = `
                <tr class="empty-state-row">
                    <td colspan="6"><div class="empty-state"><p>Error loading artist applications</p></div></td>
                </tr>
            `;
        }
    }
}

function applyFilters() {
    const query = (document.getElementById('artistSearch')?.value || '').trim().toLowerCase();
    const statusVal = (document.getElementById('statusFilter')?.value || '').toLowerCase();
    const specialtyVal = (document.getElementById('specialtyFilter')?.value || '').toLowerCase();
    const sortVal = document.getElementById('sortFilter')?.value || 'recent';

    let filtered = [...allApplications];

    if (query) {
        filtered = filtered.filter(app => {
            const name = (app.user_profiles?.full_name || app.account_name || '').toLowerCase();
            const email = (app.user_profiles?.email || '').toLowerCase();
            const state = (app.state || '').toLowerCase();
            const phone = (app.phone_number || '').toLowerCase();
            return name.includes(query) || email.includes(query) || state.includes(query) || phone.includes(query);
        });
    }

    if (statusVal) {
        filtered = filtered.filter(app => {
            const st = (app.application_status || '').toLowerCase();
            if (statusVal === 'verified' || statusVal === 'active') return st === 'approved';
            if (statusVal === 'suspended' || statusVal === 'deactivated') return st === 'rejected';
            return st === statusVal;
        });
    }

    if (specialtyVal) {
        filtered = filtered.filter(app => {
            const specs = Array.isArray(app.specialties) ? app.specialties.join(' ').toLowerCase() : '';
            const bio = (app.bio || '').toLowerCase();
            return specs.includes(specialtyVal.replace('-', ' ')) || bio.includes(specialtyVal.replace('-', ' '));
        });
    }

    if (sortVal === 'name') {
        filtered.sort((a, b) => (a.user_profiles?.full_name || a.account_name || '').localeCompare(b.user_profiles?.full_name || b.account_name || ''));
    } else if (sortVal === 'rating') {
        filtered.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else {
        filtered.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }

    renderApplications(filtered);
}

function renderApplications(applications) {
    const tbody = document.getElementById('artistsTableBody');
    const resultsCount = document.querySelector('.results-count');
    if (!tbody) return;

    if (applications.length === 0) {
        tbody.innerHTML = `
            <tr class="empty-state-row">
                <td colspan="6">
                    <div class="empty-state">
                        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                            <circle cx="9" cy="7" r="4"></circle>
                            <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                            <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                        </svg>
                        <p>No artists yet</p>
                        <p class="empty-state-hint">Artists who apply will appear here</p>
                    </div>
                </td>
            </tr>
        `;
        if (resultsCount) resultsCount.style.display = 'none';
        return;
    }

    tbody.innerHTML = applications.map(app => {
        const displayName = app.user_profiles?.full_name || app.account_name || 'Artist Applicant';
        const subline = app.user_profiles?.email || `${app.phone_number || ''} · ${app.state || ''}`.trim();
        const initial = displayName.charAt(0).toUpperCase();
        const specialty = Array.isArray(app.specialties) && app.specialties.length > 0
            ? app.specialties.join(', ')
            : 'Custom art';
        const status = (app.application_status || 'pending').toLowerCase();
        const badgeClass = status === 'approved' ? 'active' : status === 'rejected' ? 'suspended' : 'pending';
        const statusLabel = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Pending review';
        const joinedDate = app.created_at ? new Date(app.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A';
        const avatarUrl = sanitizeSafeUrl(app.avatar_url || app.user_profiles?.avatar_url || '', true);
        const avatarHtml = avatarUrl
            ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(displayName)}" class="artist-avatar">`
            : `<div class="artist-avatar-placeholder">${escapeHtml(initial)}</div>`;

        return `
            <tr>
                <td>
                    <div class="artist-info">
                        ${avatarHtml}
                        <div class="artist-details">
                            <span class="artist-name">${escapeHtml(displayName)}</span>
                            <span class="artist-email">${escapeHtml(subline)}</span>
                        </div>
                    </div>
                </td>
                <td>${escapeHtml(specialty)}</td>
                <td><span class="status-badge ${badgeClass}">${statusLabel}</span></td>
                <td>${joinedDate}</td>
                <td>${app.years_of_experience ?? 0} yrs exp</td>
                <td>
                    <div class="action-buttons">
                        ${status === 'pending' ? `
                            <button type="button" class="btn-view js-approve-artist" style="background:#D1FAE5;color:#065F46;border-color:#A7F3D0;" data-app-id="${escapeHtml(app.id)}">Approve</button>
                            <button type="button" class="btn-view js-reject-artist" style="background:#FEE2E2;color:#991B1B;border-color:#FCA5A5;" data-app-id="${escapeHtml(app.id)}">Reject</button>
                        ` : ''}
                        <a href="admin-messages.html?to=${encodeURIComponent(app.user_id || app.id)}" class="btn-view" style="text-decoration:none;">Message</a>
                        <button type="button" class="btn-view js-view-artist" data-app-id="${escapeHtml(app.id)}">View</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    tbody.querySelectorAll('.js-approve-artist').forEach(btn => {
        btn.addEventListener('click', () => approveArtist(btn.getAttribute('data-app-id') || ''));
    });
    tbody.querySelectorAll('.js-reject-artist').forEach(btn => {
        btn.addEventListener('click', () => rejectArtist(btn.getAttribute('data-app-id') || ''));
    });
    tbody.querySelectorAll('.js-view-artist').forEach(btn => {
        btn.addEventListener('click', () => viewApplicationDetails(btn.getAttribute('data-app-id') || ''));
    });

    if (resultsCount) {
        resultsCount.textContent = `Showing ${applications.length} artist${applications.length === 1 ? '' : 's'}`;
        resultsCount.style.display = 'block';
    }
}

async function approveArtist(id) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    try {
        const res = await fetch(`${API_URL}/admin/artists/applications/${id}/approve`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to approve application.', true);
            return;
        }
        closeApplicationModal();
        showBanner(data.message || 'Artist application approved successfully.', false);
        await loadApplications();
        window.dispatchEvent(new CustomEvent('adminNotificationsUpdated'));
    } catch (err) {
        console.error('Approve error:', err);
        showBanner('Error approving application.', true);
    }
}

function rejectArtist(id) {
    viewApplicationDetails(id);
    showRejectBox();
}

function showRejectBox() {
    const rejectBox = document.getElementById('modal-reject-section');
    const reasonInput = document.getElementById('modal-reject-reason');
    if (rejectBox) {
        rejectBox.style.display = 'block';
        if (reasonInput) {
            reasonInput.value = '';
            reasonInput.focus();
        }
    }
}

async function submitRejection(id, reason) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    try {
        const res = await fetch(`${API_URL}/admin/artists/applications/${id}/reject`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ reason })
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to reject application.', true);
            return;
        }
        closeApplicationModal();
        showBanner(data.message || 'Artist application rejected.', false);
        await loadApplications();
        window.dispatchEvent(new CustomEvent('adminNotificationsUpdated'));
    } catch (err) {
        console.error('Reject error:', err);
        showBanner('Error rejecting application.', true);
    }
}

function renderField(label, value) {
    return `
        <div style="background:#FAFAF9; border:1px solid #E5E7EB; border-radius:10px; padding:0.75rem 0.9rem;">
            <div style="font-size:0.75rem; text-transform:uppercase; letter-spacing:0.04em; color:#6B6B7B; font-weight:600; margin-bottom:0.25rem;">${escapeHtml(label)}</div>
            <div style="font-size:0.95rem; color:#2B2D42; font-weight:500; word-break:break-word;">${escapeHtml(value || 'Not provided')}</div>
        </div>
    `;
}

function viewApplicationDetails(id) {
    const app = allApplications.find(a => a.id === id);
    if (!app) return;

    activeApplicationId = app.id;
    const modal = document.getElementById('applicationModal');
    const bodyEl = document.getElementById('modal-application-body');
    const nameEl = document.getElementById('modal-artist-name');
    const avatarEl = document.getElementById('modal-artist-avatar');
    const subtitleEl = document.getElementById('modal-artist-subtitle');
    const badgeEl = document.getElementById('modal-status-badge');
    const footerMetaEl = document.getElementById('modal-footer-meta');
    const approveBtn = document.getElementById('modal-approve-btn');
    const rejectOpenBtn = document.getElementById('modal-reject-open-btn');
    const rejectBox = document.getElementById('modal-reject-section');

    const name = app.user_profiles?.full_name || app.account_name || 'Artist Applicant';
    const email = app.user_profiles?.email || 'No email provided';
    const status = (app.application_status || 'pending').toLowerCase();
    const badgeClass = status === 'approved' ? 'active' : status === 'rejected' ? 'suspended' : 'pending';
    const statusLabel = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Pending review';
    const submittedStr = app.created_at ? new Date(app.created_at).toLocaleString() : 'Unknown';
    const specialties = Array.isArray(app.specialties) && app.specialties.length > 0 ? app.specialties.join(', ') : 'Not specified';
    const files = Array.isArray(app.portfolio_files) ? app.portfolio_files : [];

    if (nameEl) nameEl.textContent = name;
    if (avatarEl) {
        const avatarUrl = sanitizeSafeUrl(app.avatar_url || app.user_profiles?.avatar_url || '', true);
        if (avatarUrl) {
            avatarEl.innerHTML = `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;">`;
        } else {
            avatarEl.textContent = name.charAt(0).toUpperCase();
        }
    }
    if (subtitleEl) subtitleEl.textContent = `${email} · ${app.state || 'Nigeria'}`;
    if (badgeEl) {
        badgeEl.className = `status-badge ${badgeClass}`;
        badgeEl.textContent = statusLabel;
    }
    if (footerMetaEl) footerMetaEl.textContent = `Submitted: ${submittedStr}`;
    if (rejectBox) rejectBox.style.display = 'none';

    if (approveBtn) approveBtn.style.display = status === 'pending' ? 'inline-flex' : 'none';
    if (rejectOpenBtn) rejectOpenBtn.style.display = status === 'pending' ? 'inline-flex' : 'none';
    const msgArtistBtn = document.getElementById('modal-message-artist-btn');
    if (msgArtistBtn) {
        msgArtistBtn.href = `admin-messages.html?to=${encodeURIComponent(app.user_id || app.id)}`;
    }

    const portfolioHtml = files.length === 0
        ? '<p style="margin:0; font-size:0.9rem; color:#6B6B7B;">No portfolio files uploaded yet. Use "+ Add Artwork" to upload one.</p>'
        : `<div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(160px, 1fr)); gap:0.85rem;">
            ${files.map((f, idx) => {
                const safeUrl = sanitizeSafeUrl(f.file_path || '', true);
                const url = escapeHtml(safeUrl);
                const isVideo = f.file_type === 'video' || /\.(mp4|mov|avi|mkv)(\?|$)/i.test(f.file_path || '');
                const preview = !safeUrl
                    ? `<div style="height:120px; display:flex; align-items:center; justify-content:center; background:#F3F4F6; color:#6B7280; font-size:0.8rem;">Unavailable</div>`
                    : isVideo
                        ? `<div class="admin-pf-preview" data-pf-idx="${idx}" style="height:120px; background:#2B2D42; color:#fff; display:flex; align-items:center; justify-content:center; font-size:0.86rem; font-weight:600; cursor:zoom-in;">🎬 Video · Full view</div>`
                        : `<div class="admin-pf-preview" data-pf-idx="${idx}" style="height:120px; cursor:zoom-in; background:#F5E6D3;"><img src="${url}" alt="Portfolio work" style="width:100%; height:100%; object-fit:cover; display:block;" /></div>`;
                return `
                    <div style="border:1px solid #E5E7EB; border-radius:10px; overflow:hidden; background:#FAFAF9; display:flex; flex-direction:column;">
                        ${preview}
                        <div style="display:flex; gap:0.4rem; padding:0.5rem; background:#fff; border-top:1px solid #E5E7EB;">
                            <button type="button" class="btn-view admin-pf-replace-btn" data-artist-id="${escapeHtml(app.id)}" data-file-id="${escapeHtml(f.id)}" style="flex:1; padding:0.35rem 0.5rem; font-size:0.78rem;">Replace</button>
                            <button type="button" class="btn-view admin-pf-delete-btn" data-artist-id="${escapeHtml(app.id)}" data-file-id="${escapeHtml(f.id)}" style="padding:0.35rem 0.55rem; font-size:0.78rem; background:#FEE2E2; color:#991B1B; border-color:#FCA5A5;">Delete</button>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>`;

    if (bodyEl) {
        bodyEl.innerHTML = `
            ${status === 'rejected' && app.rejection_reason ? `
                <div style="background:#FEE2E2; border:1px solid #FCA5A5; color:#991B1B; padding:0.9rem 1.1rem; border-radius:12px; font-size:0.92rem;">
                    <strong>Rejection reason:</strong> ${escapeHtml(app.rejection_reason)}
                </div>
            ` : ''}

            <div style="background:#FFFFFF; border:1px solid #E5E7EB; border-radius:14px; padding:1.15rem 1.25rem;">
                <h4 style="margin:0 0 0.85rem; font-size:1rem; color:#2B2D42; border-bottom:1px solid #F3F4F6; padding-bottom:0.5rem;">Section 1: Personal Details</h4>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:0.75rem;">
                    ${renderField('Full Legal / Applicant Name', name)}
                    ${renderField('Email Address', email)}
                    ${renderField('Phone Number', app.phone_number)}
                    ${renderField('City / State', app.state)}
                    <div style="grid-column: 1 / -1;">
                        ${renderField('Full Residential / Studio Address', app.address)}
                    </div>
                </div>
            </div>

            <div style="background:#FFFFFF; border:1px solid #E5E7EB; border-radius:14px; padding:1.15rem 1.25rem;">
                <h4 style="margin:0 0 0.85rem; font-size:1rem; color:#2B2D42; border-bottom:1px solid #F3F4F6; padding-bottom:0.5rem;">Section 2: Artistic Background & Capacity</h4>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:0.75rem;">
                    ${renderField('Main Medium / Specialties', specialties)}
                    ${renderField('Years of Experience', `${app.years_of_experience ?? 0} years`)}
                    ${renderField('Order Capacity / Completed', String(app.completed_orders ?? 0))}
                    <div style="grid-column: 1 / -1;">
                        ${renderField('About Artist & Work', app.bio || 'No bio provided')}
                    </div>
                </div>
            </div>

            <div style="background:#FFFFFF; border:1px solid #E5E7EB; border-radius:14px; padding:1.15rem 1.25rem;">
                <h4 style="margin:0 0 0.85rem; font-size:1rem; color:#2B2D42; border-bottom:1px solid #F3F4F6; padding-bottom:0.5rem;">Section 3: Payout & Bank Details</h4>
                <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:0.75rem;">
                    ${renderField('Bank Name', app.bank_name)}
                    ${renderField('Account Number', app.account_number)}
                    ${renderField('Account Name', app.account_name)}
                </div>
            </div>

            <div style="background:#FFFFFF; border:1px solid #E5E7EB; border-radius:14px; padding:1.15rem 1.25rem;">
                <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; border-bottom:1px solid #F3F4F6; padding-bottom:0.5rem; margin-bottom:0.85rem;">
                    <h4 style="margin:0; font-size:1rem; color:#2B2D42;">Section 4: Portfolio &amp; Signature</h4>
                    <button type="button" id="modal-add-portfolio-btn" class="btn-primary" style="padding:0.42rem 0.85rem; font-size:0.82rem;">+ Add Artwork</button>
                </div>
                <div style="margin-bottom:0.85rem;">
                    ${renderField('Applicant Signature', app.signature)}
                </div>
                <div id="modal-portfolio-feedback" style="display:none; padding:0.6rem 0.85rem; border-radius:8px; font-size:0.86rem; margin-bottom:0.75rem;"></div>
                ${portfolioHtml}
            </div>
        `;

        bindModalPortfolioEvents(app, files, name);
    }

    if (modal) modal.style.display = 'flex';
}

function bindModalPortfolioEvents(app, files, artistName) {
    portfolioLightboxItems = files.map((f, idx) => ({
        url: f.file_path,
        type: (f.file_type === 'video' || /\.(mp4|mov|avi|mkv)(\?|$)/i.test(f.file_path || '')) ? 'video' : 'image',
        caption: `${artistName} — Work ${idx + 1}`
    }));

    document.querySelectorAll('.admin-pf-preview').forEach(el => {
        el.addEventListener('click', () => {
            const idx = parseInt(el.getAttribute('data-pf-idx'), 10) || 0;
            openPortfolioLightbox(idx);
        });
    });

    const addBtn = document.getElementById('modal-add-portfolio-btn');
    const addInput = document.getElementById('admin-portfolio-add-input');
    if (addBtn && addInput) {
        addBtn.addEventListener('click', () => {
            addInput.value = '';
            addInput.click();
        });
    }

    document.querySelectorAll('.admin-pf-replace-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            pendingReplaceTarget = {
                artistId: btn.getAttribute('data-artist-id'),
                fileId: btn.getAttribute('data-file-id')
            };
            const replaceInput = document.getElementById('admin-portfolio-replace-input');
            if (replaceInput) {
                replaceInput.value = '';
                replaceInput.click();
            }
        });
    });

    document.querySelectorAll('.admin-pf-delete-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const artistId = btn.getAttribute('data-artist-id');
            const fileId = btn.getAttribute('data-file-id');
            if (!artistId || !fileId) return;
            await adminDeletePortfolioFile(artistId, fileId, btn);
        });
    });
}

function initPortfolioControls() {
    const addInput = document.getElementById('admin-portfolio-add-input');
    const replaceInput = document.getElementById('admin-portfolio-replace-input');

    if (addInput) {
        addInput.addEventListener('change', async () => {
            const file = addInput.files?.[0];
            if (!file || !activeApplicationId) return;
            const adminToken = getAdminToken();
            if (!adminToken) {
                redirectToAdminSignin();
                return;
            }
            const artistId = activeApplicationId;

            try {
                const fd = new FormData();
                fd.append('image', file);
                const res = await fetch(`${API_URL}/admin/artists/${encodeURIComponent(artistId)}/portfolio`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${adminToken}` },
                    body: fd
                });
                if (res.status === 401 || res.status === 403) {
                    redirectToAdminSignin();
                    return;
                }
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Unable to add artwork');
                }
                await loadApplications();
                viewApplicationDetails(artistId);
                showModalPortfolioBanner('Portfolio artwork added.', false);
            } catch (err) {
                showModalPortfolioBanner(err.message || 'Error adding artwork.', true);
            } finally {
                addInput.value = '';
            }
        });
    }

    if (replaceInput) {
        replaceInput.addEventListener('change', async () => {
            const file = replaceInput.files?.[0];
            if (!file || !pendingReplaceTarget) return;
            const { artistId, fileId } = pendingReplaceTarget;
            pendingReplaceTarget = null;
            const adminToken = getAdminToken();
            if (!adminToken) {
                redirectToAdminSignin();
                return;
            }

            try {
                const fd = new FormData();
                fd.append('image', file);
                const res = await fetch(`${API_URL}/admin/artists/${encodeURIComponent(artistId)}/portfolio/${encodeURIComponent(fileId)}`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Bearer ${adminToken}` },
                    body: fd
                });
                if (res.status === 401 || res.status === 403) {
                    redirectToAdminSignin();
                    return;
                }
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Unable to replace image');
                }
                await loadApplications();
                viewApplicationDetails(artistId);
                showModalPortfolioBanner(data.message || 'Portfolio image replaced immediately.', false);
            } catch (err) {
                showModalPortfolioBanner(err.message || 'Error replacing image.', true);
            } finally {
                replaceInput.value = '';
            }
        });
    }

    // Lightbox controls
    const lb = document.getElementById('admin-portfolio-lightbox');
    const closeBtn = document.getElementById('admin-pf-lb-close');
    const prevBtn = document.getElementById('admin-pf-lb-prev');
    const nextBtn = document.getElementById('admin-pf-lb-next');

    if (closeBtn) closeBtn.addEventListener('click', closePortfolioLightbox);
    if (prevBtn) prevBtn.addEventListener('click', () => openPortfolioLightbox(portfolioLightboxIndex - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => openPortfolioLightbox(portfolioLightboxIndex + 1));
    if (lb) {
        lb.addEventListener('click', (e) => {
            if (e.target === lb) closePortfolioLightbox();
        });
    }
    document.addEventListener('keydown', (e) => {
        if (!lb || lb.style.display !== 'flex') return;
        if (e.key === 'Escape') closePortfolioLightbox();
        if (e.key === 'ArrowLeft') openPortfolioLightbox(portfolioLightboxIndex - 1);
        if (e.key === 'ArrowRight') openPortfolioLightbox(portfolioLightboxIndex + 1);
    });
}

async function adminDeletePortfolioFile(artistId, fileId, btn) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    const originalText = btn ? btn.textContent : 'Delete';
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Deleting...';
    }
    try {
        const res = await fetch(`${API_URL}/admin/artists/${encodeURIComponent(artistId)}/portfolio/${encodeURIComponent(fileId)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to remove portfolio image');
        }
        await loadApplications();
        viewApplicationDetails(artistId);
        showModalPortfolioBanner('Portfolio image deleted.', false);
    } catch (err) {
        showModalPortfolioBanner(err.message || 'Error deleting image.', true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = originalText;
        }
    }
}

function openPortfolioLightbox(index) {
    if (!portfolioLightboxItems.length) return;
    portfolioLightboxIndex = (index + portfolioLightboxItems.length) % portfolioLightboxItems.length;
    const item = portfolioLightboxItems[portfolioLightboxIndex];
    const lb = document.getElementById('admin-portfolio-lightbox');
    const stage = document.getElementById('admin-pf-lb-stage');
    const caption = document.getElementById('admin-pf-lb-caption');
    if (!lb || !stage) return;

    const safeMediaUrl = sanitizeSafeUrl(item.url, true);
    if (!safeMediaUrl) {
        stage.textContent = 'Media unavailable';
    } else if (item.type === 'video') {
        stage.innerHTML = `<video src="${escapeHtml(safeMediaUrl)}" controls autoplay style="max-width:90vw;max-height:78vh;border-radius:12px;"></video>`;
    } else {
        stage.innerHTML = `<img src="${escapeHtml(safeMediaUrl)}" alt="${escapeHtml(item.caption || 'Portfolio work')}" style="max-width:90vw;max-height:78vh;object-fit:contain;border-radius:12px;">`;
    }
    if (caption) caption.textContent = `${item.caption || ''} (${portfolioLightboxIndex + 1}/${portfolioLightboxItems.length})`;
    lb.style.display = 'flex';
}

function closePortfolioLightbox() {
    const lb = document.getElementById('admin-portfolio-lightbox');
    const stage = document.getElementById('admin-pf-lb-stage');
    if (stage) stage.innerHTML = '';
    if (lb) lb.style.display = 'none';
}

function showModalPortfolioBanner(msg, isError) {
    const el = document.getElementById('modal-portfolio-feedback');
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
    el.style.background = isError ? '#FEE2E2' : '#D1FAE5';
    el.style.color = isError ? '#991B1B' : '#065F46';
    el.style.border = isError ? '1px solid #FCA5A5' : '1px solid #A7F3D0';
}

function closeApplicationModal() {
    const modal = document.getElementById('applicationModal');
    const rejectBox = document.getElementById('modal-reject-section');
    if (rejectBox) rejectBox.style.display = 'none';
    if (modal) modal.style.display = 'none';
    activeApplicationId = null;
}

function showBanner(message, isError) {
    const banner = document.getElementById('artist-action-banner');
    if (!banner) return;
    banner.textContent = message;
    banner.style.display = 'block';
    banner.style.background = isError ? '#FEE2E2' : '#D1FAE5';
    banner.style.color = isError ? '#991B1B' : '#065F46';
    banner.style.border = isError ? '1px solid #FCA5A5' : '1px solid #A7F3D0';
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function sanitizeSafeUrl(raw, allowDataMedia = false) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (allowDataMedia && /^data:(image\/(jpeg|jpg|png|gif|webp)|video\/(mp4|quicktime));base64,[a-z0-9+/=]+$/i.test(val)) {
        return val;
    }
    if (val.startsWith('/') && !val.startsWith('//')) {
        return val;
    }
    try {
        const parsed = new URL(val, window.location.origin);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.href;
        }
    } catch (_err) {}
    return '';
}
