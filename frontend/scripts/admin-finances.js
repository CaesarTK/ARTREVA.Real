// Admin Finances, Revenue Breakdown, Escrow, Withdrawals, Disputes & Off-Platform Safety JavaScript
const API_URL = '/api';

let financeData = null;
let safetyData = null;
let activeTab = 'commission-tx';
let activeDisputeId = null;
let activeReportId = null;
let activeWithdrawalAction = null;

// Date Filter & Table Query State
let filterPeriod = 'all';
let filterStartDate = '';
let filterEndDate = '';
let tableSearchQuery = '';
let tableStatusFilter = '';
let currentPage = 1;
const PAGE_SIZE = 15;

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
    banner.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="admin-feedback-close" aria-label="Dismiss notification">&times;</button>`;
    const closeBtn = banner.querySelector('.admin-feedback-close');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => banner.classList.remove('visible'));
    }
}

function formatNgn(val) {
    return `₦${Math.round(Number(val || 0)).toLocaleString()}`;
}

function formatShortNgn(val) {
    const n = Number(val || 0);
    if (n >= 1000000) return `₦${(n / 1000000).toFixed(1)}M`;
    if (n >= 1000) return `₦${Math.round(n / 1000)}k`;
    return `₦${Math.round(n)}`;
}

function buildFinanceQueryString(extra = {}) {
    const params = new URLSearchParams();
    params.set('period', filterPeriod || 'all');
    if (filterPeriod === 'custom') {
        if (filterStartDate) params.set('startDate', filterStartDate);
        if (filterEndDate) params.set('endDate', filterEndDate);
    }
    for (const [k, v] of Object.entries(extra)) {
        if (v !== undefined && v !== null && v !== '') {
            params.set(k, String(v));
        }
    }
    return params.toString();
}

document.addEventListener('DOMContentLoaded', async () => {
    const token = getAdminToken();
    if (!token || localStorage.getItem('adminLoggedIn') !== 'true') {
        redirectToAdminSignin();
        return;
    }

    const urlParams = new URLSearchParams(window.location.search);
    const urlTab = urlParams.get('tab');
    if (urlTab) {
        activeTab = urlTab;
    }

    document.querySelectorAll('[data-fin-tab]').forEach(btn => {
        const tabName = btn.getAttribute('data-fin-tab');
        btn.classList.toggle('active', tabName === activeTab);
        btn.addEventListener('click', () => {
            activeTab = tabName;
            currentPage = 1;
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

    initDateRangeFilters();
    initExportCsv();
    initTableToolbar();
    initCommissionForm();
    initDisputeModal();
    initSafetyModal();
    initWithdrawalActionModal();
    initLogoutModal();

    await loadAllFinanceAndSafety();
});

function initDateRangeFilters() {
    const presetContainer = document.getElementById('revenue-period-presets');
    const customBox = document.getElementById('revenue-custom-range-inputs');
    const applyBtn = document.getElementById('apply-custom-range-btn');
    const startInput = document.getElementById('rev-start-date');
    const endInput = document.getElementById('rev-end-date');

    if (presetContainer) {
        presetContainer.querySelectorAll('[data-period]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const selected = btn.getAttribute('data-period') || 'all';
                filterPeriod = selected;
                currentPage = 1;
                presetContainer.querySelectorAll('[data-period]').forEach(b => {
                    b.classList.toggle('active', b.getAttribute('data-period') === selected);
                });
                if (customBox) {
                    customBox.style.display = selected === 'custom' ? 'flex' : 'none';
                }
                if (selected !== 'custom') {
                    await loadAllFinanceAndSafety();
                } else if (startInput && endInput && (startInput.value || endInput.value)) {
                    filterStartDate = startInput.value;
                    filterEndDate = endInput.value;
                    await loadAllFinanceAndSafety();
                }
            });
        });
    }

    if (applyBtn) {
        applyBtn.addEventListener('click', async () => {
            filterPeriod = 'custom';
            filterStartDate = startInput ? startInput.value : '';
            filterEndDate = endInput ? endInput.value : '';
            if (!filterStartDate && !filterEndDate) {
                showFinanceBanner('Please choose at least a start date or end date for the custom range.', true);
                return;
            }
            currentPage = 1;
            await loadAllFinanceAndSafety();
        });
    }
}

function initExportCsv() {
    const exportBtn = document.getElementById('export-csv-btn');
    const sectionSelect = document.getElementById('export-section-select');
    if (!exportBtn) return;

    exportBtn.addEventListener('click', async () => {
        const token = getAdminToken();
        if (!token) return redirectToAdminSignin();

        const section = sectionSelect ? sectionSelect.value : 'all';
        const qs = buildFinanceQueryString({ section });
        const origLabel = exportBtn.textContent;
        exportBtn.disabled = true;
        exportBtn.textContent = 'Preparing CSV...';

        try {
            const res = await fetch(`${API_URL}/admin/finances/export?${qs}`, {
                headers: { 'Authorization': `Bearer ${token}` },
                cache: 'no-store'
            });
            if (res.status === 401 || res.status === 403) {
                return redirectToAdminSignin();
            }
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                showFinanceBanner(errData.message || 'Unable to generate financial CSV report.', true);
                return;
            }

            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const stamp = new Date().toISOString().slice(0, 10);
            a.href = url;
            a.download = `artreva-financial-report-${section}-${filterPeriod}-${stamp}.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            showFinanceBanner('Financial CSV report downloaded.');
        } catch (_err) {
            showFinanceBanner('Unable to download financial CSV report.', true);
        } finally {
            exportBtn.disabled = false;
            exportBtn.textContent = origLabel;
        }
    });
}

function initTableToolbar() {
    const searchInput = document.getElementById('finance-table-search');
    const statusSelect = document.getElementById('finance-table-status');
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            tableSearchQuery = searchInput.value.trim().toLowerCase();
            currentPage = 1;
            renderActiveTab();
        });
    }
    if (statusSelect) {
        statusSelect.addEventListener('change', () => {
            tableStatusFilter = statusSelect.value;
            currentPage = 1;
            renderActiveTab();
        });
    }
}

async function loadAllFinanceAndSafety() {
    const token = getAdminToken();
    if (!token) return redirectToAdminSignin();

    const qs = buildFinanceQueryString({ _t: Date.now() });

    try {
        const [finRes, safRes] = await Promise.all([
            fetch(`${API_URL}/admin/finances/overview?${qs}`, {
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

        renderRevenueBreakdownCards();
        renderRevenueChart();
        renderOverviewSummary();
        renderActiveTab();
    } catch (err) {
        console.error('Error loading finances:', err);
        showFinanceBanner('Unable to load financial and safety data.', true);
    }
}

function renderRevenueBreakdownCards() {
    const rev = financeData?.revenueSummary || {};
    const dateFilter = financeData?.dateFilter || {};

    const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };

    const commRev = Number(rev.commissionRevenueNgn || 0);
    const commCount = Number(rev.commissionTransactionCount || 0);
    const subRev = Number(rev.subscriptionRevenueNgn || 0);
    const subCount = Number(rev.subscriptionTransactionCount || 0);
    const totalRev = commRev + subRev;

    setText('revenue-active-period-label', `Period: ${dateFilter.label || 'All Time'}`);
    setText('rev-commission-total', formatNgn(commRev));
    setText('rev-commission-tx-badge', `${commCount} transaction${commCount === 1 ? '' : 's'}`);

    setText('rev-subscription-total', formatNgn(subRev));
    setText('rev-subscription-tx-badge', `${subCount} payment${subCount === 1 ? '' : 's'}`);

    setText('rev-total-revenue', formatNgn(totalRev));

    const commBar = document.getElementById('rev-split-comm-bar');
    const subBar = document.getElementById('rev-split-sub-bar');
    const shareNote = document.getElementById('rev-total-share-note');

    if (totalRev > 0) {
        const commPct = Math.round((commRev / totalRev) * 100);
        const subPct = 100 - commPct;
        if (commBar) commBar.style.width = `${commPct}%`;
        if (subBar) subBar.style.width = `${subPct}%`;
        if (shareNote) {
            shareNote.textContent = `Commissions: ${commPct}% (${formatNgn(commRev)}) · Subscriptions: ${subPct}% (${formatNgn(subRev)}). Artist earnings & escrow excluded.`;
        }
    } else {
        if (commBar) commBar.style.width = '50%';
        if (subBar) subBar.style.width = '50%';
        if (shareNote) {
            shareNote.textContent = 'No settled commission or subscription revenue recorded in this period yet.';
        }
    }
}

function renderRevenueChart() {
    const stage = document.getElementById('revenue-analytics-chart');
    if (!stage) return;

    const rawSeries = Array.isArray(financeData?.revenueSeries) ? financeData.revenueSeries : [];
    if (rawSeries.length === 0) {
        stage.innerHTML = `<div class="empty-chart-state"><p>No confirmed Commission or Reva Pro Subscription revenue in this date range yet. Revenue appears once artwork orders are completed or Reva Pro subscriptions succeed.</p></div>`;
        return;
    }

    // Limit crowded dense series cleanly to max 20 buckets if >20
    const series = rawSeries.length > 20 ? rawSeries.slice(rawSeries.length - 20) : rawSeries;
    const maxVal = Math.max(
        1000,
        ...series.map(d => Math.max(Number(d.totalRevenueNgn || 0), Number(d.commissionRevenueNgn || 0), Number(d.subscriptionRevenueNgn || 0)))
    );

    const width = 920;
    const height = 270;
    const padLeft = 70;
    const padRight = 24;
    const padTop = 22;
    const padBottom = 42;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const yTicks = [0, 0.25, 0.5, 0.75, 1];
    const gridSvg = yTicks.map(ratio => {
        const y = padTop + plotH - ratio * plotH;
        const val = maxVal * ratio;
        return `
            <line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${width - padRight}" y2="${y.toFixed(1)}" stroke="#E6E1D8" stroke-dasharray="${ratio === 0 ? '0' : '4 4'}" stroke-width="1"/>
            <text x="${padLeft - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#686675" font-size="11" font-family="Plus Jakarta Sans, sans-serif">${escapeHtml(formatShortNgn(val))}</text>
        `;
    }).join('');

    const step = plotW / series.length;
    const barW = Math.min(20, Math.max(6, step * 0.28));

    const totalPoints = [];
    const barsAndLabels = series.map((item, idx) => {
        const cx = padLeft + idx * step + step / 2;
        const commH = (Number(item.commissionRevenueNgn || 0) / maxVal) * plotH;
        const subH = (Number(item.subscriptionRevenueNgn || 0) / maxVal) * plotH;
        const totH = (Number(item.totalRevenueNgn || 0) / maxVal) * plotH;

        const commY = padTop + plotH - commH;
        const subY = padTop + plotH - subH;
        const totY = padTop + plotH - totH;
        totalPoints.push({ x: cx, y: totY, item });

        const showLabel = series.length <= 12 || idx % Math.ceil(series.length / 10) === 0 || idx === series.length - 1;

        return `
            <g class="rev-chart-col" data-idx="${idx}">
                <rect x="${(cx - barW - 2).toFixed(1)}" y="${commY.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0, commH).toFixed(1)}" rx="4" fill="#D94F30" opacity="0.9"></rect>
                <rect x="${(cx + 2).toFixed(1)}" y="${subY.toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0, subH).toFixed(1)}" rx="4" fill="#D97706" opacity="0.9"></rect>
                ${showLabel ? `<text x="${cx.toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="#686675" font-size="11" font-family="Plus Jakarta Sans, sans-serif">${escapeHtml(item.label)}</text>` : ''}
            </g>
        `;
    }).join('');

    const polylineCoords = totalPoints.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const dotsSvg = totalPoints.map((p, idx) => `
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#191B28" stroke="#FFFFFF" stroke-width="2" class="rev-chart-dot" data-idx="${idx}"></circle>
    `).join('');

    const hitZonesSvg = series.map((item, idx) => {
        const x = padLeft + idx * step;
        return `<rect x="${x.toFixed(1)}" y="${padTop}" width="${step.toFixed(1)}" height="${plotH}" fill="transparent" class="rev-chart-hit" data-idx="${idx}" style="cursor:pointer;"></rect>`;
    }).join('');

    stage.innerHTML = `
        <div class="rev-chart-wrap">
            <svg viewBox="0 0 ${width} ${height}" class="rev-chart-svg" role="img" aria-label="Revenue trend showing Commission, Subscription, and Total Revenue">
                ${gridSvg}
                ${barsAndLabels}
                ${series.length > 1 ? `<polyline fill="none" stroke="#191B28" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${polylineCoords}"/>` : ''}
                ${dotsSvg}
                ${hitZonesSvg}
            </svg>
            <div class="rev-chart-tooltip" id="rev-chart-tooltip" style="display:none;"></div>
        </div>
    `;

    const tooltip = document.getElementById('rev-chart-tooltip');
    const wrap = stage.querySelector('.rev-chart-wrap');
    if (tooltip && wrap) {
        stage.querySelectorAll('.rev-chart-hit').forEach(hit => {
            const idx = Number(hit.getAttribute('data-idx'));
            const pt = series[idx];
            if (!pt) return;
            hit.addEventListener('mouseenter', (e) => {
                tooltip.innerHTML = `
                    <div class="rev-tt-title">${escapeHtml(pt.label)}</div>
                    <div class="rev-tt-row"><span class="legend-swatch comm"></span> Commission: <strong>${formatNgn(pt.commissionRevenueNgn)}</strong> (${Number(pt.commissionCount || 0)})</div>
                    <div class="rev-tt-row"><span class="legend-swatch sub"></span> Subscription: <strong>${formatNgn(pt.subscriptionRevenueNgn)}</strong> (${Number(pt.subscriptionCount || 0)})</div>
                    <div class="rev-tt-row rev-tt-total"><span class="legend-swatch total"></span> Total Revenue: <strong>${formatNgn(pt.totalRevenueNgn)}</strong></div>
                `;
                tooltip.style.display = 'block';
                const rect = wrap.getBoundingClientRect();
                const left = Math.min(rect.width - 230, Math.max(8, e.clientX - rect.left + 12));
                tooltip.style.left = `${left}px`;
                tooltip.style.top = '10px';
            });
            hit.addEventListener('mousemove', (e) => {
                const rect = wrap.getBoundingClientRect();
                const left = Math.min(rect.width - 230, Math.max(8, e.clientX - rect.left + 12));
                tooltip.style.left = `${left}px`;
            });
            hit.addEventListener('mouseleave', () => {
                tooltip.style.display = 'none';
            });
        });
    }
}

function renderOverviewSummary() {
    const summary = financeData?.summary || {};
    const setText = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.textContent = text;
    };

    setText('fin-gross-payments', formatNgn(summary.totalGrossPaymentsNgn || 0));
    setText('fin-escrow-held', formatNgn(summary.totalHeldInEscrowNgn || 0));
    setText('fin-pending-earnings', formatNgn(summary.totalPendingArtistEarningsNgn || 0));
    setText('fin-available-balances', formatNgn(summary.totalAvailableArtistBalancesNgn || 0));
    setText('fin-commissions', formatNgn(summary.totalArtrevaCommissionsNgn || 0));
    setText('fin-released-net', formatNgn(summary.totalReleasedNetToArtistsNgn || 0));
    setText('fin-withdrawn-sub', `Withdrawn: ${formatNgn(summary.totalWithdrawnNgn || 0)}`);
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
            providerBox.innerHTML = `<strong>Connected:</strong> Paystack (${escapeHtml(modeText)}) · Checkout, Subscriptions, Bank Verification, Transfer Recipients, Webhooks &amp; Transfers active.`;
        } else {
            const missing = Array.isArray(provider.missingEnvVars) && provider.missingEnvVars.length
                ? provider.missingEnvVars.join(', ')
                : 'PAYSTACK_SECRET_KEY';
            providerBox.className = 'finance-provider-box';
            providerBox.innerHTML = `<strong>Not Yet Configured:</strong> Set server env var (<code>${escapeHtml(missing)}</code>). Live Paystack checkout, bank verification, and transfers stay paused until configured.`;
        }
    }
}

function matchesSearchAndStatus(fields, statusValue) {
    if (tableStatusFilter) {
        const st = String(statusValue || '').toLowerCase();
        if (tableStatusFilter === 'confirmed') {
            if (!['confirmed', 'settled', 'released', 'successful', 'active', 'eligible_for_payout', 'resolved', 'verified', 'saved'].includes(st)) {
                return false;
            }
        } else if (tableStatusFilter === 'pending') {
            if (!['pending', 'processing', 'pending_review', 'investigating', 'held', 'awaiting_confirmation', 'open', 'refund requested', 'refund_requested'].includes(st)) {
                return false;
            }
        } else if (tableStatusFilter === 'failed') {
            if (!['failed', 'rejected', 'refunded', 'reversed', 'chargeback', 'abandoned', 'cancelled', 'on_hold_dispute'].includes(st)) {
                return false;
            }
        }
    }

    if (tableSearchQuery) {
        const hay = fields.map(f => String(f || '')).join(' ').toLowerCase();
        if (!hay.includes(tableSearchQuery)) return false;
    }

    return true;
}

function paginateRows(rows) {
    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const start = (currentPage - 1) * PAGE_SIZE;
    const slice = rows.slice(start, start + PAGE_SIZE);

    const countEl = document.getElementById('finance-table-count');
    if (countEl) {
        countEl.textContent = `${total} record${total === 1 ? '' : 's'}`;
    }
    return { slice, total, totalPages };
}

function renderPaginationFooter(total, totalPages) {
    if (total <= PAGE_SIZE) return '';
    return `
        <div class="finance-pagination">
            <span class="finance-page-meta">Page ${currentPage} of ${totalPages} (${total} records)</span>
            <div class="finance-page-btns">
                <button type="button" class="btn-view js-fin-page" data-page="${currentPage - 1}" ${currentPage <= 1 ? 'disabled' : ''}>Previous</button>
                <button type="button" class="btn-view js-fin-page" data-page="${currentPage + 1}" ${currentPage >= totalPages ? 'disabled' : ''}>Next</button>
            </div>
        </div>
    `;
}

function bindPaginationHandlers(container) {
    container.querySelectorAll('.js-fin-page').forEach(btn => {
        btn.addEventListener('click', () => {
            const p = Number(btn.getAttribute('data-page'));
            if (Number.isFinite(p) && p >= 1) {
                currentPage = p;
                renderActiveTab();
            }
        });
    });
}

function renderActiveTab() {
    const container = document.getElementById('finance-tab-content');
    if (!container) return;

    if (activeTab === 'commission-tx') renderCommissionTransactionsTab(container);
    else if (activeTab === 'subscription-tx') renderSubscriptionTransactionsTab(container);
    else if (activeTab === 'refunds') renderRefundsTab(container);
    else if (activeTab === 'payments') renderPaymentsTab(container);
    else if (activeTab === 'escrows') renderEscrowsTab(container);
    else if (activeTab === 'wallets') renderWalletsTab(container);
    else if (activeTab === 'withdrawals') renderWithdrawalsTab(container);
    else if (activeTab === 'disputes') renderDisputesTab(container);
    else if (activeTab === 'safety') renderSafetyTab(container);
    else if (activeTab === 'audit') renderAuditTab(container);
    else renderCommissionTransactionsTab(container);
}

function renderCommissionTransactionsTab(container) {
    const rows = (financeData?.commissionTransactions || []).filter(c =>
        matchesSearchAndStatus([c.reference, c.paymentReference, c.orderId, c.artistName, c.clientName, c.planLabel], c.status)
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No settled commission transactions match the current filter or date range.</p></div>`;
        return;
    }

    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Order</th>
                        <th>Artist &amp; Customer</th>
                        <th>Plan Rate</th>
                        <th>Order Gross</th>
                        <th>Commission Revenue</th>
                        <th>Artist Net</th>
                        <th>Status &amp; Date</th>
                    </tr>
                </thead>
                <tbody>
                    ${slice.map(c => `
                        <tr>
                            <td><strong>${escapeHtml(c.reference)}</strong>${c.paymentReference ? `<div class="fin-sub-text">Paystack: <code>${escapeHtml(c.paymentReference)}</code></div>` : ''}</td>
                            <td><code>${escapeHtml(c.orderId || '—')}</code></td>
                            <td>
                                <strong>${escapeHtml(c.artistName)}</strong>
                                <div class="fin-sub-text">Customer: ${escapeHtml(c.clientName)}</div>
                            </td>
                            <td><span class="status-badge active">${escapeHtml(c.planLabel)}</span></td>
                            <td>${formatNgn(c.grossAmountNgn)}</td>
                            <td><strong class="fin-revenue-highlight">${formatNgn(c.commissionAmountNgn)}</strong><div class="fin-sub-text">${Number(c.commissionRatePercent || 0)}% fee</div></td>
                            <td>${formatNgn(c.artistNetAmountNgn)}</td>
                            <td>
                                <span class="status-badge active">${escapeHtml(c.status)}</span>
                                <div class="fin-sub-text">${escapeHtml(c.date ? new Date(c.date).toLocaleString() : '—')}</div>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
}

function renderSubscriptionTransactionsTab(container) {
    const rows = (financeData?.subscriptionTransactions || []).filter(s =>
        matchesSearchAndStatus([s.reference, s.artistName, s.artistEmail, s.planName, s.confirmedVia], s.status)
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No Reva Pro subscription transactions match the current filter or date range.</p></div>`;
        return;
    }

    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Paystack Ref</th>
                        <th>Artist</th>
                        <th>Plan</th>
                        <th>Amount</th>
                        <th>Revenue Counted?</th>
                        <th>Period Covered</th>
                        <th>Status &amp; Channel</th>
                        <th>Date</th>
                    </tr>
                </thead>
                <tbody>
                    ${slice.map(s => {
                        const st = String(s.status || '').toLowerCase();
                        const badgeClass = st === 'confirmed' ? 'active' : (st === 'refunded' || st === 'reversed' || st === 'chargeback' || st === 'failed' ? 'suspended' : 'pending');
                        return `
                            <tr>
                                <td><strong>${escapeHtml(s.reference)}</strong>${s.paystackTransactionId ? `<div class="fin-sub-text">TX #${escapeHtml(String(s.paystackTransactionId))}</div>` : ''}</td>
                                <td><strong>${escapeHtml(s.artistName)}</strong>${s.artistEmail ? `<div class="fin-sub-text">${escapeHtml(s.artistEmail)}</div>` : ''}</td>
                                <td>${escapeHtml(s.planName)}</td>
                                <td><strong class="${s.countsAsRevenue ? 'fin-revenue-highlight' : ''}">${formatNgn(s.amountNgn)}</strong></td>
                                <td>${s.countsAsRevenue ? '<span class="status-badge active">Included</span>' : `<span class="status-badge ${badgeClass}">Excluded</span>`}</td>
                                <td class="fin-sub-text">${s.periodStart ? `${escapeHtml(new Date(s.periodStart).toLocaleDateString())} – ${escapeHtml(s.periodEnd ? new Date(s.periodEnd).toLocaleDateString() : '—')}` : '—'}</td>
                                <td>
                                    <span class="status-badge ${badgeClass}">${escapeHtml(s.status)}</span>
                                    ${s.confirmedVia ? `<div class="fin-sub-text">${escapeHtml(s.confirmedVia)}${s.paystackChannel ? ` · ${escapeHtml(s.paystackChannel)}` : ''}</div>` : ''}
                                </td>
                                <td class="fin-sub-text">${escapeHtml(s.date ? new Date(s.date).toLocaleString() : '—')}</td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
}

function renderRefundsTab(container) {
    const rows = (financeData?.refundsAndReversals || []).filter(r =>
        matchesSearchAndStatus([r.reference, r.relatedOrderId, r.partyName, r.artistName, r.transactionType], r.status)
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No refunds, reversals, or chargebacks recorded in this date range.</p></div>`;
        return;
    }

    container.innerHTML = `
        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Type</th>
                        <th>Party / Customer</th>
                        <th>Artist</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Date</th>
                    </tr>
                </thead>
                <tbody>
                    ${slice.map(r => `
                        <tr>
                            <td><strong>${escapeHtml(r.reference)}</strong>${r.relatedOrderId ? `<div class="fin-sub-text">Order: <code>${escapeHtml(r.relatedOrderId)}</code></div>` : ''}</td>
                            <td>${escapeHtml(r.transactionType)}</td>
                            <td>${escapeHtml(r.partyName)}</td>
                            <td>${escapeHtml(r.artistName)}</td>
                            <td><strong>${formatNgn(r.amountNgn)}</strong></td>
                            <td><span class="status-badge suspended">${escapeHtml(r.status)}</span></td>
                            <td class="fin-sub-text">${escapeHtml(r.date ? new Date(r.date).toLocaleString() : '—')}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
}

function renderPaymentsTab(container) {
    const base = Array.isArray(financeData?.paymentsFiltered) ? financeData.paymentsFiltered : (financeData?.payments || []);
    const rows = base.filter(p =>
        matchesSearchAndStatus([p.reference, p.clientName, p.artistName, p.orderId, p.paystackChannel], p.status)
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No customer artwork payments match the current filter or date range.</p></div>`;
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
                        <th>Gross Amount</th>
                        <th>Provider</th>
                        <th>Status</th>
                        <th>Date</th>
                    </tr>
                </thead>
                <tbody>
                    ${slice.map(p => `
                        <tr>
                            <td><strong>${escapeHtml(p.reference)}</strong>${p.paystackTransactionId ? `<div class="fin-sub-text">TX #${escapeHtml(String(p.paystackTransactionId))}</div>` : ''}</td>
                            <td>${escapeHtml(p.clientName || p.clientId)}</td>
                            <td>${escapeHtml(p.artistName || p.artistId)}</td>
                            <td><code>${escapeHtml(p.orderId)}</code></td>
                            <td><strong>${formatNgn(p.amountNgn)}</strong></td>
                            <td>${escapeHtml(p.providerName || 'Paystack')}${p.paystackChannel ? ` (${escapeHtml(p.paystackChannel)})` : ''}</td>
                            <td><span class="status-badge ${p.status === 'confirmed' ? 'active' : p.status === 'refunded' ? 'suspended' : 'pending'}">${escapeHtml(p.status)}</span></td>
                            <td class="fin-sub-text">${escapeHtml(p.createdAt ? new Date(p.createdAt).toLocaleString() : '')}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
}

function renderEscrowsTab(container) {
    const base = financeData?.settlements || financeData?.escrows || [];
    const orders = financeData?.orders || [];
    const orderById = new Map(orders.map(o => [String(o.id), o]));
    const rows = base.filter(e =>
        matchesSearchAndStatus([e.reference, e.paymentReference, e.orderId], e.status)
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No order settlement records match the current filter.</p></div>`;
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
                    ${slice.map(e => {
                        const ord = orderById.get(String(e.orderId));
                        const customerConfirmed = Boolean(ord?.financial?.customerConfirmedAt);
                        const isFinal = e.status === 'eligible_for_payout' || e.status === 'released' || e.status === 'refunded';
                        const canRelease = customerConfirmed && !isFinal && e.status !== 'on_hold_dispute';
                        return `
                            <tr>
                                <td><strong>${escapeHtml(e.reference)}</strong></td>
                                <td><code>${escapeHtml(e.paymentReference || '—')}</code></td>
                                <td><code>${escapeHtml(e.orderId)}</code></td>
                                <td><strong>${formatNgn(e.grossAmountNgn)}</strong></td>
                                <td>${formatNgn(e.commissionAmountNgn)}${e.commissionRatePercent != null ? ` (${e.commissionRatePercent}%)` : ''}</td>
                                <td>${formatNgn(e.artistNetAmountNgn)}</td>
                                <td>${customerConfirmed ? 'Yes' : 'Waiting'}</td>
                                <td><span class="status-badge ${(e.status === 'eligible_for_payout' || e.status === 'released') ? 'active' : (e.status === 'on_hold_dispute' || e.status === 'refunded') ? 'suspended' : 'pending'}">${escapeHtml(e.status)}</span></td>
                                <td>
                                    ${canRelease ? `<button type="button" class="btn-view js-release-settlement" data-order-id="${escapeHtml(e.orderId)}">Clear Earnings</button>` : '—'}
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
    container.querySelectorAll('.js-release-settlement').forEach(btn => {
        btn.addEventListener('click', () => {
            window.adminInitiateRelease(btn.getAttribute('data-order-id') || '');
        });
    });
}

function renderWalletsTab(container) {
    const base = financeData?.wallets || [];
    const rows = base.filter(w =>
        matchesSearchAndStatus([w.artistName, w.artistId, w.bankAccount?.bankName, w.bankAccount?.accountName, w.bankAccount?.recipientCode], w.bankVerificationStatus)
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No artist wallets match the current filter.</p></div>`;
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
                    ${slice.map(w => {
                        const b = w.bankAccount || {};
                        const acctDisplay = b.accountNumber || b.accountNumberMasked || (b.accountLast4 ? `******${b.accountLast4}` : '');
                        const isSavedOrVerified = w.bankVerificationStatus === 'Verified' || w.bankVerificationStatus === 'Saved';
                        return `
                            <tr>
                                <td><strong>${escapeHtml(w.artistName || w.artistId)}</strong></td>
                                <td>${formatNgn(w.pendingEarnings)}</td>
                                <td><strong style="color:#059669;">${formatNgn(w.availableBalance)}</strong></td>
                                <td>${formatNgn(w.pendingWithdrawalBalance)}</td>
                                <td>${formatNgn(w.totalEarnings)}</td>
                                <td>${formatNgn(w.totalWithdrawn)}</td>
                                <td>
                                    <span class="status-badge ${isSavedOrVerified ? 'active' : 'pending'}">${escapeHtml(w.bankVerificationStatus || 'Not Set')}</span>
                                    ${b.bankName ? `<div class="fin-sub-text" style="margin-top:0.2rem;">${escapeHtml(b.bankName)} · ${escapeHtml(acctDisplay)}</div>` : ''}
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
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
}

function renderWithdrawalsTab(container) {
    const base = Array.isArray(financeData?.withdrawalsFiltered) ? financeData.withdrawalsFiltered : (financeData?.withdrawals || []);
    const rows = base.filter(w =>
        matchesSearchAndStatus([w.reference, w.artistName, w.artistId, w.bankAccount?.bankName, w.bankAccount?.accountName, w.payoutReference], w.status)
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No artist withdrawal requests match the current filter or date range.</p></div>`;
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
                    ${slice.map(w => {
                        const isPendingOrProcessing = w.status === 'Pending' || w.status === 'Processing';
                        const hasTransferCode = Boolean(w.transferCode);
                        const acctDisplay = w.bankAccount?.accountNumber || w.bankAccount?.accountNumberMasked || '';
                        return `
                            <tr>
                                <td><strong>${escapeHtml(w.reference)}</strong></td>
                                <td>${escapeHtml(w.artistName || w.artistId)}</td>
                                <td>
                                    ${escapeHtml(w.bankAccount?.bankName || w.bankName || '')}<br>
                                    <span class="fin-sub-text">${escapeHtml(acctDisplay || w.accountNumberMasked || '')} · ${escapeHtml(w.bankAccount?.accountName || w.accountName || '')}</span>
                                    ${w.bankAccount?.routingDetails ? `<div style="font-size:0.74rem;color:var(--text-gray);">${escapeHtml(w.bankAccount.routingDetails)}</div>` : ''}
                                </td>
                                <td>
                                    ${w.payoutChannel === 'direct_payout_queue' ? '<span style="font-size:0.8rem;color:var(--navy);font-weight:600;">Direct Payout Queue</span>' : (w.recipientCode ? `<code>${escapeHtml(w.recipientCode)}</code>` : '—')}
                                    ${w.transferCode ? `<div style="font-size:0.75rem;color:var(--text-gray);margin-top:0.2rem;">${escapeHtml(w.transferCode)}</div>` : ''}
                                    ${w.payoutReference ? `<div style="font-size:0.75rem;color:#065F46;margin-top:0.2rem;">Ref: ${escapeHtml(w.payoutReference)}</div>` : ''}
                                </td>
                                <td><strong>${formatNgn(w.amountNgn)}</strong></td>
                                <td><span class="status-badge ${w.status === 'Successful' ? 'active' : (w.status === 'Failed' || w.status === 'Rejected') ? 'suspended' : 'pending'}">${escapeHtml(w.status)}</span>${w.failureReason ? `<div style="font-size:0.78rem;color:#991B1B;margin-top:0.2rem;">${escapeHtml(w.failureReason)}</div>` : ''}</td>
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
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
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
    const base = financeData?.disputes || [];
    const rows = base.filter(d =>
        matchesSearchAndStatus([d.reference, d.orderId, d.clientName, d.artistName, d.reason], d.status)
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No payment disputes match the current filter.</p></div>`;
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
                    ${slice.map(d => `
                        <tr>
                            <td><strong>${escapeHtml(d.reference)}</strong></td>
                            <td>
                                Order: <code>${escapeHtml(d.orderId)}</code><br>
                                <span style="font-size:0.82rem;color:var(--text-gray);">Client: ${escapeHtml(d.clientName || d.clientId)} · Artist: ${escapeHtml(d.artistName || d.artistId)}</span><br>
                                <span style="font-size:0.78rem;color:var(--text-gray);">Opened by: ${escapeHtml(d.openedByRole)}</span>
                            </td>
                            <td><strong>${formatNgn(d.amountNgn)}</strong></td>
                            <td>${escapeHtml(d.reason)}${d.resolutionNotes ? `<div style="font-size:0.8rem;color:#065F46;margin-top:0.3rem;">Resolution: ${escapeHtml(d.resolution)} — ${escapeHtml(d.resolutionNotes)}</div>` : ''}</td>
                            <td><span class="status-badge ${d.status === 'open' ? 'suspended' : 'active'}">${escapeHtml(d.status)}</span></td>
                            <td>
                                ${d.status === 'open' ? `<button type="button" class="btn-view js-resolve-dispute" data-dispute-id="${escapeHtml(d.id)}" data-dispute-ref="${escapeHtml(d.reference)}">Resolve</button>` : 'Finalized'}
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
    container.querySelectorAll('.js-resolve-dispute').forEach(btn => {
        btn.addEventListener('click', () => {
            window.openDisputeModal(btn.getAttribute('data-dispute-id') || '', btn.getAttribute('data-dispute-ref') || '');
        });
    });
}

function renderSafetyTab(container) {
    const reports = (safetyData?.reports || []).filter(r =>
        matchesSearchAndStatus([r.reference, r.reporterName, r.reportedUserName, r.reasonCategory, r.description], r.status)
    );
    const flags = safetyData?.policyFlags || [];
    const countEl = document.getElementById('finance-table-count');
    if (countEl) {
        countEl.textContent = `${reports.length} report${reports.length === 1 ? '' : 's'} · ${flags.length} flag${flags.length === 1 ? '' : 's'}`;
    }

    container.innerHTML = `
        <div class="finance-panel-card" style="margin-bottom:1.25rem;">
            <h3>User Reports — Off-Platform Solicitation &amp; Fraud Prevention</h3>
            ${reports.length === 0 ? `<p style="color:var(--text-gray);font-size:0.9rem;">No account safety reports match the current filter.</p>` : `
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
    const base = financeData?.auditLogs || [];
    const rows = base.filter(l =>
        matchesSearchAndStatus([l.action, l.actorRole, l.actorId, l.reference, l.orderId, JSON.stringify(l.details || {})], 'confirmed')
    );
    const { slice, total, totalPages } = paginateRows(rows);

    if (slice.length === 0) {
        container.innerHTML = `<div class="finance-panel-card"><p style="color:var(--text-gray);">No audit events match the current filter.</p></div>`;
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
                    ${slice.map(l => `
                        <tr>
                            <td>${escapeHtml(l.createdAt ? new Date(l.createdAt).toLocaleString() : '')}</td>
                            <td><strong>${escapeHtml(l.action)}</strong></td>
                            <td>${escapeHtml(l.actorRole || '')}: <code>${escapeHtml(l.actorId || '')}</code></td>
                            <td>${l.reference ? `<strong>${escapeHtml(l.reference)}</strong> ` : ''}${l.orderId ? `<code>${escapeHtml(l.orderId)}</code>` : ''}</td>
                            <td>${l.amountNgn != null ? formatNgn(l.amountNgn) : '—'}</td>
                            <td><code style="font-size:0.78rem;">${escapeHtml(JSON.stringify(l.details || {}))}</code></td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            ${renderPaginationFooter(total, totalPages)}
        </div>
    `;
    bindPaginationHandlers(container);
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
    const formattedAmount = formatNgn(amountNgn);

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
