// Orders Page JavaScript (Paystack Checkout, Quotation Acceptance, Delivery Confirmation & Disputes)
let currentOrdersList = [];
let currentFilterStatus = 'all';
let activeDisputeOrderId = null;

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

function handleOrderAuthFailure(res, data) {
    if (res && (res.status === 401 || res.status === 403)) {
        redirectToSignin(data?.message || 'Your session expired. Please sign in again.');
        return true;
    }
    return false;
}

document.addEventListener('DOMContentLoaded', async () => {
    const token = getCleanToken();
    if (!token) {
        redirectToSignin();
        return;
    }

    const safetyEl = document.getElementById('orders-safety-notice');
    if (safetyEl && window.ArtrevaSafety) {
        safetyEl.innerHTML = window.ArtrevaSafety.renderSafetyNoticeMarkup(true);
    }

    try {
        const meRes = await fetch('/api/auth/me', {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (meRes.status === 401 || meRes.status === 403) {
            const errData = await meRes.json().catch(() => ({}));
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            if (errData.message) sessionStorage.setItem('authNotice', errData.message);
            window.location.replace('signin.html');
            return;
        }
        if (meRes.ok) {
            const meData = await meRes.json();
            if (meData.success && meData.user) {
                localStorage.setItem('user', JSON.stringify(meData.user));
            }
        }
    } catch (_err) {}

    initDisputeModal();
    initOrderImageModal();

    const params = new URLSearchParams(window.location.search);
    const payRef = params.get('paymentRef') || params.get('reference') || params.get('trxref');
    if (payRef) {
        await verifyReturnedPaystackPayment(payRef, token);
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('paymentRef');
        cleanUrl.searchParams.delete('reference');
        cleanUrl.searchParams.delete('trxref');
        window.history.replaceState({}, '', cleanUrl.pathname + cleanUrl.search);
    }

    const tabButtons = document.querySelectorAll('.tab-btn');
    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            tabButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentFilterStatus = btn.getAttribute('data-status') || 'all';
            loadOrders(currentFilterStatus);
        });
    });

    await loadOrders('all');
});

async function verifyReturnedPaystackPayment(reference, token) {
    try {
        showOrdersBanner(`Verifying Paystack payment (${reference})...`, false);
        const res = await fetch(`/api/payments/verify/${encodeURIComponent(reference)}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
            showOrdersBanner(data.message || 'Paystack payment confirmed!', false);
        } else {
            showOrdersBanner(data.message || 'Payment verification did not complete.', true);
        }
    } catch (_err) {
        showOrdersBanner('Unable to verify Paystack payment right now. Refresh to check status.', true);
    }
}

function formatNaira(amount) {
    return `₦${Math.max(0, Math.round(Number(amount) || 0)).toLocaleString()}`;
}

function getStageBadge(fin, orderStatus) {
    if (fin?.disputeStatus === 'open') {
        return { text: 'Disputed — Earnings On Hold', cls: 'disputed' };
    }
    if (fin?.settlementStatus === 'refunded' || fin?.escrowStatus === 'refunded') {
        return { text: 'Refunded via Paystack', cls: 'released' };
    }
    if (fin?.settlementStatus === 'eligible_for_payout' || fin?.escrowStatus === 'released') {
        return { text: 'Completed & Earnings Cleared', cls: 'released' };
    }
    if (fin?.delivery?.deliveredAt) {
        return { text: 'Completed & Delivered — Confirm Receipt', cls: 'waiting' };
    }
    if (fin?.paymentStatus === 'confirmed') {
        return { text: 'Paid via Paystack (Work in Progress)', cls: 'confirmed' };
    }
    if (fin?.paymentStatus === 'pending') {
        return { text: 'Paystack Checkout Initiated — Awaiting Confirmation', cls: 'waiting' };
    }
    if (fin?.quotation?.status === 'accepted') {
        return { text: 'Quotation Accepted — Full Payment Required', cls: 'waiting' };
    }
    if (fin?.quotation?.status === 'quoted') {
        return { text: 'Official Quotation Received', cls: 'waiting' };
    }
    if (orderStatus === 'declined') {
        return { text: 'Declined by Artist', cls: 'disputed' };
    }
    return { text: 'Awaiting Artist Quotation', cls: '' };
}

async function loadOrders(status = 'all') {
    const token = getCleanToken();
    const ordersContainer = document.getElementById('orders-container');
    const emptyState = document.getElementById('empty-orders');
    if (!token) {
        redirectToSignin();
        return;
    }

    try {
        const res = await fetch(`/api/commissions/my?status=${encodeURIComponent(status)}&_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (handleOrderAuthFailure(res, data)) return;
        const orders = res.ok && data.success && Array.isArray(data.commissions) ? data.commissions : [];
        currentOrdersList = orders;

        if (orders.length === 0) {
            ordersContainer.innerHTML = '';
            emptyState.style.display = 'flex';
            return;
        }

        emptyState.style.display = 'none';
        ordersContainer.innerHTML = orders.map(o => {
            const fin = o.financial || {};
            const stage = getStageBadge(fin, o.status);
            const quotedAmt = Number(fin.agreedPriceNgn || fin.quotation?.amountNgn || 0);
            const isPaid = fin.paymentStatus === 'confirmed';
            const isReleased =
                fin.settlementStatus === 'eligible_for_payout' ||
                fin.escrowStatus === 'released' ||
                fin.settlementStatus === 'refunded' ||
                fin.escrowStatus === 'refunded';
            const isDisputed = fin.disputeStatus === 'open';
            const hasQuote = Boolean(fin.quotation && fin.quotation.amountNgn);
            const quoteAccepted = fin.quotation?.status === 'accepted';
            const isDelivered = Boolean(fin.delivery?.deliveredAt);
            const customerConfirmed = Boolean(fin.customerConfirmedAt);

            let escrowDetailsHtml = '';
            if (!hasQuote) {
                escrowDetailsHtml = `
                    <div class="escrow-order-box">
                        <div class="escrow-order-row">
                            <span>Quotation Status</span>
                            <span class="escrow-stage-pill">${escapeHtml(stage.text)}</span>
                        </div>
                        <p style="font-size:0.84rem;color:#4B5563;margin:0;">
                            No payment is due yet. Once ${escapeHtml(o.artist_name || 'the artist')} sends an official quotation, you can accept it and pay the full agreed artwork price through Paystack Checkout.
                        </p>
                    </div>
                `;
            } else {
                escrowDetailsHtml = `
                    <div class="escrow-order-box">
                        <div class="escrow-order-row">
                            <strong>Payment &amp; Quotation Details</strong>
                            <span class="escrow-stage-pill ${stage.cls}">${escapeHtml(stage.text)}</span>
                        </div>
                        <div class="escrow-order-row">
                            <span>Agreed Full Artwork Price</span>
                            <strong>${formatNaira(quotedAmt)}</strong>
                        </div>
                        <div class="escrow-order-row">
                            <span>Quotation Ref · Turnaround</span>
                            <span>${escapeHtml(fin.quotation.reference || '—')} · ${escapeHtml(fin.quotation.turnaround || '—')}</span>
                        </div>
                        ${fin.quotation.scopeNotes ? `<div style="font-size:0.84rem;color:#374151;">Scope: ${escapeHtml(fin.quotation.scopeNotes)}</div>` : ''}
                        ${fin.paymentReference ? `<div class="escrow-order-row"><span>Paystack Ref</span><span>${escapeHtml(fin.paymentReference)}</span></div>` : ''}
                        ${isDelivered ? `
                            <div class="order-delivery-proof-box">
                                <div style="font-size:0.84rem;color:#065F46;font-weight:600;">Delivery Note: ${escapeHtml(fin.delivery.deliveryNote || 'Completed and delivered')}</div>
                                ${sanitizeSafeUrl(fin.delivery.proofUrl, true) ? `
                                    <button type="button" class="order-delivery-proof-btn" data-img-url="${escapeHtml(sanitizeSafeUrl(fin.delivery.proofUrl, true))}" data-img-title="${escapeHtml(`Delivered Artwork from ${o.artist_name || 'Artist'}`)}">
                                        <img src="${escapeHtml(sanitizeSafeUrl(fin.delivery.proofUrl, true))}" alt="Delivered artwork photo" class="order-delivery-proof-img">
                                        <span>Delivered item image · Click to inspect</span>
                                    </button>
                                ` : ''}
                            </div>
                        ` : ''}
                        ${!isPaid ? `<div style="font-size:0.82rem;color:#92400E;">Full upfront payment required via Paystack Checkout. Partial payments are not permitted.</div>` : ''}
                    </div>
                `;
            }

            let actionsHtml = '';
            if (hasQuote && fin.quotation.status === 'quoted' && !isPaid) {
                actionsHtml += `<button type="button" class="btn-card-primary accept-quote-btn" data-order-id="${escapeHtml(o.id)}">Accept Quotation (${formatNaira(quotedAmt)})</button>`;
            }
            if (hasQuote && quoteAccepted && !isPaid) {
                actionsHtml += `<button type="button" class="btn-card-primary pay-escrow-btn" data-order-id="${escapeHtml(o.id)}">Pay with Paystack (${formatNaira(quotedAmt)})</button>`;
            }
            if (isPaid && isDelivered && !customerConfirmed && !isDisputed && !isReleased) {
                actionsHtml += `<button type="button" class="btn-card-primary confirm-delivery-btn" style="background:#15803D;" data-order-id="${escapeHtml(o.id)}">Confirm Receipt &amp; Satisfaction</button>`;
            }
            if (isPaid && !isDisputed && !isReleased) {
                actionsHtml += `<button type="button" class="btn-card-secondary open-dispute-btn" style="border-color:#FCA5A5;color:#991B1B;" data-order-id="${escapeHtml(o.id)}">Raise Dispute</button>`;
            }
            actionsHtml += `<a href="messages.html?to=${encodeURIComponent(o.artist_user_id || o.artist_id)}" class="btn-card-secondary" style="text-decoration:none;">Message Artist</a>`;
            actionsHtml += `<button type="button" class="btn-card-secondary report-order-artist-btn" style="border-color:#FCA5A5;color:#991B1B;" data-artist-user="${escapeHtml(o.artist_user_id || '')}" data-artist-id="${escapeHtml(o.artist_id || '')}" data-artist-name="${escapeHtml(o.artist_name || 'Artist')}" data-order-id="${escapeHtml(o.id)}">Report</button>`;

            return `
                <div class="order-card" id="order-card-${escapeHtml(o.id)}">
                    <div class="order-card-header">
                        <strong>${escapeHtml(o.artist_name || 'Artist')} · ${escapeHtml(o.size)}</strong>
                        <span class="status-badge ${escapeHtml(o.status)}">${escapeHtml(o.status)}</span>
                    </div>
                    <p style="font-size: 0.9rem; color: var(--text-gray); margin-bottom: 0.4rem;">
                        Proposed Budget: ${escapeHtml(o.budget)} · Needed by: ${escapeHtml(o.deadline)}
                    </p>
                    ${o.notes ? `<p style="font-size: 0.88rem; color: #374151; margin-bottom: 0.45rem;">${escapeHtml(o.notes)}</p>` : ''}
                    ${sanitizeSafeUrl(o.reference_photo_url, true) ? `<img src="${escapeHtml(sanitizeSafeUrl(o.reference_photo_url, true))}" alt="Reference" style="max-width: 140px; border-radius: 8px; margin: 0.4rem 0; display: block;">` : ''}
                    ${escrowDetailsHtml}
                    <div style="margin-top:0.85rem;display:flex;gap:0.6rem;flex-wrap:wrap;align-items:center;">
                        ${actionsHtml}
                    </div>
                </div>
            `;
        }).join('');

        bindOrderActions();

        const targetOrder = new URLSearchParams(window.location.search).get('order');
        if (targetOrder) {
            const el = document.getElementById(`order-card-${targetOrder}`);
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    } catch (error) {
        console.error('Load orders error:', error);
        ordersContainer.innerHTML = '';
        emptyState.style.display = 'flex';
    }
}

function bindOrderActions() {
    const ordersContainer = document.getElementById('orders-container');
    if (!ordersContainer) return;

    ordersContainer.querySelectorAll('.accept-quote-btn').forEach(btn => {
        btn.addEventListener('click', () => handleAcceptQuotation(btn.getAttribute('data-order-id'), btn));
    });

    ordersContainer.querySelectorAll('.pay-escrow-btn').forEach(btn => {
        btn.addEventListener('click', () => handleEscrowCheckout(btn.getAttribute('data-order-id'), btn));
    });

    ordersContainer.querySelectorAll('.confirm-delivery-btn').forEach(btn => {
        btn.addEventListener('click', () => handleConfirmDelivery(btn.getAttribute('data-order-id'), btn));
    });

    ordersContainer.querySelectorAll('.open-dispute-btn').forEach(btn => {
        btn.addEventListener('click', () => openDisputeModal(btn.getAttribute('data-order-id')));
    });

    ordersContainer.querySelectorAll('.order-delivery-proof-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            openOrderImageModal(btn.getAttribute('data-img-url'), btn.getAttribute('data-img-title'));
        });
    });

    ordersContainer.querySelectorAll('.report-order-artist-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!window.ArtrevaSafety) return;
            window.ArtrevaSafety.openReportModal({
                reportedUserId: btn.getAttribute('data-artist-user') || '',
                reportedArtistId: btn.getAttribute('data-artist-id') || '',
                reportedName: btn.getAttribute('data-artist-name') || 'Artist',
                orderId: btn.getAttribute('data-order-id') || '',
                token: getCleanToken(),
                onSubmitted: () => showOrdersBanner('Safety report submitted to Artreva Admin.', false)
            });
        });
    });
}

function initOrderImageModal() {
    const modal = document.getElementById('orderImageModal');
    const closeBtn = document.getElementById('close-order-image-modal');
    if (!modal) return;
    const closeModal = () => {
        modal.style.display = 'none';
    };
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });
}

function openOrderImageModal(url, title = 'Artwork Preview') {
    const safeUrl = sanitizeSafeUrl(url, true);
    const modal = document.getElementById('orderImageModal');
    const imgEl = document.getElementById('order-image-modal-img');
    const titleEl = document.getElementById('order-image-modal-title');
    if (!safeUrl || !modal || !imgEl) return;
    imgEl.src = safeUrl;
    if (titleEl) titleEl.textContent = title || 'Artwork Preview';
    modal.style.display = 'flex';
}

async function handleAcceptQuotation(orderId, btn) {
    if (!orderId) return;
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return;
    }
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Accepting...';

    try {
        const res = await fetch(`/api/commissions/${encodeURIComponent(orderId)}/accept-quote`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            }
        });
        const data = await res.json().catch(() => ({}));
        if (handleOrderAuthFailure(res, data)) return;
        if (!res.ok || !data.success) {
            showOrdersBanner(data.message || 'Unable to accept quotation.', true);
            btn.disabled = false;
            btn.textContent = orig;
            return;
        }
        showOrdersBanner(data.message || 'Quotation accepted! Proceed to pay the full agreed price via Paystack Checkout.', false);
        await loadOrders(currentFilterStatus);
    } catch (_err) {
        showOrdersBanner('Unable to connect to server.', true);
        btn.disabled = false;
        btn.textContent = orig;
    }
}

async function handleEscrowCheckout(orderId, btn) {
    if (!orderId) return;
    const order = currentOrdersList.find(o => o.id === orderId);
    const amountNgn = Number(order?.financial?.agreedPriceNgn || order?.financial?.quotation?.amountNgn || 0);
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return;
    }
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Redirecting to Paystack...';

    try {
        const res = await fetch('/api/payments/checkout', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ orderId, amountNgn })
        });
        const data = await res.json().catch(() => ({}));
        if (handleOrderAuthFailure(res, data)) return;
        if (!res.ok || !data.success) {
            showOrdersBanner(data.message || 'Paystack Checkout is not configured yet.', true);
            btn.disabled = false;
            btn.textContent = orig;
            return;
        }

        if (data.checkoutUrl) {
            window.location.href = data.checkoutUrl;
            return;
        }

        showOrdersBanner(data.message || `Paystack checkout initialized (Ref: ${data.paymentReference}).`, false);
        await loadOrders(currentFilterStatus);
    } catch (_err) {
        showOrdersBanner('Unable to connect to server.', true);
        btn.disabled = false;
        btn.textContent = orig;
    }
}

async function handleConfirmDelivery(orderId, btn) {
    if (!orderId) return;
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return;
    }
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Confirming...';

    try {
        const res = await fetch(`/api/commissions/${encodeURIComponent(orderId)}/confirm-delivery`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            }
        });
        const data = await res.json().catch(() => ({}));
        if (handleOrderAuthFailure(res, data)) return;
        if (!res.ok || (!data.success && res.status !== 202)) {
            showOrdersBanner(data.message || 'Unable to confirm satisfaction.', true);
            btn.disabled = false;
            btn.textContent = orig;
            return;
        }
        showOrdersBanner(data.message || 'Receipt & satisfaction confirmed! Artist net earnings are now eligible for payout.', false);
        await loadOrders(currentFilterStatus);
    } catch (_err) {
        showOrdersBanner('Unable to connect to server.', true);
        btn.disabled = false;
        btn.textContent = orig;
    }
}

function initDisputeModal() {
    const modal = document.getElementById('disputeModal');
    const closeBtn = document.getElementById('close-dispute-modal');
    const cancelBtn = document.getElementById('cancel-dispute-modal');
    const form = document.getElementById('dispute-form');
    if (!modal || !form) return;

    const closeModal = () => {
        modal.style.display = 'none';
        activeDisputeOrderId = null;
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeDisputeOrderId) return;
        const reason = document.getElementById('dispute-reason')?.value.trim() || '';
        const submitBtn = document.getElementById('submit-dispute-btn');
        const token = getCleanToken();
        if (!token) {
            redirectToSignin('Please sign in again.');
            return;
        }

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Submitting Dispute...';
        }

        try {
            const res = await fetch(`/api/commissions/${encodeURIComponent(activeDisputeOrderId)}/dispute`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ reason })
            });
            const data = await res.json().catch(() => ({}));
            if (handleOrderAuthFailure(res, data)) return;
            if (!res.ok || !data.success) {
                showOrdersBanner(data.message || 'Unable to open dispute.', true);
                return;
            }
            closeModal();
            showOrdersBanner(data.message || 'Dispute opened. Pending earnings remain on hold until admin resolution.', false);
            await loadOrders(currentFilterStatus);
        } catch (_err) {
            showOrdersBanner('Unable to connect to server.', true);
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Submit Dispute';
            }
        }
    });
}

function openDisputeModal(orderId) {
    const order = currentOrdersList.find(o => o.id === orderId);
    const modal = document.getElementById('disputeModal');
    const summaryEl = document.getElementById('dispute-order-summary');
    const reasonEl = document.getElementById('dispute-reason');
    if (!order || !modal) return;

    activeDisputeOrderId = order.id;
    const agreedAmt = Number(order.financial?.agreedPriceNgn || order.agreed_price || 0);
    if (summaryEl) {
        summaryEl.textContent = `Order with ${order.artist_name || 'Artist'} (${order.size}) · Paid Amount: ${formatNaira(agreedAmt)}`;
    }
    if (reasonEl) reasonEl.value = '';
    modal.style.display = 'flex';
}

function showOrdersBanner(msg, isError) {
    const banner = document.getElementById('orders-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.className = `inline-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
    banner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function sanitizeSafeUrl(raw, allowDataImage = false) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (allowDataImage && /^data:image\/(jpeg|jpg|png|gif|webp);base64,[a-z0-9+/=]+$/i.test(val)) {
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
