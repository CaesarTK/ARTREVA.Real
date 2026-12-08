// Orders Page JavaScript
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

    const tabButtons = document.querySelectorAll('.tab-btn');
    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            tabButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const status = btn.getAttribute('data-status');
            loadOrders(status);
        });
    });

    loadOrders('all');
});

async function loadOrders(status = 'all') {
    const token = localStorage.getItem('token');
    const ordersContainer = document.getElementById('orders-container');
    const emptyState = document.getElementById('empty-orders');

    try {
        const res = await fetch(`/api/commissions/my?status=${encodeURIComponent(status)}`, {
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

        if (orders.length === 0) {
            ordersContainer.innerHTML = '';
            emptyState.style.display = 'flex';
            return;
        }

        emptyState.style.display = 'none';
        ordersContainer.innerHTML = orders.map(o => `
            <div class="order-card">
                <div class="order-card-header">
                    <strong>${escapeHtml(o.artist_name || 'Artist')} · ${escapeHtml(o.size)}</strong>
                    <span class="status-badge ${escapeHtml(o.status)}">${escapeHtml(o.status)}</span>
                </div>
                <p style="font-size: 0.92rem; color: var(--text-gray); margin-bottom: 0.4rem;">
                    Budget: ${escapeHtml(o.budget)} · Needed by: ${escapeHtml(o.deadline)}
                </p>
                ${o.reference_photo_url ? `<img src="${escapeHtml(o.reference_photo_url)}" alt="Reference" style="max-width: 140px; border-radius: 8px; margin-top: 0.4rem;">` : ''}
            </div>
        `).join('');
    } catch (error) {
        console.error('Load orders error:', error);
        ordersContainer.innerHTML = '';
        emptyState.style.display = 'flex';
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
