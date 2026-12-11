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
        const path = window.location.pathname;
        const isMessages = path.endsWith('messages.html');
        const isAccount = path.endsWith('account.html');
        const isStudio = path.endsWith('artist-profile.html');

        // Sync desktop top navigation bar for artist pages (except artist-profile.html where artist-profile.js manages studio/public navs)
        const desktopTopNav = document.querySelector('.atelier-topnav-links:not(#public-top-links):not(#studio-top-links)');
        if (desktopTopNav) {
            desktopTopNav.innerHTML = `
                <a href="artist-profile.html" class="atelier-topnav-link ${isStudio ? 'active' : ''}">Artist Page</a>
                <a href="messages.html" class="atelier-topnav-link ${isMessages ? 'active' : ''}">Messages</a>
                <a href="account.html" class="atelier-topnav-link ${isAccount ? 'active' : ''}">Account</a>
            `;
            const brandLink = document.querySelector('.atelier-brand');
            if (brandLink) brandLink.setAttribute('href', 'artist-profile.html');
            const applyCta = document.querySelector('.atelier-topbar-cta');
            if (applyCta && applyCta.getAttribute('href') === 'artist-application.html') {
                applyCta.style.display = 'none';
            }
        }

        const bottomNav = document.querySelector('.bottom-nav');
        if (!bottomNav) return;

        // On public artist-profile.html?id=..., only switch nav if artist-bottom-nav is active (own profile)
        if (isStudio && bottomNav.id === 'artist-bottom-nav' && bottomNav.style.display === 'none') {
            return;
        }

        bottomNav.innerHTML = `
            <a href="artist-profile.html" class="nav-item ${isStudio ? 'active' : ''}">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
                    <path d="M12 2L2 7l10 5 10-5-10-5z" stroke="currentColor" stroke-width="2"/>
                    <path d="M2 17l10 5 10-5" stroke="currentColor" stroke-width="2"/>
                    <path d="M2 12l10 5 10-5" stroke="currentColor" stroke-width="2"/>
                </svg>
                <span>Artist Page</span>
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
        const msgNavLinks = document.querySelectorAll('.bottom-nav a[href="messages.html"], .atelier-topnav-links a[href="messages.html"]');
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
        const clientStatusBar = document.getElementById('client-artist-status-bar');
        if (clientStatusBar) clientStatusBar.style.display = 'none';

        const bar = document.createElement('div');
        bar.id = 'artist-approval-notif-bar';
        bar.className = 'top-pop-banner top-pop-approved';
        bar.innerHTML = `
            <div class="top-pop-text">
                <strong>Artist Application Approved</strong>
                <span>Congratulations, your application as an artist has been approved. Choose whether or not to accept or decline.</span>
            </div>
            <div class="top-pop-actions">
                <button type="button" id="notif-accept-artist-btn" class="top-pop-btn-apply" style="background:#16A34A;color:#fff;border:none;cursor:pointer;">Accept</button>
                <button type="button" id="notif-reject-artist-btn" class="top-pop-btn-cancel" style="cursor:pointer;">Decline</button>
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
                    <div class="artist-approval-modal-badge">Artist Approval</div>
                    <div class="artist-approval-modal-icon" aria-hidden="true">
                        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#16A34A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                    </div>
                    <h2 id="artist-approval-modal-title" class="artist-approval-modal-title">Application Approved</h2>
                    <p class="artist-approval-modal-message">
                        Congratulations, your application as an artist has been approved. Choose whether or not to accept or decline.
                    </p>
                    <p class="artist-approval-modal-sub">
                        Click <strong>Accept</strong> to switch directly to your Artist Portal where you can add your profile image and upload your works, or <strong>Decline</strong> to keep your regular user account.
                    </p>
                    <div id="artist-approval-modal-error" style="display:none;margin-bottom:0.9rem;padding:0.65rem 0.85rem;border-radius:8px;background:#FEE2E2;color:#991B1B;font-size:0.88rem;font-weight:500;"></div>
                    <div class="artist-approval-modal-actions">
                        <button type="button" id="artist-popup-accept-btn" class="artist-approval-btn-accept">Accept</button>
                        <button type="button" id="artist-popup-reject-btn" class="artist-approval-btn-reject">Decline</button>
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

    function showDecisionError(errorEl, message) {
        if (errorEl) {
            errorEl.textContent = message;
            errorEl.style.display = 'block';
            return;
        }
        openApprovalPopupModal();
        const modalErr = document.getElementById('artist-approval-modal-error');
        if (modalErr) {
            modalErr.textContent = message;
            modalErr.style.display = 'block';
        }
    }

    async function handleDecision(decision, activeBtn, siblingBtn, errorEl) {
        const token = getCleanToken();
        if (!token) return;

        const isAccept = decision === 'accept';
        const originalText = activeBtn ? activeBtn.textContent : '';
        if (errorEl) errorEl.style.display = 'none';
        if (activeBtn) {
            activeBtn.disabled = true;
            activeBtn.textContent = isAccept ? 'Switching to Artist Portal...' : 'Updating...';
        }
        if (siblingBtn) siblingBtn.disabled = true;

        try {
            const endpoint = isAccept ? '/api/artists/accept-update' : '/api/artists/reject-update';
            let res = null;
            let lastNetErr = null;
            for (let attempt = 0; attempt < 2; attempt++) {
                try {
                    res = await fetch(endpoint, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${token}` }
                    });
                    break;
                } catch (netErr) {
                    lastNetErr = netErr;
                    if (attempt === 0) await new Promise(r => setTimeout(r, 600));
                }
            }
            if (!res) throw lastNetErr || new Error('Network error');

            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                const msg = data.message || (res.status >= 500
                    ? 'Server error while updating your artist account. Please try again.'
                    : 'Unable to process your choice. Please try again.');
                showDecisionError(errorEl, msg);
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
                window.location.replace('artist-profile.html');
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

            if (window.location.pathname.endsWith('messages.html') || window.location.pathname.endsWith('account.html') || window.location.pathname.endsWith('client-dashboard.html')) {
                window.location.reload();
            }
        } catch (_err) {
            showDecisionError(errorEl, 'Unable to connect to server. Please try again.');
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

        const path = window.location.pathname;
        try {
            const meRes = await fetch('/api/auth/me?_t=' + Date.now(), {
                cache: 'no-store',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (meRes.status === 401 || meRes.status === 403) {
                const errData = await meRes.json().catch(() => ({}));
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                const isProtectedPage = path.endsWith('orders.html') || path.endsWith('messages.html') || path.endsWith('account.html');
                if (isProtectedPage) {
                    if (errData.message) sessionStorage.setItem('authNotice', errData.message);
                    window.location.replace('signin.html');
                }
                return;
            }
            if (meRes.ok) {
                const meData = await meRes.json().catch(() => ({}));
                if (meData.success && meData.user) {
                    currentUser = meData.user;
                    localStorage.setItem('user', JSON.stringify(currentUser));
                }
            }
        } catch (_err) {}

        const noArtistRedirect = new URLSearchParams(window.location.search).get('noArtistRedirect') === '1';
        if (currentUser.role === 'artist') {
            if ((path.endsWith('client-dashboard.html') || path.endsWith('orders.html')) && !noArtistRedirect && currentUser.hasArtistProfile !== false) {
                window.location.replace('artist-profile.html');
                return;
            }
            switchBottomNavToArtistMode();
            return;
        }

        // Check for pending approval notification & show popup immediately on user account
        try {
            const [appRes, msgRes] = await Promise.all([
                fetch('/api/artists/application?_t=' + Date.now(), {
                    cache: 'no-store',
                    headers: { 'Authorization': `Bearer ${token}` }
                }),
                fetch('/api/messages?_t=' + Date.now(), {
                    cache: 'no-store',
                    headers: { 'Authorization': `Bearer ${token}` }
                })
            ]);

            let appStatus = null;
            if (appRes.ok) {
                const appData = await appRes.json().catch(() => ({}));
                if (appData.success && appData.application) {
                    appStatus = appData.application;
                }
            }

            let messages = [];
            if (msgRes.ok) {
                const msgData = await msgRes.json().catch(() => ({}));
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
                appStatus.approval_action_status === 'pending'
            );

            if (hasPendingMsg || hasPendingApp) {
                addMessagesNotificationBadge();
                ensureNotificationBanner(openApprovalPopupModal);
                openApprovalPopupModal();
            }
        } catch (_err) {}

        // Also check for commissions needing customer quotation acceptance, full Paystack payment, or delivery confirmation
        try {
            const commRes = await fetch('/api/commissions/my?_t=' + Date.now(), {
                cache: 'no-store',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (commRes.ok) {
                const commData = await commRes.json().catch(() => ({}));
                const actionNeeded = (commData.success && Array.isArray(commData.commissions))
                    ? commData.commissions.filter(c => {
                        const fin = c.financial || {};
                        const quoteReady = fin.quotation && fin.paymentStatus !== 'confirmed';
                        const deliveryReady = fin.paymentStatus === 'confirmed' && fin.delivery?.deliveredAt && !fin.customerConfirmedAt && fin.disputeStatus !== 'open';
                        return quoteReady || deliveryReady;
                    })
                    : [];

                if (actionNeeded.length > 0) {
                    const orderLinks = document.querySelectorAll('.bottom-nav a[href="orders.html"], .atelier-topnav-links a[href="orders.html"]');
                    orderLinks.forEach(link => {
                        if (link.querySelector('.nav-notif-dot')) return;
                        link.style.position = 'relative';
                        const dot = document.createElement('span');
                        dot.className = 'nav-notif-dot';
                        dot.textContent = String(actionNeeded.length);
                        link.appendChild(dot);
                    });

                    const first = actionNeeded[0];
                    const fin = first.financial || {};
                    const container = document.querySelector('.dashboard-container');
                    if (container && !document.getElementById('client-commission-approved-bar')) {
                        const agreedAmt = Number(fin.agreedPriceNgn || fin.quotation?.amountNgn || first.agreed_price || first.total_amount || 0);
                        const isDelivery = fin.paymentStatus === 'confirmed' && fin.delivery?.deliveredAt && !fin.customerConfirmedAt;
                        const isAccepted = fin.quotation?.status === 'accepted';
                        const bar = document.createElement('div');
                        bar.id = 'client-commission-approved-bar';
                        bar.className = 'top-pop-banner top-pop-approved';
                        bar.innerHTML = isDelivery
                            ? `
                                <div class="top-pop-text">
                                    <strong>Artwork Completed &amp; Delivered</strong>
                                    <span>Confirm receipt and satisfaction on Orders to complete the order and unlock artist payout.</span>
                                </div>
                                <div class="top-pop-actions">
                                    <a href="orders.html?order=${encodeURIComponent(first.id)}" class="top-pop-btn-apply" style="background:#16A34A;color:#fff;text-decoration:none;">Confirm Satisfaction</a>
                                </div>
                            `
                            : `
                                <div class="top-pop-text">
                                    <strong>${isAccepted ? 'Quotation Accepted — Paystack Payment Due' : 'Official Artist Quotation Ready'}</strong>
                                    <span>Agreed price: ₦${agreedAmt.toLocaleString()}. Full upfront payment via Paystack Checkout required before work starts.</span>
                                </div>
                                <div class="top-pop-actions">
                                    <a href="orders.html?order=${encodeURIComponent(first.id)}" class="top-pop-btn-apply" style="background:#16A34A;color:#fff;text-decoration:none;">${isAccepted ? 'Pay Full Price' : 'Review Quotation'}</a>
                                </div>
                            `;
                        container.insertBefore(bar, container.firstChild);
                    }
                }
            }
        } catch (_err) {}
    });
})();
