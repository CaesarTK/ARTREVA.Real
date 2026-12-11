// Shared Artreva Off-Platform Communication & Transaction Safety Helper
(function () {
    const POLICY_VERSION = '2026-04-v1';
    const EXTERNAL_REMINDER =
        'Stay Protected on Artreva.\n\nFor your safety, keep all artwork discussions, agreements and payments on Artreva. Moving transactions or important agreements outside the platform may remove your access to Artreva\'s payment protection and dispute-resolution processes.';

    const SAFETY_POINTS = [
        'Keep all artwork discussions, quotations, payments, agreements, delivery confirmations, and disputes inside Artreva.',
        'Users who move conversations or transactions to WhatsApp, Instagram, phone calls, or external transfers do so at their own risk.',
        'Artreva cannot verify external conversations or recover money, artwork, or losses from unauthorized off-platform transactions.',
        'Artreva payment protection and dispute resolution apply only to eligible transactions completed through Artreva.'
    ];

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function detectOffPlatformSolicitation(rawText) {
        const text = String(rawText || '').trim();
        if (!text) return { flagged: false, reminder: '' };

        const patterns = [
            /(whatsapp|whatapp|watsapp|wa\.me\/|chat\.whatsapp\.com|instagram|insta\b|\big\s*:|telegram|t\.me\/|snapchat|dm\s+me\s+on|text\s+me\s+on|reach\s+me\s+on)/i,
            /(?:\+?234[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{4}|\b0(?:70|80|81|90|91)\d[\s-]?\d{3}[\s-]?\d{4}\b|\b(?:\+?\d[\s-]?){10,14}\b)/,
            /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i,
            /(?:^|\s)@[a-z0-9._]{3,30}\b/i,
            /(pay\s+(?:outside|directly|off[\s-]?platform|to\s+my\s+bank|via\s+transfer)|direct\s+(?:bank\s+)?transfer|send\s+(?:money|funds|payment)\s+(?:to|directly)|account\s+number\s+is|avoid\s+(?:commission|fee|escrow)|skip\s+escrow|\b(?:opay|palmpay|moniepoint|kuda)\b)/i
        ];

        const flagged = patterns.some((re) => re.test(text));
        return { flagged, reminder: flagged ? EXTERNAL_REMINDER : '' };
    }

    function renderSafetyNoticeMarkup(compact = false) {
        return `
            <div class="safety-banner-card">
                <div class="safety-banner-title">Stay Protected on Artreva — Keep All Discussions &amp; Payments On-Platform</div>
                ${compact ? `
                    <p style="margin:0;font-size:0.86rem;line-height:1.5;">
                        Keep all requests, quotations, Paystack payments, delivery confirmations, and disputes inside Artreva. Moving transactions to WhatsApp, Instagram, phone calls, or direct bank transfers removes Artreva payment protection and dispute resolution.
                    </p>
                ` : `
                    <ul style="margin:0.4rem 0 0 1.15rem;padding:0;font-size:0.85rem;line-height:1.5;">
                        ${SAFETY_POINTS.map((p) => `<li style="margin-bottom:0.2rem;">${escapeHtml(p)}</li>`).join('')}
                    </ul>
                `}
            </div>
        `;
    }

    function ensurePolicyModalDom() {
        let modal = document.getElementById('artreva-safety-ack-modal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'artreva-safety-ack-modal';
        modal.className = 'artreva-modal-overlay';
        modal.style.display = 'none';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.innerHTML = `
            <div class="artreva-modal-card" style="max-width: 560px;">
                <div class="artreva-modal-header">
                    <h3>Stay Protected on Artreva</h3>
                    <button type="button" class="artreva-modal-close" id="safety-ack-close-btn">&times;</button>
                </div>
                <div class="artreva-modal-body">
                    <p style="font-size:0.92rem;color:#2B2D42;margin-bottom:0.75rem;line-height:1.5;">
                        Before messaging artists/customers or submitting commission requests, please review and acknowledge Artreva's safety policy (Version ${POLICY_VERSION}):
                    </p>
                    <ul style="margin:0 0 1rem 1.15rem;padding:0;font-size:0.87rem;color:#4A5568;line-height:1.55;">
                        ${SAFETY_POINTS.map((p) => `<li style="margin-bottom:0.35rem;">${escapeHtml(p)}</li>`).join('')}
                    </ul>
                    <div class="checkbox-group" style="margin-bottom:0.75rem;background:#FFF7ED;padding:0.75rem;border-radius:10px;border:1px solid #FED7AA;">
                        <input type="checkbox" id="safety-ack-checkbox">
                        <label for="safety-ack-checkbox" style="font-size:0.88rem;">
                            I understand the Off-Platform Communication &amp; Transaction Policy and agree to keep my artwork orders and payments on Artreva.
                        </label>
                    </div>
                    <div id="safety-ack-error" style="display:none;color:#991B1B;font-size:0.85rem;margin-bottom:0.75rem;font-weight:600;"></div>
                    <div class="artreva-modal-footer">
                        <button type="button" class="btn-sm btn-outline" id="safety-ack-cancel-btn">Cancel</button>
                        <button type="button" class="btn-sm btn-green" id="safety-ack-confirm-btn">Acknowledge &amp; Continue</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        return modal;
    }

    async function ensurePolicyAcknowledged(token) {
        if (!token) return false;
        try {
            const statusRes = await fetch('/api/safety/status', {
                headers: { Authorization: `Bearer ${token}` },
                cache: 'no-store'
            });
            const statusData = await statusRes.json().catch(() => ({}));
            if (statusRes.ok && statusData.acknowledged) {
                return true;
            }
        } catch (_err) {}

        return new Promise((resolve) => {
            const modal = ensurePolicyModalDom();
            const checkbox = document.getElementById('safety-ack-checkbox');
            const errEl = document.getElementById('safety-ack-error');
            const confirmBtn = document.getElementById('safety-ack-confirm-btn');
            const cancelBtn = document.getElementById('safety-ack-cancel-btn');
            const closeBtn = document.getElementById('safety-ack-close-btn');

            checkbox.checked = false;
            errEl.style.display = 'none';
            modal.style.display = 'flex';

            const cleanup = (result) => {
                modal.style.display = 'none';
                confirmBtn.onclick = null;
                cancelBtn.onclick = null;
                closeBtn.onclick = null;
                resolve(result);
            };

            cancelBtn.onclick = () => cleanup(false);
            closeBtn.onclick = () => cleanup(false);

            confirmBtn.onclick = async () => {
                errEl.style.display = 'none';
                if (!checkbox.checked) {
                    errEl.textContent = 'Please check the box to acknowledge the policy.';
                    errEl.style.display = 'block';
                    return;
                }
                confirmBtn.disabled = true;
                confirmBtn.textContent = 'Saving...';
                try {
                    const res = await fetch('/api/safety/acknowledge', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${token}`
                        },
                        body: JSON.stringify({ accepted: true })
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.success) {
                        errEl.textContent = data.message || 'Could not record acknowledgement.';
                        errEl.style.display = 'block';
                        return;
                    }
                    try {
                        const stored = JSON.parse(localStorage.getItem('user') || '{}');
                        localStorage.setItem('user', JSON.stringify({ ...stored, safetyAcknowledged: true }));
                    } catch (_e) {}
                    cleanup(true);
                } catch (_e) {
                    errEl.textContent = 'Network error. Please try again.';
                    errEl.style.display = 'block';
                } finally {
                    confirmBtn.disabled = false;
                    confirmBtn.textContent = 'Acknowledge & Continue';
                }
            };
        });
    }

    function ensureReportModalDom() {
        let modal = document.getElementById('artreva-safety-report-modal');
        if (modal) return modal;

        modal = document.createElement('div');
        modal.id = 'artreva-safety-report-modal';
        modal.className = 'artreva-modal-overlay';
        modal.style.display = 'none';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.innerHTML = `
            <div class="artreva-modal-card" style="max-width: 520px;">
                <div class="artreva-modal-header">
                    <h3>Report Account / Off-Platform Request</h3>
                    <button type="button" class="artreva-modal-close" id="safety-report-close-btn">&times;</button>
                </div>
                <form id="safety-report-form" class="artreva-modal-body">
                    <p id="safety-report-target-label" style="font-size:0.9rem;color:#2B2D42;margin-bottom:0.85rem;font-weight:600;"></p>
                    <div class="form-group" style="margin-bottom:1rem;">
                        <label for="safety-report-reason">Reason</label>
                        <select id="safety-report-reason" class="form-select" required>
                            <option value="external_payment_request">Requested payment outside Artreva</option>
                            <option value="off_platform_move">Pressured to move to WhatsApp / Instagram / external platform</option>
                            <option value="bypass_escrow">Attempted to avoid Artreva's Paystack payment process</option>
                            <option value="suspicious_fraudulent_activity">Suspicious or fraudulent activity</option>
                            <option value="other">Other safety concern</option>
                        </select>
                    </div>
                    <div class="form-group" style="margin-bottom:1rem;">
                        <label for="safety-report-desc">Details for Artreva Admin</label>
                        <textarea id="safety-report-desc" rows="4" class="form-input" placeholder="Describe what happened (minimum 10 characters)..." minlength="10" required></textarea>
                    </div>
                    <div id="safety-report-feedback" style="display:none;font-size:0.86rem;margin-bottom:0.85rem;font-weight:600;"></div>
                    <div class="artreva-modal-footer">
                        <button type="button" class="btn-sm btn-outline" id="safety-report-cancel-btn">Cancel</button>
                        <button type="submit" class="btn-sm" style="background:#DC2626;" id="safety-report-submit-btn">Submit Report</button>
                    </div>
                </form>
            </div>
        `;
        document.body.appendChild(modal);
        return modal;
    }

    function openReportModal({ reportedUserId = '', reportedArtistId = '', reportedName = 'Account', orderId = '', token = '', onSubmitted = null }) {
        const modal = ensureReportModalDom();
        const form = document.getElementById('safety-report-form');
        const label = document.getElementById('safety-report-target-label');
        const reasonEl = document.getElementById('safety-report-reason');
        const descEl = document.getElementById('safety-report-desc');
        const fbEl = document.getElementById('safety-report-feedback');
        const closeBtn = document.getElementById('safety-report-close-btn');
        const cancelBtn = document.getElementById('safety-report-cancel-btn');
        const submitBtn = document.getElementById('safety-report-submit-btn');

        label.textContent = `Reporting: ${reportedName}`;
        reasonEl.value = 'external_payment_request';
        descEl.value = '';
        fbEl.style.display = 'none';
        modal.style.display = 'flex';

        const close = () => {
            modal.style.display = 'none';
        };
        closeBtn.onclick = close;
        cancelBtn.onclick = close;
        modal.onclick = (e) => {
            if (e.target === modal) close();
        };

        form.onsubmit = async (e) => {
            e.preventDefault();
            const authToken = token || localStorage.getItem('token');
            if (!authToken) {
                fbEl.style.color = '#991B1B';
                fbEl.textContent = 'Please sign in to submit a safety report.';
                fbEl.style.display = 'block';
                return;
            }
            submitBtn.disabled = true;
            submitBtn.textContent = 'Submitting...';
            fbEl.style.display = 'none';

            try {
                const res = await fetch('/api/safety/reports', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${authToken}`
                    },
                    body: JSON.stringify({
                        reportedUserId: reportedUserId || undefined,
                        reportedArtistId: reportedArtistId || undefined,
                        orderId: orderId || undefined,
                        reasonCategory: reasonEl.value,
                        description: descEl.value.trim()
                    })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    fbEl.style.color = '#991B1B';
                    fbEl.textContent = data.message || 'Unable to submit report.';
                    fbEl.style.display = 'block';
                    return;
                }
                close();
                if (typeof onSubmitted === 'function') {
                    onSubmitted(data.report);
                }
            } catch (_err) {
                fbEl.style.color = '#991B1B';
                fbEl.textContent = 'Unable to connect to server.';
                fbEl.style.display = 'block';
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Submit Report';
            }
        };
    }

    window.ArtrevaSafety = {
        POLICY_VERSION,
        EXTERNAL_REMINDER,
        SAFETY_POINTS,
        detectOffPlatformSolicitation,
        renderSafetyNoticeMarkup,
        ensurePolicyAcknowledged,
        openReportModal
    };
})();
