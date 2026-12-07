// Admin Artists Page JavaScript
const API_URL = '/api';

let allApplications = [];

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
    const statusFilter = document.getElementById('statusFilter');
    const specialtyFilter = document.getElementById('specialtyFilter');
    const sortFilter = document.getElementById('sortFilter');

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
});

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

        return `
            <tr>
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
                        ${status === 'pending' ? `
                            <button type="button" class="btn-view" style="background:#D1FAE5;color:#065F46;border-color:#A7F3D0;" onclick="approveArtist('${app.id}')">Approve</button>
                            <button type="button" class="btn-view" style="background:#FEE2E2;color:#991B1B;border-color:#FCA5A5;" onclick="rejectArtist('${app.id}')">Reject</button>
                        ` : ''}
                        <button type="button" class="btn-view" onclick="viewApplicationDetails('${app.id}')">View</button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    if (resultsCount) {
        resultsCount.textContent = `Showing ${applications.length} artist${applications.length === 1 ? '' : 's'}`;
        resultsCount.style.display = 'block';
    }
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
            alert(data.message || 'Unable to approve application.');
            return;
        }
        await loadApplications();
    } catch (err) {
        console.error('Approve error:', err);
        alert('Error approving application.');
    }
}

async function rejectArtist(id) {
    const reason = prompt('Enter rejection reason:', 'Portfolio review required') || 'Application declined';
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
            alert(data.message || 'Unable to reject application.');
            return;
        }
        await loadApplications();
    } catch (err) {
        console.error('Reject error:', err);
        alert('Error rejecting application.');
    }
}

function viewApplicationDetails(id) {
    const app = allApplications.find(a => a.id === id);
    if (!app) return;
    const name = app.user_profiles?.full_name || app.account_name || 'Applicant';
    alert(
        `Artist: ${name}\n` +
        `Email: ${app.user_profiles?.email || 'N/A'}\n` +
        `Phone: ${app.phone_number || 'N/A'}\n` +
        `State: ${app.state || 'N/A'}\n` +
        `Address: ${app.address || 'N/A'}\n` +
        `Experience: ${app.years_of_experience ?? 0} years\n` +
        `Bank: ${app.bank_name || ''} (${app.account_number || ''})\n` +
        `Status: ${app.application_status || 'pending'}\n` +
        `Bio: ${app.bio || 'N/A'}`
    );
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
