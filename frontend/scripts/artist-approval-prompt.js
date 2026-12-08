// Shared Artist Approval Notification & Immediate Login Pop-up Modal
(function () {
    function getCleanToken() {
        const raw = localStorage.getItem('token');
        return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function switchBottomNavToArtistMode() {
        const bottomNav = document.querySelector('.bottom-nav');
        if (!bottomNav) return;
        const path = window.location.pathname;
        const isMessages = path.endsWith('messages.html');
        const isAccount = path.endsWith('account.html');

        bottomNav.innerHTML = `
            <a href="artist-studio.html" class="nav-item">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <path d="M12 2L2 7l10 5 10-5-10-5z" stroke="currentColor" stroke-width="2"/>
                    <path d="M2 17l10 5 10-5" stroke="currentColor" stroke-width="2"/>
                    <path d="M2 12l10 5 10-5" stroke="currentColor" stroke-width="2"/>
                </svg>
                <span>Artist Page</span>
            </a>
            <a href="artist-studio.html?tab=works" class="nav-item">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="2"/>
                    <circle cx="8.5" cy="8.5" r="1.5" fill="currentColor"/>
                    <path d="M21 15l-5-5L5 21" stroke="currentColor" stroke-width="2"/>
                </svg>
                <span>Gallery</span>
            </a>
            <a href="artist-studio.html?tab=requests" class="nav-item">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" stroke="currentColor" stroke-width="2"/>
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" stroke="currentColor" stroke-width="2"/>
                </svg>
                <span>Requests</span>
            </a>
            <a href="messages.html" class="nav-item ${isMessages ? 'active' : ''}">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" stroke="currentColor" stroke-width="2"/>
                </svg>
                <span>Messages</span>
            </a>
            <a href="account.html" class="nav-item ${isAccount ? 'active' : ''}">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/>
                    <circle cx="12" cy="10" r="3" stroke="currentColor" stroke-width="2"/>
                    <path d="M6.168 18.849A4 4 0 0 1 10 16h4a4 4 0 0 1 3.834 2.855" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
                </svg>
                <span>Account</span>
            </a>
        `;
    }

    function addMessagesNotificationBadge() {
        const msgNavLinks = document.querySelectorAll('.bottom-nav a[href="messages.html"]');
        msgNavLinks.forEach(link => {
            if (link.querySelector('.nav-notif-dot')) return;
            link.style.position = 'relative';
            const dot = document.createElement('span');
            dot.className = 'nav-notif-dot';
            dot.textContent = '1';
            link.appendChild(dot);
        });
    }

    function ensureNotificationBanner(onOpenModal) {
        if (document.getElementById('artist-approval-notif-bar')) return;
        const container = document.querySelector('.dashboard-container');
        if (!container) return;

        const existingStatic = document.getElementById('artist-approved-banner');
        if (existingStatic) existingStatic.style.display = 'none';

        const bar = document.createElement('div');
        bar.id = 'artist-approval-notif-bar';
        bar.className = 'top-pop-banner top-pop-approved';
        bar.innerHTML = `
            <div class="top-pop-text">
                <strong>Artist Approval Notification</strong>
                <span>Congratulations, you are approved to be an artist on Artreva. Welcome on board!</span>
            </div>
            <div class="top-pop-actions">
                <button type="button" id="notif-accept-artist-btn" class="top-pop-btn-apply" style="background:#16A34A;color:#fff;border:none;cursor:pointer;">Accept</button>
                <button type="button" id="notif-reject-artist-btn" class="top-pop-btn-cancel" style="cursor:pointer;">Reject</button>
                <button type="button" id="notif-view-popup-btn" class="top-pop-btn-apply" style="cursor:pointer;">View Message</button>
            </div>
        `;
        container.insertBefore(bar, container.firstChild);

        const acceptBtn = document.getElementById('notif-accept-artist-btn');
        const rejectBtn = document.getElementById('notif-reject-artist-btn');
        const viewBtn = document.getElementById('notif-view-popup-btn');

        if (viewBtn) viewBtn.addEventListener('click', onOpenModal);
        if (acceptBtn) {
            acceptBtn.addEventListener('click', () => handleDecision('accept', acceptBtn, rejectBtn));
        }
        if (rejectBtn) {
            rejectBtn.addEventListener('click', () => handleDecision('reject', rejectBtn, acceptBtn));
        }
    }

    function openApprovalPopupModal() {
        let backdrop = document.getElementById('artist-approved-popup-modal');
        if (!backdrop) {
            backdrop = document.createElement('div');
            backdrop.id = 'artist-approved-popup-modal';
            backdrop.className = 'artist-approval-modal-backdrop';
            backdrop.setAttribute('role', 'dialog');
            backdrop.setAttribute('aria-modal', 'true');
            backdrop.setAttribute('aria-labelledby', 'artist-approval-modal-title');
            backdrop.innerHTML = `
                <div class="artist-approval-modal-card">
                    <div class="artist-approval-modal-badge">Notification</div>
                    <div class="artist-approval-modal-icon" aria-hidden="true">
                        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#16A34A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                    </div>
                    <h2 id="artist-approval-modal-title" class="artist-approval-modal-title">Artist Application Approved!</h2>
                    <p class="artist-approval-modal-message">
                        Congratulations, you are approved to be an artist on Artreva. Welcome on board!
                    </p>
                    <p class="artist-approval-modal-sub">
                        Click <strong>Accept</strong> to convert your account into your Artist Page (with your artist profile, gallery, and commission request notifications), or <strong>Reject</strong> to keep your regular user account.
                    </p>
                    <div id="artist-approval-modal-error" style="display:none;margin-bottom:0.9rem;padding:0.65rem 0.85rem;border-radius:8px;background:#FEE2E2;color:#991B1B;font-size:0.88rem;font-weight:500;"></div>
                    <div class="artist-approval-modal-actions">
                        <button type="button" id="artist-popup-accept-btn" class="artist-approval-btn-accept">Accept</button>
                        <button type="button" id="artist-popup-reject-btn" class="artist-approval-btn-reject">Reject</button>
                    </div>
                </div>
            `;
            document.body.appendChild(backdrop);

            const acceptBtn = document.getElementById('artist-popup-accept-btn');
            const rejectBtn = document.getElementById('artist-popup-reject-btn');
            const errorEl = document.getElementById('artist-approval-modal-error');

            if (acceptBtn) {
                acceptBtn.addEventListener('click', () => handleDecision('accept', acceptBtn, rejectBtn, errorEl));
            }
            if (rejectBtn) {
                rejectBtn.addEventListener('click', () => handleDecision('reject', rejectBtn, acceptBtn, errorEl));
            }
        }
        backdrop.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    }

    async function handleDecision(decision, activeBtn, siblingBtn, errorEl) {
        const token = getCleanToken();
        if (!token) return;

        const isAccept = decision === 'accept';
        const originalText = activeBtn ? activeBtn.textContent : '';
        if (errorEl) errorEl.style.display = 'none';
        if (activeBtn) {
            activeBtn.disabled = true;
            activeBtn.textContent = isAccept ? 'Activating Artist Page...' : 'Updating...';
        }
        if (siblingBtn) siblingBtn.disabled = true;

        try {
            const endpoint = isAccept ? '/api/artists/accept-update' : '/api/artists/reject-update';
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                if (errorEl) {
                    errorEl.textContent = data.message || 'Unable to process your choice. Please try again.';
                    errorEl.style.display = 'block';
                }
                if (activeBtn) {
                    activeBtn.disabled = false;
                    activeBtn.textContent = originalText;
                }
                if (siblingBtn) siblingBtn.disabled = false;
                return;
            }

            if (data.user) {
                localStorage.setItem('user', JSON.stringify(data.user));
            }

            if (isAccept) {
                window.location.replace('artist-studio.html');
                return;
            }

            // Declined: close modal, remove banner, keep regular user account
            const modal = document.getElementById('artist-approved-popup-modal');
            if (modal) modal.style.display = 'none';
            document.body.style.overflow = '';

            const notifBar = document.getElementById('artist-approval-notif-bar');
            if (notifBar) notifBar.style.display = 'none';
            const staticBanner = document.getElementById('artist-approved-banner');
            if (staticBanner) staticBanner.style.display = 'none';
            document.querySelectorAll('.nav-notif-dot').forEach(dot => dot.remove());

            if (window.location.pathname.endsWith('messages.html') || window.location.pathname.endsWith('account.html')) {
                window.location.reload();
            }
        } catch (_err) {
            if (errorEl) {
                errorEl.textContent = 'Unable to connect to server. Please try again.';
                errorEl.style.display = 'block';
            }
            if (activeBtn) {
                activeBtn.disabled = false;
                activeBtn.textContent = originalText;
            }
            if (siblingBtn) siblingBtn.disabled = false;
        }
    }

    window.handleArtistApprovalDecision = handleDecision;
    window.switchBottomNavToArtistMode = switchBottomNavToArtistMode;

    document.addEventListener('DOMContentLoaded', async () => {
        const token = getCleanToken();
        if (!token) return;

        let currentUser = {};
        try {
            currentUser = JSON.parse(localStorage.getItem('user') || '{}');
        } catch (_e) {}

        try {
            const meRes = await fetch('/api/auth/me', {
                cache: 'no-store',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (meRes.ok) {
                const meData = await meRes.json();
                if (meData.success && meData.user) {
                    currentUser = meData.user;
                    localStorage.setItem('user', JSON.stringify(currentUser));
                }
            }
        } catch (_err) {}

        const path = window.location.pathname;
        if (currentUser.role === 'artist') {
            if (path.endsWith('client-dashboard.html') || path.endsWith('orders.html')) {
                window.location.replace('artist-studio.html');
                return;
            }
            switchBottomNavToArtistMode();
            return;
        }

        // Check for pending approval notification & show popup immediately on user account
        try {
            const [appRes, msgRes] = await Promise.all([
                fetch('/api/artists/application', {
                    cache: 'no-store',
                    headers: { 'Authorization': `Bearer ${token}` }
                }),
                fetch('/api/messages', {
                    cache: 'no-store',
                    headers: { 'Authorization': `Bearer ${token}` }
                })
            ]);

            let appStatus = null;
            if (appRes.ok) {
                const appData = await appRes.json();
                if (appData.success && appData.application) {
                    appStatus = appData.application;
                }
            }

            let messages = [];
            if (msgRes.ok) {
                const msgData = await msgRes.json();
                if (msgData.success && Array.isArray(msgData.messages)) {
                    messages = msgData.messages;
                }
            }

            const approvalMsg = messages.find(m => m.type === 'artist_approval');
            const hasPendingMsg = Boolean(approvalMsg && approvalMsg.action_status === 'pending');
            const hasPendingApp = Boolean(
                appStatus &&
                appStatus.application_status === 'approved' &&
                !appStatus.artist_activated &&
                appStatus.approval_action_status !== 'rejected' &&
                appStatus.approval_action_status !== 'declined' &&
                (!approvalMsg || approvalMsg.action_status === 'pending')
            );

            if (hasPendingMsg || hasPendingApp) {
                addMessagesNotificationBadge();
                ensureNotificationBanner(openApprovalPopupModal);
                openApprovalPopupModal();
            }
        } catch (_err) {}
    });
})();
