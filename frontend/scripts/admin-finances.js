// Admin Finances, Escrow, Withdrawals, Disputes & Off-Platform Safety JavaScript
const API_URL = '/api';

let financeData = null;
let safetyData = null;
let activeTab = 'payments';
let activeDisputeId = null;
let activeReportId = null;
let activeWithdrawalAction = null;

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
    banner.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="admin-feedback-close">&times;</button>`;
    const closeBtn = banner.querySelector('.admin-feedback-close');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => banner.classList.remove('visible'));
    }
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
    initWithdrawalActionModal();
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
            const modeText = provider.mode === 'test' ? 'Test Mode (sk_test_)' : 'Live Mode (sk_live_)';
            providerBox.className = 'finance-provider-box ready';
            providerBox.innerHTML = `<strong>Connected:</strong> Paystack (${escapeHtml(modeText)}) · Checkout, Bank Verification, Transfer Recipients, Webhooks &amp; Transfers active.`;
        } else {
            const missing = Array.isArray(provider.missingEnvVars) && provider.missingEnvVars.length
                ? provider.missingEnvVars.join(', ')
                : 'PAYSTACK_SECRET_KEY';
            providerBox.className = 'finance-provider-box';
            providerBox.innerHTML = `<strong>Not Yet Configured:</strong> Set server env var (<code>${escapeHtml(missing)}</code>). Live Paystack checkout, bank verification, and transfers stay paused until configured.`;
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
                        <th>Paystack Ref</th>
                        <th>Customer</th>
                        <th>Artist</th>
                        <th>Order ID</th>
                        <th>Amount (Full)</th>
                        <th>Provider</th>
                        <th>Status</th>
                        <th>Date</th>
                    </tr>
                </thead>
                <tbody>
                    ${payments.map(p => `
                        <tr>
                            <td><strong>${escapeHtml(p.reference)}</strong>${p.paystackTransactionId ? `<div style="font-size:0.76rem;color:var(--text-gray);">TX #${escapeHtml(String(p.paystackTransactionId))}</div>` : ''}</td>
                            <td>${escapeHtml(p.clientName || p.clientId)}</td>
                            <td>${escapeHtml(p.artistName || p.artistId)}</td>
                            <td><code>${escapeHtml(p.orderId)}</code></td>
                            <td><strong>₦${Number(p.amountNgn || 0).toLocaleString()}</strong></td>
                            <td>${escapeHtml(p.providerName || 'Paystack')}${p.paystackChannel ? ` (${escapeHtml(p.paystackChannel)})` : ''}</td>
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
    const settlements = financeData?.settlements || financeData?.escrows || [];
    const orders = financeData?.orders || [];
    const orderById = new Map(orders.map(o => [String(o.id), o]));

    if (settlements.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No order settlement records yet.</p></div>`;
        return;
    }
    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Settlement Ref</th>
                        <th>Paystack Ref</th>
                        <th>Order</th>
                        <th>Gross Paid</th>
                        <th>Artreva Commission</th>
                        <th>Artist Net</th>
                        <th>Customer Confirmed</th>
                        <th>Status</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${settlements.map(e => {
                        const ord = orderById.get(String(e.orderId));
                        const customerConfirmed = Boolean(ord?.financial?.customerConfirmedAt);
                        const isFinal = e.status === 'eligible_for_payout' || e.status === 'released' || e.status === 'refunded';
                        const canRelease = customerConfirmed && !isFinal && e.status !== 'on_hold_dispute';
                        return `
                            <tr>
                                <td><strong>${escapeHtml(e.reference)}</strong></td>
                                <td><code>${escapeHtml(e.paymentReference || '—')}</code></td>
                                <td><code>${escapeHtml(e.orderId)}</code></td>
                                <td><strong>₦${Number(e.grossAmountNgn || 0).toLocaleString()}</strong></td>
                                <td>₦${Number(e.commissionAmountNgn || 0).toLocaleString()}${e.commissionRatePercent != null ? ` (${e.commissionRatePercent}%)` : ''}</td>
                                <td>₦${Number(e.artistNetAmountNgn || 0).toLocaleString()}</td>
                                <td>${customerConfirmed ? 'Yes' : 'Waiting'}</td>
                                <td><span class="status-badge ${(e.status === 'eligible_for_payout' || e.status === 'released') ? 'active' : e.status === 'on_hold_dispute' ? 'suspended' : 'pending'}">${escapeHtml(e.status)}</span></td>
                                <td>
                                    ${canRelease ? `<button type="button" class="btn-view js-release-settlement" data-order-id="${escapeHtml(e.orderId)}">Clear Earnings</button>` : '—'}
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div>
    `;
    container.querySelectorAll('.js-release-settlement').forEach(btn => {
        btn.addEventListener('click', () => {
            window.adminInitiateRelease(btn.getAttribute('data-order-id') || '');
        });
    });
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
                        <th>Verified Bank Details</th>
                        <th>Paystack Recipient</th>
                    </tr>
                </thead>
                <tbody>
                    ${wallets.map(w => {
                        const b = w.bankAccount || {};
                        const acctDisplay = b.accountNumber || b.accountNumberMasked || (b.accountLast4 ? `******${b.accountLast4}` : '');
                        const isSavedOrVerified = w.bankVerificationStatus === 'Verified' || w.bankVerificationStatus === 'Saved';
                        return `
                            <tr>
                                <td><strong>${escapeHtml(w.artistName || w.artistId)}</strong></td>
                                <td>₦${Number(w.pendingEarnings || 0).toLocaleString()}</td>
                                <td><strong style="color:#059669;">₦${Number(w.availableBalance || 0).toLocaleString()}</strong></td>
                                <td>₦${Number(w.pendingWithdrawalBalance || 0).toLocaleString()}</td>
                                <td>₦${Number(w.totalEarnings || 0).toLocaleString()}</td>
                                <td>₦${Number(w.totalWithdrawn || 0).toLocaleString()}</td>
                                <td>
                                    <span class="status-badge ${isSavedOrVerified ? 'active' : 'pending'}">${escapeHtml(w.bankVerificationStatus || 'Not Set')}</span>
                                    ${b.bankName ? `<div style="font-size:0.78rem;color:var(--text-gray);margin-top:0.2rem;">${escapeHtml(b.bankName)} · ${escapeHtml(acctDisplay)}</div>` : ''}
                                    ${b.accountName ? `<div style="font-size:0.76rem;color:var(--navy);">${escapeHtml(b.accountName)}</div>` : ''}
                                    ${b.routingDetails ? `<div style="font-size:0.74rem;color:var(--text-gray);">${escapeHtml(b.routingDetails)}</div>` : ''}
                                </td>
                                <td>
                                    ${b.recipientCode ? `<code>${escapeHtml(b.recipientCode)}</code>` : '<span style="color:var(--text-gray);font-size:0.8rem;">Direct Payout Queue</span>'}
                                    ${(b.verifiedAt || b.savedAt) ? `<div style="font-size:0.74rem;color:var(--text-gray);margin-top:0.2rem;">${escapeHtml(new Date(b.verifiedAt || b.savedAt).toLocaleDateString())}</div>` : ''}
                                </td>
                            </tr>
                        `;
                    }).join('')}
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
                        <th>Withdrawal Ref</th>
                        <th>Artist</th>
                        <th>Bank Destination</th>
                        <th>Payout Route / Transfer</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Dates</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${withdrawals.map(w => {
                        const isPendingOrProcessing = w.status === 'Pending' || w.status === 'Processing';
                        const hasTransferCode = Boolean(w.transferCode);
                        const acctDisplay = w.bankAccount?.accountNumber || w.bankAccount?.accountNumberMasked || '';
                        return `
                            <tr>
                                <td><strong>${escapeHtml(w.reference)}</strong></td>
                                <td>${escapeHtml(w.artistName || w.artistId)}</td>
                                <td>
                                    ${escapeHtml(w.bankAccount?.bankName || '')}<br>
                                    <span style="font-size:0.78rem;color:var(--text-gray);">${escapeHtml(acctDisplay)} · ${escapeHtml(w.bankAccount?.accountName || '')}</span>
                                    ${w.bankAccount?.routingDetails ? `<div style="font-size:0.74rem;color:var(--text-gray);">${escapeHtml(w.bankAccount.routingDetails)}</div>` : ''}
                                </td>
                                <td>
                                    ${w.payoutChannel === 'direct_payout_queue' ? '<span style="font-size:0.8rem;color:var(--navy);font-weight:600;">Direct Payout Queue</span>' : (w.recipientCode ? `<code>${escapeHtml(w.recipientCode)}</code>` : '—')}
                                    ${w.transferCode ? `<div style="font-size:0.75rem;color:var(--text-gray);margin-top:0.2rem;">${escapeHtml(w.transferCode)}</div>` : ''}
                                    ${w.payoutReference ? `<div style="font-size:0.75rem;color:#065F46;margin-top:0.2rem;">Ref: ${escapeHtml(w.payoutReference)}</div>` : ''}
                                </td>
                                <td><strong>₦${Number(w.amountNgn || 0).toLocaleString()}</strong></td>
                                <td><span class="status-badge ${w.status === 'Successful' ? 'active' : w.status === 'Failed' ? 'suspended' : 'pending'}">${escapeHtml(w.status)}</span>${w.failureReason ? `<div style="font-size:0.78rem;color:#991B1B;margin-top:0.2rem;">${escapeHtml(w.failureReason)}</div>` : ''}</td>
                                <td style="font-size:0.8rem;">
                                    Req: ${escapeHtml(w.createdAt ? new Date(w.createdAt).toLocaleString() : '—')}
                                    ${w.completedAt ? `<div style="color:var(--text-gray);">Done: ${escapeHtml(new Date(w.completedAt).toLocaleString())}</div>` : ''}
                                </td>
                                <td>
                                    ${isPendingOrProcessing ? `
                                        <div style="display:flex;flex-direction:column;gap:0.35rem;align-items:flex-start;">
                                            <button type="button" class="btn-view js-complete-withdrawal" data-withdrawal-ref="${escapeHtml(w.reference)}" data-withdrawal-amount="${Number(w.amountNgn || 0)}" data-artist-name="${escapeHtml(w.artistName || 'Artist')}">Mark Paid</button>
                                            <button type="button" class="btn-view js-reject-withdrawal" data-withdrawal-ref="${escapeHtml(w.reference)}" data-withdrawal-amount="${Number(w.amountNgn || 0)}" data-artist-name="${escapeHtml(w.artistName || 'Artist')}" style="border-color:#FCA5A5;color:#991B1B;">Refund to Wallet</button>
                                            ${hasTransferCode ? `<button type="button" class="btn-view js-verify-withdrawal" data-withdrawal-ref="${escapeHtml(w.reference)}">Verify Status</button>` : ''}
                                        </div>
                                    ` : '—'}
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div>
    `;
    container.querySelectorAll('.js-verify-withdrawal').forEach(btn => {
        btn.addEventListener('click', () => {
            window.adminVerifyWithdrawalStatus(btn.getAttribute('data-withdrawal-ref') || '');
        });
    });
    container.querySelectorAll('.js-complete-withdrawal').forEach(btn => {
        btn.addEventListener('click', () => {
            window.openWithdrawalActionModal(
                'complete',
                btn.getAttribute('data-withdrawal-ref') || '',
                btn.getAttribute('data-withdrawal-amount') || '0',
                btn.getAttribute('data-artist-name') || 'Artist'
            );
        });
    });
    container.querySelectorAll('.js-reject-withdrawal').forEach(btn => {
        btn.addEventListener('click', () => {
            window.openWithdrawalActionModal(
                'reject',
                btn.getAttribute('data-withdrawal-ref') || '',
                btn.getAttribute('data-withdrawal-amount') || '0',
                btn.getAttribute('data-artist-name') || 'Artist'
            );
        });
    });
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
                                ${d.status === 'open' ? `<button type="button" class="btn-view js-resolve-dispute" data-dispute-id="${escapeHtml(d.id)}" data-dispute-ref="${escapeHtml(d.reference)}">Resolve</button>` : 'Finalized'}
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
    container.querySelectorAll('.js-resolve-dispute').forEach(btn => {
        btn.addEventListener('click', () => {
            window.openDisputeModal(btn.getAttribute('data-dispute-id') || '', btn.getAttribute('data-dispute-ref') || '');
        });
    });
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
                                        <button type="button" class="btn-view js-review-safety" data-report-id="${escapeHtml(r.id)}" data-report-ref="${escapeHtml(r.reference)}" data-reported-name="${escapeHtml(r.reportedUserName || 'Account')}">Review</button>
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
    container.querySelectorAll('.js-review-safety').forEach(btn => {
        btn.addEventListener('click', () => {
            window.openSafetyReviewModal(
                btn.getAttribute('data-report-id') || '',
                btn.getAttribute('data-report-ref') || '',
                btn.getAttribute('data-reported-name') || 'Account'
            );
        });
    });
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
        const res = await fetch(`${API_URL}/admin/finances/settlements/${encodeURIComponent(orderId)}/release`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showFinanceBanner(data.message || 'Unable to clear order earnings.', true);
            return;
        }
        showFinanceBanner(data.message || 'Order earnings cleared to artist Available Balance.');
        await loadAllFinanceAndSafety();
    } catch (_err) {
        showFinanceBanner('Unable to contact server.', true);
    }
};

window.adminVerifyWithdrawalStatus = async function (withdrawalRef) {
    const token = getAdminToken();
    if (!token) return redirectToAdminSignin();
    try {
        const res = await fetch(`${API_URL}/admin/finances/withdrawals/${encodeURIComponent(withdrawalRef)}/verify`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showFinanceBanner(data.message || 'Unable to verify Paystack transfer status.', true);
            return;
        }
        showFinanceBanner(data.message || 'Paystack transfer status verified.');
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
        if (!token) return redirectToAdminSignin();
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
            if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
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
    if (summary) summary.textContent = `Resolving dispute ${ref}. Earnings stay paused until you approve release to the artist or process a Paystack refund.`;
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
        if (!token) return redirectToAdminSignin();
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
            if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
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
        if (!token) return redirectToAdminSignin();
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
            if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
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

window.openWithdrawalActionModal = function (actionType, ref, amountNgn, artistName) {
    activeWithdrawalAction = { actionType, ref };
    const modal = document.getElementById('withdrawalActionModal');
    const titleEl = document.getElementById('withdrawal-action-title');
    const summaryEl = document.getElementById('withdrawal-action-summary');
    const labelEl = document.getElementById('withdrawal-action-note-label');
    const noteEl = document.getElementById('withdrawal-action-note');
    const submitBtn = document.getElementById('submit-withdrawal-action');
    const formattedAmount = `₦${Number(amountNgn || 0).toLocaleString()}`;

    if (actionType === 'complete') {
        if (titleEl) titleEl.textContent = 'Mark Withdrawal as Paid';
        if (summaryEl) summaryEl.textContent = `Confirm that ${formattedAmount} (${ref}) has been sent to ${artistName}. This updates their Total Withdrawn.`;
        if (labelEl) labelEl.textContent = 'Payout / Bank Transfer Reference (Optional)';
        if (noteEl) {
            noteEl.placeholder = 'e.g. NIP-20261211-0042';
            noteEl.value = '';
        }
        if (submitBtn) submitBtn.textContent = 'Mark Paid';
    } else {
        if (titleEl) titleEl.textContent = 'Return Withdrawal to Wallet';
        if (summaryEl) summaryEl.textContent = `Return ${formattedAmount} (${ref}) back to ${artistName}'s Available Balance.`;
        if (labelEl) labelEl.textContent = 'Reason for Returning Funds (Optional)';
        if (noteEl) {
            noteEl.placeholder = 'e.g. Requested by artist / incorrect account number';
            noteEl.value = '';
        }
        if (submitBtn) submitBtn.textContent = 'Refund to Wallet';
    }

    if (modal) modal.classList.add('open');
};

function initWithdrawalActionModal() {
    const modal = document.getElementById('withdrawalActionModal');
    const cancelBtn = document.getElementById('cancel-withdrawal-action');
    const form = document.getElementById('withdrawal-action-form');
    if (!modal || !form) return;

    const close = () => {
        activeWithdrawalAction = null;
        modal.classList.remove('open');
    };
    if (cancelBtn) cancelBtn.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeWithdrawalAction) return;
        const token = getAdminToken();
        if (!token) return redirectToAdminSignin();
        const { actionType, ref } = activeWithdrawalAction;
        const noteVal = String(document.getElementById('withdrawal-action-note')?.value || '').trim();
        const btn = document.getElementById('submit-withdrawal-action');
        if (btn) btn.disabled = true;

        try {
            const endpoint = actionType === 'complete'
                ? `${API_URL}/admin/finances/withdrawals/${encodeURIComponent(ref)}/complete`
                : `${API_URL}/admin/finances/withdrawals/${encodeURIComponent(ref)}/reject`;
            const body = actionType === 'complete'
                ? { payoutReference: noteVal }
                : { reason: noteVal };
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(body)
            });
            if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showFinanceBanner(data.message || 'Unable to process withdrawal action.', true);
                return;
            }
            close();
            showFinanceBanner(data.message || 'Withdrawal updated.');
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
