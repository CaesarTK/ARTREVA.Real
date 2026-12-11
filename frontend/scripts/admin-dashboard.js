// Admin Dashboard JavaScript
const API_URL = '/api';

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
    localStorage.removeItem('adminLoggedIn');
    window.location.href = 'admin-signin.html';
}

document.addEventListener('DOMContentLoaded', () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = getAdminToken();
    const adminEmail = localStorage.getItem('adminEmail');
    const storedAdmin = safeParseJson(localStorage.getItem('admin'), {});

    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        redirectToAdminSignin();
        return;
    }

    // Set admin name in greeting & header profile
    const adminName = storedAdmin.fullName || (adminEmail ? adminEmail.split('@')[0] : 'Admin');
    const adminProfileAvatar = document.querySelector('.admin-profile .admin-avatar');
    const adminProfileName = document.querySelector('.admin-profile span');
    if (adminProfileAvatar) adminProfileAvatar.textContent = adminName.charAt(0).toUpperCase();
    if (adminProfileName) adminProfileName.textContent = adminName;

    const greetingTitle = document.querySelector('.greeting-title');
    if (greetingTitle) {
        const hour = new Date().getHours();
        let greeting = 'Good evening';
        if (hour < 12) greeting = 'Good morning';
        else if (hour < 18) greeting = 'Good afternoon';

        greetingTitle.textContent = `${greeting}, ${adminName.charAt(0).toUpperCase() + adminName.slice(1)}`;
    }

    const topSearchInput = document.querySelector('.search-box input[type="search"]');
    if (topSearchInput) {
        topSearchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const q = topSearchInput.value.trim();
                window.location.href = q ? `admin-artists.html?search=${encodeURIComponent(q)}` : 'admin-artists.html';
            }
        });
    }

    loadDashboardOverview();

    // Navigation handling (only intercept legacy #hash anchor links)
    const navItems = document.querySelectorAll('.nav-item[href^="#"]');
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            navItems.forEach(nav => nav.classList.remove('active'));
            item.classList.add('active');

            const href = item.getAttribute('href');
            if (href === '#artists') {
                window.location.href = 'admin-artists.html';
            } else if (href === '#subscriptions') {
                window.location.href = 'admin-subscriptions.html';
            } else if (href === '#gallery') {
                window.location.href = 'admin-gallery.html';
            } else if (href === '#users') {
                window.location.href = 'admin-users.html';
            } else if (href === '#finances') {
                window.location.href = 'admin-finances.html';
            } else if (href === '#messages') {
                window.location.href = 'admin-messages.html';
            } else if (href === '#announcements') {
                window.location.href = 'admin-announcements.html';
            } else if (href === '#notifications') {
                window.location.href = 'admin-notifications.html';
            } else if (href === '#settings') {
                window.location.href = 'admin-settings.html';
            } else if (href === '#overview') {
                window.location.href = 'admin-dashboard.html';
            }
        });
    });

    // Admin profile logout modal
    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        adminProfile.addEventListener('click', () => {
            const logoutModal = document.getElementById('adminLogoutModal');
            if (logoutModal) logoutModal.style.display = 'flex';
        });
    }

    const cancelLogout = document.getElementById('cancel-admin-logout');
    const confirmLogout = document.getElementById('confirm-admin-logout');
    const logoutModalEl = document.getElementById('adminLogoutModal');
    if (cancelLogout && logoutModalEl) {
        cancelLogout.addEventListener('click', () => {
            logoutModalEl.style.display = 'none';
        });
    }
    if (logoutModalEl) {
        logoutModalEl.addEventListener('click', (e) => {
            if (e.target === logoutModalEl) logoutModalEl.style.display = 'none';
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && logoutModalEl.style.display === 'flex') {
                logoutModalEl.style.display = 'none';
            }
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

    // Review queue button & attention links go to artists queue
    const reviewQueueBtn = document.querySelector('.review-queue-btn');
    if (reviewQueueBtn) {
        reviewQueueBtn.addEventListener('click', () => {
            window.location.href = 'admin-artists.html';
        });
    }

    const viewAllLink = document.querySelector('.view-all-link');
    if (viewAllLink) {
        viewAllLink.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.href = 'admin-artists.html';
        });
    }

    const reportsItem = document.querySelectorAll('.attention-item')[0];
    if (reportsItem) {
        reportsItem.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.href = 'admin-finances.html?tab=safety';
        });
    }

    const pendingItem = document.querySelectorAll('.attention-item')[1];
    if (pendingItem) {
        pendingItem.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.href = 'admin-artists.html?status=pending';
        });
    }

    const messagesItem = document.querySelectorAll('.attention-item')[2];
    if (messagesItem) {
        messagesItem.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.href = 'admin-messages.html';
        });
    }
});

function showDashboardBanner(message) {
    const container = document.querySelector('.dashboard-content');
    if (!container) return;
    let banner = document.getElementById('admin-dashboard-banner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'admin-dashboard-banner';
        banner.style.cssText = 'margin-bottom:1rem;padding:0.8rem 1rem;border-radius:10px;background:#FEE2E2;color:#991B1B;border:1px solid #FCA5A5;font-size:0.9rem;font-weight:500;';
        container.insertBefore(banner, container.firstChild);
    }
    banner.textContent = message;
    banner.style.display = 'block';
}

async function loadDashboardOverview() {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }

    try {
        const [statsRes, appsRes] = await Promise.all([
            fetch(`${API_URL}/admin/stats`, {
                headers: { 'Authorization': `Bearer ${adminToken}` },
                cache: 'no-store'
            }),
            fetch(`${API_URL}/admin/artists/applications?status=all&limit=10&_t=${Date.now()}`, {
                headers: { 'Authorization': `Bearer ${adminToken}` },
                cache: 'no-store'
            })
        ]);

        if (statsRes.status === 401 || statsRes.status === 403 || appsRes.status === 401 || appsRes.status === 403) {
            redirectToAdminSignin();
            return;
        }

        const statsData = await statsRes.json().catch(() => ({}));
        const appsData = await appsRes.json().catch(() => ({}));

        if (!statsRes.ok && !appsRes.ok) {
            showDashboardBanner(statsData.message || appsData.message || 'Unable to load dashboard overview.');
            return;
        }

        const stats = statsData.stats || {};
        const applications = appsData.success && Array.isArray(appsData.applications) ? appsData.applications : [];
        const approvedCount = stats.approvedArtists ?? stats.totalArtists ?? applications.filter(a => a.application_status === 'approved').length;
        const pendingCount = stats.pendingApplications ?? applications.filter(a => a.application_status === 'pending').length;
        const rejectedCount = stats.rejectedApplications ?? applications.filter(a => a.application_status === 'rejected').length;
        const totalApplicationsCount = stats.totalApplications ?? appsData.totalApplications ?? applications.length;

        // Update 4 stat cards
        const statValues = document.querySelectorAll('.stats-grid .stat-value');
        if (statValues.length >= 4) {
            statValues[0].textContent = String(totalApplicationsCount);
            statValues[1].textContent = String(approvedCount);
            statValues[2].textContent = String(pendingCount);
            statValues[3].textContent = String(rejectedCount);
        }

        // Update "Needs attention" counters
        const attentionStrong = document.querySelectorAll('.attention-item .attention-content strong');
        if (attentionStrong[0] && typeof stats.openReportsCount === 'number') {
            attentionStrong[0].textContent = String(stats.openReportsCount);
        }
        if (attentionStrong[1]) {
            attentionStrong[1].textContent = String(pendingCount);
        }
        if (attentionStrong[2] && typeof stats.unreadMessages === 'number') {
            attentionStrong[2].textContent = String(stats.unreadMessages);
        }

        // Refresh "artist/safety reports" count directly if stats didn't include it
        if (typeof stats.openReportsCount !== 'number') {
            try {
                const safRes = await fetch(`${API_URL}/admin/safety/reports?_t=${Date.now()}`, {
                    headers: { 'Authorization': `Bearer ${adminToken}` },
                    cache: 'no-store'
                });
                if (safRes.ok) {
                    const safData = await safRes.json().catch(() => ({}));
                    const openReports = Array.isArray(safData.reports)
                        ? safData.reports.filter(r => r.status === 'pending_review' || r.status === 'investigating').length
                        : 0;
                    if (attentionStrong[0]) {
                        attentionStrong[0].textContent = String(openReports);
                    }
                }
            } catch (_e) {}
        }

        // Populate Recent activity
        const activityList = document.querySelector('.activity-list');
        if (activityList && applications.length > 0) {
            activityList.innerHTML = applications.slice(0, 5).map(app => {
                const name = app.user_profiles?.full_name || app.account_name || 'Artist';
                const status = app.application_status || 'pending';
                const iconClass = status === 'approved' ? 'success' : status === 'rejected' ? 'error' : 'info';
                const iconChar = status === 'approved' ? '✓' : status === 'rejected' ? '!' : '📄';
                const timeStr = app.created_at ? new Date(app.created_at).toLocaleString() : 'Recently';
                return `
                    <div class="activity-item">
                        <div class="activity-icon ${iconClass}">${iconChar}</div>
                        <div class="activity-content">
                            <p class="activity-text"><strong>${escapeHtml(name)}</strong> submitted an artist application (${escapeHtml(status)})</p>
                            <span class="activity-time">${escapeHtml(timeStr)}</span>
                        </div>
                    </div>
                `;
            }).join('');
        }
    } catch (error) {
        console.error('Error loading dashboard stats:', error);
        showDashboardBanner('Unable to load dashboard statistics right now.');
    }
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
