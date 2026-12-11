// Admin Finances, Escrow, Withdrawals, Disputes & Off-Platform Safety JavaScript
const API_URL = '/api';

let financeData = null;
let safetyData = null;
let activeTab = 'payments';
let activeDisputeId = null;
let activeReportId = null;

function getAdminToken() {
    const raw = localStorage.getItem('adminToken');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function redirectToAdminSignin() {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminLoggedIn');
    window.location.href = 'admin-signin.html';
}

function showFinanceBanner(msg, isError = false) {
    const banner = document.getElementById('admin-finance-banner');
    if (!banner) return;
    banner.className = `admin-feedback-banner visible ${isError ? 'error' : 'success'}`;
    banner.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="admin-feedback-close" onclick="this.parentElement.classList.remove('visible')">&times;</button>`;
}

document.addEventListener('DOMContentLoaded', async () => {
    const token = getAdminToken();
    if (!token || localStorage.getItem('adminLoggedIn') !== 'true') {
        redirectToAdminSignin();
        return;
    }

    const urlTab = new URLSearchParams(window.location.search).get('tab');
    if (urlTab) {
        activeTab = urlTab;
    }

    document.querySelectorAll('[data-fin-tab]').forEach(btn => {
        const tabName = btn.getAttribute('data-fin-tab');
        btn.classList.toggle('active', tabName === activeTab);
        btn.addEventListener('click', () => {
            activeTab = tabName;
            document.querySelectorAll('[data-fin-tab]').forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-fin-tab') === activeTab);
            });
            renderActiveTab();
        });
    });

    const refreshBtn = document.getElementById('refresh-finances-btn');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', loadAllFinanceAndSafety);
    }

    initCommissionForm();
    initDisputeModal();
    initSafetyModal();
    initLogoutModal();

    await loadAllFinanceAndSafety();
});

async function loadAllFinanceAndSafety() {
    const token = getAdminToken();
    if (!token) return redirectToAdminSignin();

    try {
        const [finRes, safRes] = await Promise.all([
            fetch(`${API_URL}/admin/finances/overview?_t=${Date.now()}`, {
                headers: { 'Authorization': `Bearer ${token}` },
                cache: 'no-store'
            }),
            fetch(`${API_URL}/admin/safety/reports?_t=${Date.now()}`, {
                headers: { 'Authorization': `Bearer ${token}` },
                cache: 'no-store'
            })
        ]);

        if (finRes.status === 401 || finRes.status === 403 || safRes.status === 401 || safRes.status === 403) {
            redirectToAdminSignin();
            return;
        }

        financeData = await finRes.json().catch(() => ({}));
        safetyData = await safRes.json().catch(() => ({}));

        renderOverviewSummary();
        renderActiveTab();
    } catch (err) {
        console.error('Error loading finances:', err);
        showFinanceBanner('Unable to load financial and safety data.', true);
    }
}

function renderOverviewSummary() {
    const summary = financeData?.summary || {};
    const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };

    setText('fin-gross-payments', `₦${Number(summary.totalGrossPaymentsNgn || 0).toLocaleString()}`);
    setText('fin-escrow-held', `₦${Number(summary.totalHeldInEscrowNgn || 0).toLocaleString()}`);
    setText('fin-pending-earnings', `₦${Number(summary.totalPendingArtistEarningsNgn || 0).toLocaleString()}`);
    setText('fin-available-balances', `₦${Number(summary.totalAvailableArtistBalancesNgn || 0).toLocaleString()}`);
    setText('fin-commissions', `₦${Number(summary.totalArtrevaCommissionsNgn || 0).toLocaleString()}`);
    setText('fin-released-net', `₦${Number(summary.totalReleasedNetToArtistsNgn || 0).toLocaleString()}`);
    setText('fin-withdrawn-sub', `Withdrawn: ₦${Number(summary.totalWithdrawnNgn || 0).toLocaleString()}`);
    setText('fin-open-disputes', String(summary.openDisputesCount || 0));

    const reports = Array.isArray(safetyData?.reports) ? safetyData.reports : [];
    const openReports = reports.filter(r => r.status === 'pending_review' || r.status === 'investigating').length;
    setText('fin-open-reports', String(openReports));
    setText('fin-acks-sub', `${Number(safetyData?.acknowledgementsCount || 0)} policy acknowledgements (v${safetyData?.policyVersion || '2026-04-v1'})`);

    const rateInput = document.getElementById('commission-rate-input');
    if (rateInput && financeData?.settings?.commissionRatePercent !== undefined) {
        rateInput.value = String(financeData.settings.commissionRatePercent);
    }

    const providerBox = document.getElementById('admin-provider-status-box');
    const provider = financeData?.providerStatus;
    if (providerBox && provider) {
        if (provider.configured) {
            providerBox.className = 'finance-provider-box ready';
            providerBox.innerHTML = `<strong>Connected:</strong> ${escapeHtml(provider.providerName)} · Webhooks &amp; escrow release API active.`;
        } else {
            const missing = Array.isArray(provider.missingEnvVars) && provider.missingEnvVars.length
                ? provider.missingEnvVars.join(', ')
                : 'ESCROW_PROVIDER_BASE_URL, ESCROW_PROVIDER_SECRET_KEY, ESCROW_WEBHOOK_SECRET';
            providerBox.className = 'finance-provider-box';
            providerBox.innerHTML = `<strong>Not Yet Configured:</strong> Select an escrow provider and set server env vars (<code>${escapeHtml(missing)}</code>). Live money checkout, bank verification, and payouts remain safely paused until configured.`;
        }
    }
}

function renderActiveTab() {
    const container = document.getElementById('finance-tab-content');
    if (!container) return;

    if (activeTab === 'payments') renderPaymentsTab(container);
    else if (activeTab === 'escrows') renderEscrowsTab(container);
    else if (activeTab === 'wallets') renderWalletsTab(container);
    else if (activeTab === 'withdrawals') renderWithdrawalsTab(container);
    else if (activeTab === 'disputes') renderDisputesTab(container);
    else if (activeTab === 'safety') renderSafetyTab(container);
    else if (activeTab === 'audit') renderAuditTab(container);
}

function renderPaymentsTab(container) {
    const payments = financeData?.payments || [];
    if (payments.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No customer payments recorded yet.</p></div>`;
        return;
    }
    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Customer</th>
                        <th>Artist</th>
                        <th>Order ID</th>
                        <th>Amount (Full Upfront)</th>
                        <th>Provider</th>
                        <th>Status</th>
                        <th>Date</th>
                    </tr>
                </thead>
                <tbody>
                    ${payments.map(p => `
                        <tr>
                            <td><strong>${escapeHtml(p.reference)}</strong></td>
                            <td>${escapeHtml(p.clientName || p.clientId)}</td>
                            <td>${escapeHtml(p.artistName || p.artistId)}</td>
                            <td><code>${escapeHtml(p.orderId)}</code></td>
                            <td><strong>₦${Number(p.amountNgn || 0).toLocaleString()}</strong></td>
                            <td>${escapeHtml(p.providerName || 'Escrow')}</td>
                            <td><span class="status-badge ${p.status === 'confirmed' ? 'active' : 'pending'}">${escapeHtml(p.status)}</span></td>
                            <td>${escapeHtml(p.createdAt ? new Date(p.createdAt).toLocaleString() : '')}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function renderEscrowsTab(container) {
    const escrows = financeData?.escrows || [];
    const orders = financeData?.orders || [];
    const orderById = new Map(orders.map(o => [String(o.id), o]));

    if (escrows.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No escrow records yet.</p></div>`;
        return;
    }
    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Escrow Ref</th>
                        <th>Order</th>
                        <th>Gross Held</th>
                        <th>Artreva Commission</th>
                        <th>Artist Net</th>
                        <th>Customer Confirmed</th>
                        <th>Status</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${escrows.map(e => {
                        const ord = orderById.get(String(e.orderId));
                        const customerConfirmed = Boolean(ord?.financial?.customerConfirmedAt);
                        const canRelease = customerConfirmed && e.status === 'held';
                        return `
                            <tr>
                                <td><strong>${escapeHtml(e.reference)}</strong></td>
                                <td><code>${escapeHtml(e.orderId)}</code></td>
                                <td><strong>₦${Number(e.grossAmountNgn || 0).toLocaleString()}</strong></td>
                                <td>₦${Number(e.commissionAmountNgn || 0).toLocaleString()}${e.commissionRatePercent != null ? ` (${e.commissionRatePercent}%)` : ''}</td>
                                <td>₦${Number(e.artistNetAmountNgn || 0).toLocaleString()}</td>
                                <td>${customerConfirmed ? 'Yes' : 'Waiting'}</td>
                                <td><span class="status-badge ${e.status === 'released' ? 'active' : e.status === 'on_hold_dispute' ? 'suspended' : 'pending'}">${escapeHtml(e.status)}</span></td>
                                <td>
                                    ${canRelease ? `<button type="button" class="btn-view" onclick="adminInitiateRelease('${escapeHtml(e.orderId)}')">Initiate Release</button>` : '—'}
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function renderWalletsTab(container) {
    const wallets = financeData?.wallets || [];
    if (wallets.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No artist wallets provisioned yet. Wallets are automatically created when artists are approved.</p></div>`;
        return;
    }
    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Artist</th>
                        <th>Pending Earnings</th>
                        <th>Available Balance</th>
                        <th>In Payout Queue</th>
                        <th>Total Net Earnings</th>
                        <th>Total Withdrawn</th>
                        <th>Bank Verification</th>
                    </tr>
                </thead>
                <tbody>
                    ${wallets.map(w => `
                        <tr>
                            <td><strong>${escapeHtml(w.artistName || w.artistId)}</strong></td>
                            <td>₦${Number(w.pendingEarnings || 0).toLocaleString()}</td>
                            <td><strong style="color:#059669;">₦${Number(w.availableBalance || 0).toLocaleString()}</strong></td>
                            <td>₦${Number(w.pendingWithdrawalBalance || 0).toLocaleString()}</td>
                            <td>₦${Number(w.totalEarnings || 0).toLocaleString()}</td>
                            <td>₦${Number(w.totalWithdrawn || 0).toLocaleString()}</td>
                            <td>
                                <span class="status-badge ${w.bankVerificationStatus === 'Verified' ? 'active' : 'pending'}">${escapeHtml(w.bankVerificationStatus || 'Not Added')}</span>
                                ${w.bankAccount?.bankName ? `<div style="font-size:0.78rem;color:var(--text-gray);margin-top:0.2rem;">${escapeHtml(w.bankAccount.bankName)} · ****${escapeHtml(String(w.bankAccount.accountNumber || '').slice(-4))}</div>` : ''}
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function renderWithdrawalsTab(container) {
    const withdrawals = financeData?.withdrawals || [];
    if (withdrawals.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No artist withdrawal requests recorded yet.</p></div>`;
        return;
    }
    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Artist</th>
                        <th>Bank Destination</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Requested At</th>
                    </tr>
                </thead>
                <tbody>
                    ${withdrawals.map(w => `
                        <tr>
                            <td><strong>${escapeHtml(w.reference)}</strong></td>
                            <td>${escapeHtml(w.artistName || w.artistId)}</td>
                            <td>${escapeHtml(w.bankAccount?.bankName || '')} (${escapeHtml(w.bankAccount?.accountNumberMasked || '')})</td>
                            <td><strong>₦${Number(w.amountNgn || 0).toLocaleString()}</strong></td>
                            <td><span class="status-badge ${w.status === 'Successful' ? 'active' : w.status === 'Failed' ? 'suspended' : 'pending'}">${escapeHtml(w.status)}</span>${w.failureReason ? `<div style="font-size:0.78rem;color:#991B1B;">${escapeHtml(w.failureReason)}</div>` : ''}</td>
                            <td>${escapeHtml(w.createdAt ? new Date(w.createdAt).toLocaleString() : '')}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function renderDisputesTab(container) {
    const disputes = financeData?.disputes || [];
    if (disputes.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No payment disputes raised.</p></div>`;
        return;
    }
    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Order / Parties</th>
                        <th>Amount</th>
                        <th>Reason</th>
                        <th>Status</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${disputes.map(d => `
                        <tr>
                            <td><strong>${escapeHtml(d.reference)}</strong></td>
                            <td>
                                Order: <code>${escapeHtml(d.orderId)}</code><br>
                                <span style="font-size:0.82rem;color:var(--text-gray);">Client: ${escapeHtml(d.clientName || d.clientId)} · Artist: ${escapeHtml(d.artistName || d.artistId)}</span><br>
                                <span style="font-size:0.78rem;color:var(--text-gray);">Opened by: ${escapeHtml(d.openedByRole)}</span>
                            </td>
                            <td><strong>₦${Number(d.amountNgn || 0).toLocaleString()}</strong></td>
                            <td>${escapeHtml(d.reason)}${d.resolutionNotes ? `<div style="font-size:0.8rem;color:#065F46;margin-top:0.3rem;">Resolution: ${escapeHtml(d.resolution)} — ${escapeHtml(d.resolutionNotes)}</div>` : ''}</td>
                            <td><span class="status-badge ${d.status === 'open' ? 'suspended' : 'active'}">${escapeHtml(d.status)}</span></td>
                            <td>
                                ${d.status === 'open' ? `<button type="button" class="btn-view" onclick="openDisputeModal('${escapeHtml(d.id)}', '${escapeHtml(d.reference)}')">Resolve</button>` : 'Finalized'}
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function renderSafetyTab(container) {
    const reports = safetyData?.reports || [];
    const flags = safetyData?.policyFlags || [];

    container.innerHTML = `
        <div class="finance-panel-card" style="margin-bottom:1.25rem;">
            <h3>User Reports — Off-Platform Solicitation &amp; Fraud Prevention</h3>
            ${reports.length === 0 ? `<p style="color:var(--text-gray);font-size:0.9rem;">No account safety reports submitted yet.</p>` : `
                <div class="finance-table-wrap" style="margin-top:0.75rem;">
                    <table class="finance-table">
                        <thead>
                            <tr>
                                <th>Ref</th>
                                <th>Reporter</th>
                                <th>Reported Account</th>
                                <th>Reason</th>
                                <th>Details</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${reports.map(r => `
                                <tr>
                                    <td><strong>${escapeHtml(r.reference)}</strong></td>
                                    <td>${escapeHtml(r.reporterName || r.reporterUserId)}</td>
                                    <td><strong>${escapeHtml(r.reportedUserName || r.reportedUserId)}</strong><br><span style="font-size:0.78rem;color:var(--text-gray);">${escapeHtml(r.reportedUserRole || '')}</span></td>
                                    <td>${escapeHtml(String(r.reasonCategory || '').replace(/_/g, ' '))}</td>
                                    <td>${escapeHtml(r.description)}${r.adminNotes ? `<div style="font-size:0.78rem;color:#1E40AF;margin-top:0.25rem;">Admin: ${escapeHtml(r.adminNotes)}</div>` : ''}</td>
                                    <td><span class="status-badge ${r.status === 'action_taken' ? 'suspended' : r.status === 'pending_review' ? 'pending' : 'active'}">${escapeHtml(r.status)}</span></td>
                                    <td>
                                        <button type="button" class="btn-view" onclick="openSafetyReviewModal('${escapeHtml(r.id)}', '${escapeHtml(r.reference)}', '${escapeHtml(r.reportedUserName || 'Account')}')">Review</button>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `}
        </div>

        <div class="finance-panel-card">
            <h3>Automatic Off-Platform Contact Detection Log</h3>
            <p style="font-size:0.84rem;color:var(--text-gray);margin-bottom:0.75rem;">Messages or commission notes flagged automatically for containing external phone numbers, social handles, WhatsApp/Instagram references, or direct transfer requests.</p>
            ${flags.length === 0 ? `<p style="color:var(--text-gray);font-size:0.9rem;">No off-platform contact attempts flagged yet.</p>` : `
                <div class="finance-table-wrap">
                    <table class="finance-table">
                        <thead>
                            <tr>
                                <th>Timestamp</th>
                                <th>Actor ID</th>
                                <th>Role</th>
                                <th>Detected Categories</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${flags.map(f => `
                                <tr>
                                    <td>${escapeHtml(f.createdAt ? new Date(f.createdAt).toLocaleString() : '')}</td>
                                    <td><code>${escapeHtml(f.actorId)}</code></td>
                                    <td>${escapeHtml(f.actorRole)}</td>
                                    <td>${escapeHtml((f.details?.matchedCategories || []).join(', '))}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            `}
        </div>
    `;
}

function renderAuditTab(container) {
    const logs = financeData?.auditLogs || [];
    if (logs.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No audit events recorded yet.</p></div>`;
        return;
    }
    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Timestamp</th>
                        <th>Action</th>
                        <th>Actor</th>
                        <th>Order / Ref</th>
                        <th>Amount</th>
                        <th>Details</th>
                    </tr>
                </thead>
                <tbody>
                    ${logs.map(l => `
                        <tr>
                            <td>${escapeHtml(l.createdAt ? new Date(l.createdAt).toLocaleString() : '')}</td>
                            <td><strong>${escapeHtml(l.action)}</strong></td>
                            <td>${escapeHtml(l.actorRole || '')}: <code>${escapeHtml(l.actorId || '')}</code></td>
                            <td>${l.reference ? `<strong>${escapeHtml(l.reference)}</strong> ` : ''}${l.orderId ? `<code>${escapeHtml(l.orderId)}</code>` : ''}</td>
                            <td>${l.amountNgn != null ? `₦${Number(l.amountNgn).toLocaleString()}` : '—'}</td>
                            <td><code style="font-size:0.78rem;">${escapeHtml(JSON.stringify(l.details || {}))}</code></td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

window.adminInitiateRelease = async function (orderId) {
    const token = getAdminToken();
    if (!token) return redirectToAdminSignin();
    try {
        const res = await fetch(`${API_URL}/admin/finances/escrow/${encodeURIComponent(orderId)}/release-request`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showFinanceBanner(data.message || 'Unable to initiate escrow release.', true);
            return;
        }
        showFinanceBanner(data.message || 'Escrow release initiated.');
        await loadAllFinanceAndSafety();
    } catch (_err) {
        showFinanceBanner('Unable to contact server.', true);
    }
};

function initCommissionForm() {
    const form = document.getElementById('commission-rate-form');
    if (!form) return;
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const token = getAdminToken();
        const rate = Number(document.getElementById('commission-rate-input').value);
        try {
            const res = await fetch(`${API_URL}/admin/finances/commission`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ commissionRatePercent: rate })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showFinanceBanner(data.message || 'Failed to update commission rate.', true);
                return;
            }
            showFinanceBanner(data.message || 'Commission rate updated.');
            await loadAllFinanceAndSafety();
        } catch (_err) {
            showFinanceBanner('Unable to update commission rate.', true);
        }
    });
}

window.openDisputeModal = function (id, ref) {
    activeDisputeId = id;
    const modal = document.getElementById('resolveDisputeModal');
    const summary = document.getElementById('resolve-dispute-summary');
    const notes = document.getElementById('resolve-dispute-notes');
    if (summary) summary.textContent = `Resolving dispute ${ref}. Funds stay locked until resolved and confirmed by the escrow provider.`;
    if (notes) notes.value = '';
    if (modal) modal.classList.add('open');
};

function initDisputeModal() {
    const modal = document.getElementById('resolveDisputeModal');
    const cancelBtn = document.getElementById('cancel-resolve-dispute');
    const form = document.getElementById('resolve-dispute-form');
    if (!modal || !form) return;

    const close = () => {
        activeDisputeId = null;
        modal.classList.remove('open');
    };
    if (cancelBtn) cancelBtn.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeDisputeId) return;
        const token = getAdminToken();
        const resolution = document.getElementById('resolve-dispute-action').value;
        const resolutionNotes = document.getElementById('resolve-dispute-notes').value.trim();
        const btn = document.getElementById('submit-resolve-dispute');
        if (btn) btn.disabled = true;

        try {
            const res = await fetch(`${API_URL}/admin/finances/disputes/${encodeURIComponent(activeDisputeId)}/resolve`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ resolution, resolutionNotes })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showFinanceBanner(data.message || 'Unable to resolve dispute.', true);
                return;
            }
            close();
            showFinanceBanner(data.message || 'Dispute resolved.');
            await loadAllFinanceAndSafety();
        } catch (_err) {
            showFinanceBanner('Unable to contact server.', true);
        } finally {
            if (btn) btn.disabled = false;
        }
    });
}

window.openSafetyReviewModal = function (id, ref, accountName) {
    activeReportId = id;
    const modal = document.getElementById('reviewSafetyModal');
    const summary = document.getElementById('review-safety-summary');
    const notes = document.getElementById('review-safety-notes');
    if (summary) summary.textContent = `Report ${ref} against ${accountName}. Review evidence and optionally issue a warning or suspend the account.`;
    if (notes) notes.value = '';
    if (modal) modal.classList.add('open');
};

function initSafetyModal() {
    const modal = document.getElementById('reviewSafetyModal');
    const cancelBtn = document.getElementById('cancel-review-safety');
    const form = document.getElementById('review-safety-form');
    if (!modal || !form) return;

    const close = () => {
        activeReportId = null;
        modal.classList.remove('open');
    };
    if (cancelBtn) cancelBtn.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeReportId) return;
        const token = getAdminToken();
        const status = document.getElementById('review-safety-status').value;
        const actionTaken = document.getElementById('review-safety-action').value;
        const adminNotes = document.getElementById('review-safety-notes').value.trim();
        const btn = document.getElementById('submit-review-safety');
        if (btn) btn.disabled = true;

        try {
            const res = await fetch(`${API_URL}/admin/safety/reports/${encodeURIComponent(activeReportId)}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ status, actionTaken: actionTaken || undefined, adminNotes })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showFinanceBanner(data.message || 'Unable to save report review.', true);
                return;
            }
            close();
            showFinanceBanner('Safety report review recorded.');
            await loadAllFinanceAndSafety();
        } catch (_err) {
            showFinanceBanner('Unable to contact server.', true);
        } finally {
            if (btn) btn.disabled = false;
        }
    });
}

function initLogoutModal() {
    const profileBtn = document.querySelector('.admin-profile');
    const modal = document.getElementById('adminLogoutModal');
    const cancelBtn = document.getElementById('cancel-admin-logout');
    const confirmBtn = document.getElementById('confirm-admin-logout');

    if (profileBtn && modal) {
        profileBtn.addEventListener('click', () => {
            modal.style.display = 'flex';
        });
    }
    if (cancelBtn && modal) {
        cancelBtn.addEventListener('click', () => {
            modal.style.display = 'none';
        });
    }
    if (confirmBtn) {
        confirmBtn.addEventListener('click', () => {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
        });
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
