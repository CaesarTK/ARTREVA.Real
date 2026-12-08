// Admin Artists Page JavaScript
const API_URL = '/api';

let allApplications = [];
const expandedArtistIds = new Set();
const openRejectBoxIds = new Set();
let pendingArtistAction = null;

const DECLARATION_TEXTS = [
    'At least 18 years old and submitted details are true and complete.',
    'Every submitted work is own work, created by hand.',
    'No generative AI, traced/copied work, or unpermitted material.',
    'Keeps copyright in work; customer owns physical piece once paid.',
    'Read and agreed to Artreva Terms and Conditions for Artists.',
    'Understands new artists start on a 14-day trial with max 2 open orders.',
    'Understands commission is 10% on custom portraits and 12% on home decor/finished works.',
    'Consents to Artreva using details for identity verification, review, and payouts.'
];

const ART_TYPE_LABELS = {
    customPortraits: 'Custom portraits',
    homeDecor: 'Home decor and finished works',
    other: 'Other'
};

document.addEventListener('DOMContentLoaded', () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = localStorage.getItem('adminToken');
    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        window.location.href = 'admin-signin.html';
        return;
    }

    loadApplications();

    // Filters
    const searchInput = document.getElementById('artistSearch');
    const topSearchInput = document.getElementById('topArtistSearch');
    const statusFilter = document.getElementById('statusFilter');
    const specialtyFilter = document.getElementById('specialtyFilter');
    const sortFilter = document.getElementById('sortFilter');

    if (topSearchInput && searchInput) {
        topSearchInput.addEventListener('input', () => {
            searchInput.value = topSearchInput.value;
            applyFilters();
        });
        searchInput.addEventListener('input', () => {
            topSearchInput.value = searchInput.value;
        });
    }

    [searchInput, statusFilter, specialtyFilter, sortFilter].forEach(el => {
        if (!el) return;
        const evt = el.tagName === 'INPUT' ? 'input' : 'change';
        el.addEventListener(evt, applyFilters);
    });

    // Confirmation modal controls
    const cancelModalBtn = document.getElementById('artist-confirm-cancel');
    const proceedModalBtn = document.getElementById('artist-confirm-proceed');
    if (cancelModalBtn) cancelModalBtn.addEventListener('click', closeArtistConfirmModal);
    if (proceedModalBtn) {
        proceedModalBtn.addEventListener('click', async () => {
            const action = pendingArtistAction;
            closeArtistConfirmModal();
            if (typeof action === 'function') {
                await action();
            }
        });
    }

    // Invite artist button
    const inviteBtn = document.querySelector('.invite-artist-btn');
    if (inviteBtn) {
        inviteBtn.addEventListener('click', () => {
            window.location.href = 'artist-application.html';
        });
    }

    // Admin profile sign out
    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        adminProfile.addEventListener('click', () => {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
        });
    }
});

function showFeedbackBanner(message, type = 'success') {
    const banner = document.getElementById('adminFeedbackBanner');
    const textEl = document.getElementById('adminFeedbackText');
    if (!banner || !textEl) return;
    banner.className = `admin-feedback-banner visible ${type}`;
    textEl.textContent = message;
}

function hideFeedbackBanner() {
    const banner = document.getElementById('adminFeedbackBanner');
    if (banner) {
        banner.className = 'admin-feedback-banner';
    }
}

async function loadApplications() {
    const adminToken = localStorage.getItem('adminToken');
    const tbody = document.getElementById('artistsTableBody');

    try {
        const res = await fetch(`${API_URL}/admin/artists/applications?status=all&limit=100`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        if (res.status === 401 || res.status === 403) {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('adminLoggedIn');
            window.location.href = 'admin-signin.html';
            return;
        }

        const data = await res.json();
        allApplications = data.success && Array.isArray(data.applications) ? data.applications : [];
        applyFilters();
    } catch (error) {
        console.error('Error loading artist applications:', error);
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
            const form = app.application_form || {};
            const name = (app.artist_name || form.artistName || form.fullLegalName || app.user_profiles?.full_name || app.account_name || '').toLowerCase();
            const email = (form.emailAddress || app.user_profiles?.email || '').toLowerCase();
            const state = (form.cityState || app.state || '').toLowerCase();
            const phone = (form.phoneNumber || app.phone_number || '').toLowerCase();
            return name.includes(query) || email.includes(query) || state.includes(query) || phone.includes(query);
        });
    }

    if (statusVal) {
        filtered = filtered.filter(app => {
            const st = (app.application_status || '').toLowerCase();
            const acct = (app.account_status || app.user_status || 'active').toLowerCase();
            if (statusVal === 'suspended') return acct === 'suspended';
            if (statusVal === 'deactivated') return acct === 'deactivated';
            if (statusVal === 'verified' || statusVal === 'active') return st === 'approved' && acct === 'active';
            if (statusVal === 'pending') return st === 'pending' && acct === 'active';
            if (statusVal === 'rejected') return st === 'rejected';
            return st === statusVal;
        });
    }

    if (specialtyVal) {
        filtered = filtered.filter(app => {
            const specs = Array.isArray(app.specialties) ? app.specialties.join(' ').toLowerCase() : '';
            const bio = (app.bio || '').toLowerCase();
            const artTypes = Array.isArray(app.application_form?.artTypes) ? app.application_form.artTypes.join(' ').toLowerCase() : '';
            const target = specialtyVal.replace('-', ' ');
            return specs.includes(target) || bio.includes(target) || artTypes.includes(target);
        });
    }

    if (sortVal === 'name') {
        filtered.sort((a, b) => (a.artist_name || a.user_profiles?.full_name || a.account_name || '').localeCompare(b.artist_name || b.user_profiles?.full_name || b.account_name || ''));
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
        const form = app.application_form || {};
        const displayName = app.artist_name || form.artistName || app.user_profiles?.full_name || app.account_name || 'Artist Applicant';
        const subline = form.emailAddress || app.user_profiles?.email || `${app.phone_number || ''} · ${app.state || ''}`.trim();
        const initial = displayName.charAt(0).toUpperCase();
        const specialty = Array.isArray(app.specialties) && app.specialties.length > 0
            ? app.specialties.join(', ')
            : (form.mainMedium || 'Custom art');
        const status = (app.application_status || 'pending').toLowerCase();
        const accountStatus = (app.account_status || app.user_status || 'active').toLowerCase();

        let badgeClass = status === 'approved' ? 'active' : status === 'rejected' ? 'suspended' : 'pending';
        let statusLabel = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Pending review';
        if (accountStatus === 'suspended') {
            badgeClass = 'suspended';
            statusLabel = 'Suspended';
        } else if (accountStatus === 'deactivated') {
            badgeClass = 'deactivated';
            statusLabel = 'Deactivated';
        }

        const joinedDate = app.created_at ? new Date(app.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'N/A';
        const isExpanded = expandedArtistIds.has(app.id);

        return `
            <tr class="artist-summary-row ${isExpanded ? 'is-expanded' : ''}" data-artist-row="${escapeHtml(app.id)}">
                <td>
                    <div class="artist-info">
                        <div class="artist-avatar-placeholder">${escapeHtml(initial)}</div>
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
                        ${status === 'pending' && accountStatus === 'active' ? `
                            <button type="button" class="btn-view btn-approve-inline" onclick="approveArtist('${escapeHtml(app.id)}')">Approve</button>
                            <button type="button" class="btn-view btn-reject-inline" onclick="openRejectPrompt('${escapeHtml(app.id)}')">Reject</button>
                        ` : ''}
                        ${accountStatus === 'active' ? `
                            <button type="button" class="btn-view btn-suspend-inline" onclick="promptArtistStatus('${escapeHtml(app.id)}', 'suspended')">Suspend</button>
                            <button type="button" class="btn-view btn-deactivate-inline" onclick="promptArtistStatus('${escapeHtml(app.id)}', 'deactivated')">Deactivate</button>
                        ` : `
                            <button type="button" class="btn-view btn-activate-inline" onclick="promptArtistStatus('${escapeHtml(app.id)}', 'active')">Activate</button>
                        `}
                        <button type="button" class="btn-view btn-delete-inline" onclick="promptDeleteArtist('${escapeHtml(app.id)}')">Delete</button>
                        <button type="button" class="btn-view ${isExpanded ? 'is-open' : ''}" aria-expanded="${isExpanded}" onclick="viewApplicationDetails('${escapeHtml(app.id)}')">
                            ${isExpanded ? 'Hide &#9652;' : 'View &#9662;'}
                        </button>
                    </div>
                </td>
            </tr>
            ${isExpanded ? renderApplicationDropdownRow(app) : ''}
        `;
    }).join('');

    if (resultsCount) {
        resultsCount.textContent = `Showing ${applications.length} artist${applications.length === 1 ? '' : 's'}`;
        resultsCount.style.display = 'block';
    }
}

function renderApplicationDropdownRow(app) {
    const form = app.application_form || {};
    const status = (app.application_status || 'pending').toLowerCase();
    const accountStatus = (app.account_status || app.user_status || 'active').toLowerCase();
    let badgeClass = status === 'approved' ? 'active' : status === 'rejected' ? 'suspended' : 'pending';
    let statusLabel = status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Pending review';
    if (accountStatus === 'suspended') {
        badgeClass = 'suspended';
        statusLabel = 'Suspended';
    } else if (accountStatus === 'deactivated') {
        badgeClass = 'deactivated';
        statusLabel = 'Deactivated';
    }
    const isRejectOpen = openRejectBoxIds.has(app.id);

    const fullLegalName = form.fullLegalName || app.user_profiles?.full_name || 'N/A';
    const artistName = form.artistName || app.artist_name || app.account_name || 'N/A';
    const dob = form.dateOfBirth || 'Not provided';
    const phone = form.phoneNumber || app.phone_number || 'N/A';
    const email = form.emailAddress || app.user_profiles?.email || 'N/A';
    const state = form.cityState || app.state || 'N/A';
    const address = form.fullAddress || app.address || 'N/A';

    const bankName = form.bankName || app.bank_name || 'N/A';
    const accountNumber = form.accountNumber || app.account_number || 'N/A';
    const accountName = form.accountName || app.account_name || 'N/A';

    const rawArtTypes = Array.isArray(form.artTypes) ? form.artTypes : [];
    const artTypeTags = rawArtTypes.map(type => {
        if (type === 'other' && form.artTypeOther) {
            return `Other: ${form.artTypeOther}`;
        }
        return ART_TYPE_LABELS[type] || type;
    });

    const mainMedium = form.mainMedium || (Array.isArray(app.specialties) ? app.specialties.join(', ') : '') || 'N/A';
    const yearsExp = form.yearsExperience ?? app.years_of_experience ?? 0;
    const aboutWork = form.aboutWork || app.bio || 'Not provided';
    const sizingPricing = form.sizingPricing || `Starting at ₦${Number(app.starting_price || 25000).toLocaleString()} · Turnaround: ${app.turnaround || '1-2 weeks'}`;
    const orderCapacity = form.orderCapacity ?? app.completed_orders ?? 0;

    const portfolioFiles = Array.isArray(app.portfolio_files) ? app.portfolio_files : [];
    const artworks = Array.isArray(app.artworks) ? app.artworks : [];
    const submittedAt = app.created_at ? new Date(app.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : 'N/A';
    const approvedAt = app.approved_at ? new Date(app.approved_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : null;

    const declarationsObj = form.declarations || {};
    const hasDeclarationSnapshot = Object.keys(declarationsObj).length > 0;
    const declarationsAgreedCount = hasDeclarationSnapshot
        ? DECLARATION_TEXTS.filter((_, idx) => Boolean(declarationsObj[`declaration${idx + 1}`])).length
        : (app.signature ? 8 : 0);

    return `
        <tr class="artist-dropdown-row" data-dropdown-for="${escapeHtml(app.id)}">
            <td colspan="6">
                <div class="artist-dropdown-panel">
                    <div class="app-detail-header">
                        <div class="app-detail-title-group">
                            <h3>Artist Application Form &mdash; ${escapeHtml(artistName)}</h3>
                            <div class="app-detail-meta">
                                <span><span class="status-badge ${badgeClass}">${statusLabel}</span></span>
                                <span>Application: <strong>${escapeHtml(status.charAt(0).toUpperCase() + status.slice(1))}</strong></span>
                                <span>Submitted: <strong>${escapeHtml(submittedAt)}</strong></span>
                                ${approvedAt ? `<span>Approved: <strong>${escapeHtml(approvedAt)}</strong></span>` : ''}
                                ${status === 'approved' ? `<span>Artist Page: <strong>${app.artist_activated ? 'Activated' : 'Awaiting artist confirmation'}</strong></span>` : ''}
                            </div>
                        </div>
                        <div class="app-detail-actions">
                            ${status === 'pending' && accountStatus === 'active' ? `
                                <button type="button" class="btn-view btn-approve-inline" onclick="approveArtist('${escapeHtml(app.id)}')">Approve Application</button>
                                <button type="button" class="btn-view btn-reject-inline" onclick="toggleInlineReject('${escapeHtml(app.id)}')">Reject Application</button>
                            ` : ''}
                            ${accountStatus === 'active' ? `
                                <button type="button" class="btn-view btn-suspend-inline" onclick="promptArtistStatus('${escapeHtml(app.id)}', 'suspended')">Suspend</button>
                                <button type="button" class="btn-view btn-deactivate-inline" onclick="promptArtistStatus('${escapeHtml(app.id)}', 'deactivated')">Deactivate</button>
                            ` : `
                                <button type="button" class="btn-view btn-activate-inline" onclick="promptArtistStatus('${escapeHtml(app.id)}', 'active')">Reactivate Account</button>
                            `}
                            <button type="button" class="btn-view btn-delete-inline" onclick="promptDeleteArtist('${escapeHtml(app.id)}')">Delete Account</button>
                            <button type="button" class="btn-view" onclick="viewApplicationDetails('${escapeHtml(app.id)}')">Close Details</button>
                        </div>
                    </div>

                    ${status === 'pending' ? `
                        <div id="reject-box-${escapeHtml(app.id)}" class="app-reject-box ${isRejectOpen ? 'open' : ''}">
                            <label for="reject-reason-${escapeHtml(app.id)}" style="font-weight:600;color:#991B1B;font-size:0.88rem;">Rejection reason:</label>
                            <input type="text" id="reject-reason-${escapeHtml(app.id)}" placeholder="Enter reason for declining this application..." value="Portfolio review required">
                            <button type="button" class="btn-view btn-reject-inline" onclick="confirmRejectArtist('${escapeHtml(app.id)}')">Confirm Reject</button>
                            <button type="button" class="btn-view" onclick="cancelInlineReject('${escapeHtml(app.id)}')">Cancel</button>
                        </div>
                    ` : ''}

                    ${status === 'rejected' && app.rejection_reason ? `
                        <div class="app-reject-box open" style="margin-bottom:1.25rem;">
                            <strong style="color:#991B1B;">Rejection Reason:</strong>
                            <span>${escapeHtml(app.rejection_reason)}</span>
                        </div>
                    ` : ''}

                    <div class="app-detail-sections">
                        <!-- Section 1: Personal Details -->
                        <div class="app-detail-card">
                            <div class="app-detail-card-title">
                                <span>Section 1: Personal Details</span>
                            </div>
                            <table class="app-detail-table">
                                <tbody>
                                    <tr><th>Full Legal Name</th><td>${escapeHtml(fullLegalName)}</td></tr>
                                    <tr><th>Artist / Brand Name</th><td>${escapeHtml(artistName)}</td></tr>
                                    <tr><th>Date of Birth</th><td>${escapeHtml(dob)}</td></tr>
                                    <tr><th>Phone Number</th><td>${escapeHtml(phone)}</td></tr>
                                    <tr><th>Email Address</th><td>${escapeHtml(email)}</td></tr>
                                    <tr><th>City &amp; State</th><td>${escapeHtml(state)}</td></tr>
                                    <tr><th>Full Address</th><td>${escapeHtml(address)}</td></tr>
                                </tbody>
                            </table>
                        </div>

                        <!-- Signature & Verification -->
                        <div class="app-detail-card">
                            <div class="app-detail-card-title">
                                <span>Verification &amp; Signature</span>
                            </div>
                            <table class="app-detail-table">
                                <tbody>
                                    ${(bankName && bankName !== 'N/A' && bankName !== 'Not required' && bankName !== 'Not provided') ? `
                                        <tr><th>Bank Name</th><td>${escapeHtml(bankName)}</td></tr>
                                        <tr><th>Account Number</th><td>${escapeHtml(accountNumber)}</td></tr>
                                        <tr><th>Account Name</th><td>${escapeHtml(accountName)}</td></tr>
                                    ` : ''}
                                    <tr><th>Applicant Name</th><td>${escapeHtml(form.applicantName || fullLegalName)}</td></tr>
                                    <tr><th>Signed Signature</th><td><strong>${escapeHtml(form.signature || app.signature || 'N/A')}</strong></td></tr>
                                    <tr><th>Signature Date</th><td>${escapeHtml(form.signatureDate || (app.created_at ? app.created_at.slice(0, 10) : 'N/A'))}</td></tr>
                                    <tr><th>Application ID</th><td style="font-family:monospace;font-size:0.82rem;">${escapeHtml(app.id)}</td></tr>
                                </tbody>
                            </table>
                        </div>

                        <!-- Section 3: About Your Art -->
                        <div class="app-detail-card full-width">
                            <div class="app-detail-card-title">
                                <span>Section 3: About Your Art</span>
                            </div>
                            <table class="app-detail-table">
                                <tbody>
                                    <tr>
                                        <th>4.1 What They Make</th>
                                        <td>
                                            ${artTypeTags.length > 0
                                                ? `<div class="app-detail-tags">${artTypeTags.map(t => `<span class="app-detail-tag">${escapeHtml(t)}</span>`).join('')}</div>`
                                                : escapeHtml(mainMedium)}
                                        </td>
                                    </tr>
                                    <tr><th>4.2 Main Medium / Style</th><td>${escapeHtml(mainMedium)}</td></tr>
                                    <tr><th>4.3 Years of Experience</th><td>${escapeHtml(String(yearsExp))} year(s)</td></tr>
                                    <tr><th>4.4 About Artist &amp; Work</th><td>${escapeHtml(aboutWork)}</td></tr>
                                    <tr><th>4.5 Typical Sizes, Price &amp; Turnaround</th><td>${escapeHtml(sizingPricing)}</td></tr>
                                    <tr><th>4.6 Concurrent Order Capacity</th><td>${escapeHtml(String(orderCapacity))} open order(s) at a time</td></tr>
                                </tbody>
                            </table>
                        </div>

                        <!-- Section 4: Portfolio, Proof & Online Links -->
                        <div class="app-detail-card full-width">
                            <div class="app-detail-card-title">
                                <span>Section 4: Portfolio Files &amp; Online Links</span>
                                <span>${portfolioFiles.length} file(s) attached</span>
                            </div>
                            <div class="app-detail-portfolio-body">
                                ${portfolioFiles.length > 0 ? `
                                    <div class="app-detail-portfolio-grid">
                                        ${portfolioFiles.map(file => {
                                            const safeUrl = sanitizeUrl(file.file_path);
                                            if (!safeUrl) return '';
                                            if (file.file_type === 'video') {
                                                return `
                                                    <div class="app-portfolio-item">
                                                        <video src="${escapeHtml(safeUrl)}" controls preload="metadata"></video>
                                                        <div class="app-portfolio-caption">Process Video</div>
                                                    </div>
                                                `;
                                            }
                                            return `
                                                <div class="app-portfolio-item">
                                                    <img src="${escapeHtml(safeUrl)}" alt="Portfolio submission" onclick="openMediaModal('${escapeHtml(safeUrl)}')">
                                                    <div class="app-portfolio-caption">Portfolio Image (Click to view)</div>
                                                </div>
                                            `;
                                        }).join('')}
                                    </div>
                                ` : '<p style="color:#6B6B7B;font-size:0.9rem;margin-bottom:1rem;">No portfolio files uploaded with this application.</p>'}

                                ${artworks.length > 0 ? `
                                    <div style="margin-bottom:1rem;">
                                        <strong style="font-size:0.88rem;color:#2B2D42;">Studio Works Posted (${artworks.length}):</strong>
                                        <div class="app-detail-tags" style="margin-top:0.4rem;">
                                            ${artworks.map(w => `<span class="app-detail-tag">${escapeHtml(w.title)} (${escapeHtml(w.category || 'Art')}) &mdash; ₦${Number(w.price || 0).toLocaleString()}</span>`).join('')}
                                        </div>
                                    </div>
                                ` : ''}

                                <table class="app-detail-table" style="border:1px solid #E5E7EB;border-radius:8px;overflow:hidden;">
                                    <tbody>
                                        <tr><th>Instagram</th><td>${renderExternalLink(form.instagramLink)}</td></tr>
                                        <tr><th>TikTok</th><td>${renderExternalLink(form.tiktokLink)}</td></tr>
                                        <tr><th>Website or Other</th><td>${renderExternalLink(form.websiteLink)}</td></tr>
                                        <tr>
                                            <th>Portfolio Confirmations</th>
                                            <td>
                                                <div class="app-detail-tags">
                                                    <span class="app-check-badge ${form.portfolioConfirm1 ? 'yes' : 'no'}">${form.portfolioConfirm1 ? '✓' : '—'} 6+ portfolio works</span>
                                                    <span class="app-check-badge ${form.portfolioConfirm2 ? 'yes' : 'no'}">${form.portfolioConfirm2 ? '✓' : '—'} 2+ process proof</span>
                                                    <span class="app-check-badge ${form.portfolioConfirm3 ? 'yes' : 'no'}">${form.portfolioConfirm3 ? '✓' : '—'} Keep process photos/videos</span>
                                                </div>
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        <!-- Section 5: Declarations -->
                        <div class="app-detail-card full-width">
                            <div class="app-detail-card-title">
                                <span>Section 5: Declarations</span>
                                <span>${declarationsAgreedCount} / ${DECLARATION_TEXTS.length} Agreed</span>
                            </div>
                            <table class="app-detail-table">
                                <tbody>
                                    ${DECLARATION_TEXTS.map((text, idx) => {
                                        const checked = hasDeclarationSnapshot
                                            ? Boolean(declarationsObj[`declaration${idx + 1}`])
                                            : Boolean(app.signature);
                                        return `
                                            <tr>
                                                <th style="width:140px;">
                                                    <span class="app-check-badge ${checked ? 'yes' : 'no'}">${checked ? '✓ Agreed' : 'Not ticked'}</span>
                                                </th>
                                                <td>${escapeHtml(text)}</td>
                                            </tr>
                                        `;
                                    }).join('')}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </td>
        </tr>
    `;
}

function viewApplicationDetails(id) {
    if (expandedArtistIds.has(id)) {
        expandedArtistIds.delete(id);
        openRejectBoxIds.delete(id);
    } else {
        expandedArtistIds.add(id);
    }
    applyFilters();
}

function openRejectPrompt(id) {
    expandedArtistIds.add(id);
    openRejectBoxIds.add(id);
    applyFilters();
    const input = document.getElementById(`reject-reason-${id}`);
    if (input) input.focus();
}

function toggleInlineReject(id) {
    if (openRejectBoxIds.has(id)) {
        openRejectBoxIds.delete(id);
    } else {
        openRejectBoxIds.add(id);
    }
    const box = document.getElementById(`reject-box-${id}`);
    if (box) {
        box.classList.toggle('open', openRejectBoxIds.has(id));
        if (openRejectBoxIds.has(id)) {
            const input = document.getElementById(`reject-reason-${id}`);
            if (input) input.focus();
        }
    }
}

function cancelInlineReject(id) {
    openRejectBoxIds.delete(id);
    const box = document.getElementById(`reject-box-${id}`);
    if (box) box.classList.remove('open');
}

async function approveArtist(id) {
    const adminToken = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/artists/applications/${id}/approve`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showFeedbackBanner(data.message || 'Unable to approve application.', 'error');
            return;
        }
        openRejectBoxIds.delete(id);
        showFeedbackBanner(data.message || 'Artist application approved!', 'success');
        await loadApplications();
    } catch (err) {
        console.error('Approve error:', err);
        showFeedbackBanner('Error approving application.', 'error');
    }
}

async function confirmRejectArtist(id) {
    const input = document.getElementById(`reject-reason-${id}`);
    const reason = (input?.value || '').trim() || 'Application declined';
    const adminToken = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/artists/applications/${id}/reject`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ reason })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showFeedbackBanner(data.message || 'Unable to reject application.', 'error');
            return;
        }
        openRejectBoxIds.delete(id);
        showFeedbackBanner(data.message || 'Artist application rejected.', 'success');
        await loadApplications();
    } catch (err) {
        console.error('Reject error:', err);
        showFeedbackBanner('Error rejecting application.', 'error');
    }
}

function getArtistLabel(artistId) {
    const app = allApplications.find(a => a.id === artistId);
    if (!app) return 'this artist';
    const form = app.application_form || {};
    const name = app.artist_name || form.artistName || app.user_profiles?.full_name || app.account_name || 'Artist';
    const email = form.emailAddress || app.user_profiles?.email || '';
    return email ? `${name} (${email})` : name;
}

function promptArtistStatus(artistId, nextStatus) {
    const labelText = getArtistLabel(artistId);
    const verb = nextStatus === 'active'
        ? 'Reactivate'
        : nextStatus === 'deactivated'
            ? 'Deactivate'
            : 'Suspend';
    const description = nextStatus === 'active'
        ? `Allow ${labelText} to sign in and appear publicly as an artist again?`
        : `${verb} ${labelText}? They will be blocked from signing in and hidden from public listings until reactivated.`;

    openArtistConfirmModal(
        `${verb} artist account`,
        description,
        verb,
        nextStatus !== 'active',
        async () => {
            await updateArtistAccountStatus(artistId, nextStatus);
        }
    );
}

function promptDeleteArtist(artistId) {
    const labelText = getArtistLabel(artistId);
    openArtistConfirmModal(
        'Delete artist account permanently',
        `Are you sure you want to permanently delete ${labelText}? This removes their artist application, portfolio, works, and user login and cannot be undone.`,
        'Delete permanently',
        true,
        async () => {
            await deleteArtistAccount(artistId);
        }
    );
}

async function updateArtistAccountStatus(artistId, status) {
    const adminToken = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/artists/${artistId}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ status })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showFeedbackBanner(data.message || 'Unable to update artist status.', 'error');
            return;
        }
        showFeedbackBanner(data.message || 'Artist status updated successfully.', 'success');
        await loadApplications();
    } catch (err) {
        console.error('Update artist status error:', err);
        showFeedbackBanner('Error updating artist status.', 'error');
    }
}

async function deleteArtistAccount(artistId) {
    const adminToken = localStorage.getItem('adminToken');
    try {
        const res = await fetch(`${API_URL}/admin/artists/${artistId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showFeedbackBanner(data.message || 'Unable to delete artist account.', 'error');
            return;
        }
        expandedArtistIds.delete(artistId);
        openRejectBoxIds.delete(artistId);
        showFeedbackBanner(data.message || 'Artist account deleted permanently.', 'success');
        await loadApplications();
    } catch (err) {
        console.error('Delete artist error:', err);
        showFeedbackBanner('Error deleting artist account.', 'error');
    }
}

function openArtistConfirmModal(title, message, proceedText, isDanger, onConfirm) {
    const modal = document.getElementById('artist-confirm-modal');
    const titleEl = document.getElementById('artist-confirm-title');
    const msgEl = document.getElementById('artist-confirm-message');
    const proceedBtn = document.getElementById('artist-confirm-proceed');
    if (!modal || !titleEl || !msgEl || !proceedBtn) return;

    titleEl.textContent = title;
    msgEl.textContent = message;
    proceedBtn.textContent = proceedText;
    proceedBtn.classList.toggle('danger', Boolean(isDanger));
    pendingArtistAction = onConfirm;
    modal.classList.add('open');
}

function closeArtistConfirmModal() {
    const modal = document.getElementById('artist-confirm-modal');
    if (modal) modal.classList.remove('open');
    pendingArtistAction = null;
}

function openMediaModal(url) {
    const modal = document.getElementById('adminMediaModal');
    const img = document.getElementById('adminMediaModalImg');
    if (!modal || !img) return;
    img.src = url;
    modal.classList.add('open');
}

function closeMediaModal() {
    const modal = document.getElementById('adminMediaModal');
    const img = document.getElementById('adminMediaModalImg');
    if (modal) modal.classList.remove('open');
    if (img) img.src = '';
}

function sanitizeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (trimmed.startsWith('/')) return trimmed;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            return parsed.href;
        }
    } catch (_e) {}
    return '';
}

function renderExternalLink(url) {
    const safe = sanitizeUrl(url);
    if (!safe) return '<span style="color:#6B6B7B;">Not provided</span>';
    return `<a class="app-detail-link" href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(safe)}</a>`;
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
