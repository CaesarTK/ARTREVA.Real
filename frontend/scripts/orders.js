// Orders Page JavaScript (with approval-first part payment flow)
let currentOrdersList = [];
let currentFilterStatus = 'all';
let activePayOrderId = null;

document.addEventListener('DOMContentLoaded', async () => {
    const rawToken = localStorage.getItem('token');
    const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';
    if (!token) {
        localStorage.removeItem('token');
        window.location.href = 'signin.html';
        return;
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

    initPartPaymentModal();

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

    const payParam = new URLSearchParams(window.location.search).get('pay');
    if (payParam) {
        openPartPaymentModal(payParam);
    }
});

function formatNaira(amount) {
    return `₦${Math.max(0, Math.round(Number(amount) || 0)).toLocaleString()}`;
}

async function loadOrders(status = 'all') {
    const token = localStorage.getItem('token');
    const ordersContainer = document.getElementById('orders-container');
    const emptyState = document.getElementById('empty-orders');

    try {
        const res = await fetch(`/api/commissions/my?status=${encodeURIComponent(status)}&_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.status === 401 || res.status === 403) {
            const errData = await res.json().catch(() => ({}));
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            if (errData.message) sessionStorage.setItem('authNotice', errData.message);
            window.location.replace('signin.html');
            return;
        }
        const data = await res.json();
        const orders = data.success && Array.isArray(data.commissions) ? data.commissions : [];
        currentOrdersList = orders;

        if (orders.length === 0) {
            ordersContainer.innerHTML = '';
            emptyState.style.display = 'flex';
            return;
        }

        emptyState.style.display = 'none';
        ordersContainer.innerHTML = orders.map(o => {
            const isApprovedUnpaid = o.status === 'accepted' && o.payment_status === 'unpaid';
            const isPartPaid = o.payment_status === 'partial' || o.payment_status === 'paid';
            const totalAmt = o.agreed_price || o.total_amount || 0;
            const partAmt = o.part_payment_amount || Math.round(totalAmt * 0.3);
            const balanceAmt = o.balance_amount ?? Math.max(0, totalAmt - partAmt);

            const statusLabel = o.status === 'pending'
                ? 'Pending Artist Review'
                : isApprovedUnpaid
                    ? 'Approved — Part Payment Due'
                    : (o.status === 'accepted' && isPartPaid)
                        ? 'Part Paid — Ready to Start'
                        : o.status;

            let paymentBlock = '';
            if (o.status === 'pending') {
                paymentBlock = `
                    <div class="comm-policy-pill">
                        No part payment applies yet. Waiting for ${escapeHtml(o.artist_name || 'the artist')} to inspect your reference and approve.
                    </div>
                `;
            } else if (isApprovedUnpaid) {
                paymentBlock = `
                    <div class="comm-approved-notice-card">
                        <strong>Your commissioned work has been approved</strong>
                        <p>Make part payment of <strong>${formatNaira(partAmt)}</strong> for work to commence.</p>
                        ${totalAmt > 0 ? `<div class="comm-breakdown-line">Agreed Total: ${formatNaira(totalAmt)} · Part Payment (30%): ${formatNaira(partAmt)} · Balance Later: ${formatNaira(balanceAmt)}</div>` : ''}
                        <div style="margin-top:0.65rem;display:flex;gap:0.6rem;flex-wrap:wrap;">
                            <button type="button" class="btn-card-primary pay-part-btn" data-order-id="${escapeHtml(o.id)}">Make Part Payment (${formatNaira(partAmt)})</button>
                            <a href="messages.html?to=${encodeURIComponent(o.artist_user_id || o.artist_id)}" class="btn-card-secondary" style="text-decoration:none;">Message Artist</a>
                        </div>
                    </div>
                `;
            } else if (isPartPaid) {
                paymentBlock = `
                    <div class="comm-policy-pill paid">
                        Part payment of <strong>${formatNaira(partAmt)}</strong> completed${o.status === 'accepted' ? ' — work can now commence!' : ''} · Balance due on completion: <strong>${formatNaira(balanceAmt)}</strong>
                    </div>
                `;
            }

            return `
                <div class="order-card">
                    <div class="order-card-header">
                        <strong>${escapeHtml(o.artist_name || 'Artist')} · ${escapeHtml(o.size)}</strong>
                        <span class="status-badge ${escapeHtml(o.status)}">${escapeHtml(statusLabel)}</span>
                    </div>
                    <p style="font-size: 0.92rem; color: var(--text-gray); margin-bottom: 0.4rem;">
                        Budget: ${escapeHtml(o.budget)} · Needed by: ${escapeHtml(o.deadline)}
                    </p>
                    ${o.notes ? `<p style="font-size: 0.88rem; color: #374151; margin-bottom: 0.45rem;">${escapeHtml(o.notes)}</p>` : ''}
                    ${o.reference_photo_url ? `<img src="${escapeHtml(o.reference_photo_url)}" alt="Reference" style="max-width: 140px; border-radius: 8px; margin: 0.4rem 0; display: block;">` : ''}
                    ${paymentBlock}
                </div>
            `;
        }).join('');

        ordersContainer.querySelectorAll('.pay-part-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const oid = btn.getAttribute('data-order-id');
                if (oid) openPartPaymentModal(oid);
            });
        });
    } catch (error) {
        console.error('Load orders error:', error);
        ordersContainer.innerHTML = '';
        emptyState.style.display = 'flex';
    }
}

function initPartPaymentModal() {
    const modal = document.getElementById('partPaymentModal');
    const closeBtn = document.getElementById('close-part-pay-modal');
    const cancelBtn = document.getElementById('cancel-part-pay-modal');
    const form = document.getElementById('part-payment-form');

    if (!modal || !form) return;
    const closeModal = () => {
        modal.style.display = 'none';
        activePayOrderId = null;
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activePayOrderId) return;
        const token = localStorage.getItem('token');
        const method = document.getElementById('part-pay-method')?.value || 'Escrow Bank Transfer';
        const submitBtn = document.getElementById('confirm-part-pay-btn');

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Confirming payment...';
        }

        try {
            const res = await fetch(`/api/commissions/${encodeURIComponent(activePayOrderId)}/pay-part`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ paymentMethod: method })
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                showOrdersBanner(data.message || 'Unable to process part payment.', true);
                return;
            }
            closeModal();
            showOrdersBanner(data.message || 'Part payment completed! Work can now commence.', false);
            await loadOrders(currentFilterStatus);
            const topBar = document.getElementById('client-commission-approved-bar');
            if (topBar) topBar.style.display = 'none';
        } catch (_err) {
            showOrdersBanner('Unable to connect to server.', true);
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Make Part Payment';
            }
        }
    });
}

function openPartPaymentModal(orderId) {
    const order = currentOrdersList.find(o => o.id === orderId);
    const modal = document.getElementById('partPaymentModal');
    const summaryEl = document.getElementById('part-pay-summary');
    const confirmBtn = document.getElementById('confirm-part-pay-btn');
    if (!order || !modal || order.status !== 'accepted' || order.payment_status !== 'unpaid') return;

    activePayOrderId = order.id;
    const totalAmt = order.agreed_price || order.total_amount || 0;
    const partAmt = order.part_payment_amount || Math.round(totalAmt * 0.3);
    const balanceAmt = order.balance_amount ?? Math.max(0, totalAmt - partAmt);

    if (summaryEl) {
        summaryEl.innerHTML = `
            <div class="comm-approved-notice-card" style="margin:0;">
                <strong>Your commissioned work has been approved</strong>
                <p>Make part payment of <strong>${formatNaira(partAmt)}</strong> for work to commence.</p>
                <div class="comm-breakdown-line" style="margin-top:0.5rem;">
                    Artist: <strong>${escapeHtml(order.artist_name || 'Artist')}</strong> · Size: ${escapeHtml(order.size)}<br>
                    Agreed Total: <strong>${formatNaira(totalAmt)}</strong> · Part Payment (30%): <strong>${formatNaira(partAmt)}</strong> · Remaining Balance: <strong>${formatNaira(balanceAmt)}</strong>
                </div>
            </div>
        `;
    }
    if (confirmBtn) confirmBtn.textContent = `Pay Part Payment (${formatNaira(partAmt)})`;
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
