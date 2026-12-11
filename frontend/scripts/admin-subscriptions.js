// Admin Artist Plans Management JavaScript
const API_URL = '/api';

let subOverview = null;
let activeSubTab = 'plans';
let artistSearchQuery = '';
let artistPlanFilter = 'all';
let paymentStatusFilter = 'all';
let assignTargetArtistId = null;
let pendingLaunchAction = null;

function getAdminToken() {
    const raw = localStorage.getItem('adminToken');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function redirectToAdminSignin() {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminLoggedIn');
    window.location.href = 'admin-signin.html';
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatNaira(amount) {
    return `₦${Math.max(0, Math.round(Number(amount) || 0)).toLocaleString()}`;
}

function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function showSubBanner(msg, isError = false) {
    const banner = document.getElementById('admin-sub-banner');
    if (!banner) return;
    banner.className = `admin-feedback-banner visible ${isError ? 'error' : 'success'}`;
    banner.innerHTML = `<span>${escapeHtml(msg)}</span><button type="button" class="admin-feedback-close">&times;</button>`;
    banner.querySelector('.admin-feedback-close')?.addEventListener('click', () => {
        banner.classList.remove('visible');
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    const token = getAdminToken();
    if (!token || localStorage.getItem('adminLoggedIn') !== 'true') {
        redirectToAdminSignin();
        return;
    }

    const urlTab = new URLSearchParams(window.location.search).get('tab');
    if (urlTab && ['plans', 'artists', 'payments', 'settings'].includes(urlTab)) {
        activeSubTab = urlTab;
    }

    document.querySelectorAll('[data-sub-tab]').forEach(btn => {
        const tabName = btn.getAttribute('data-sub-tab');
        btn.classList.toggle('active', tabName === activeSubTab);
        btn.addEventListener('click', () => {
            activeSubTab = tabName;
            document.querySelectorAll('[data-sub-tab]').forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-sub-tab') === activeSubTab);
            });
            renderActiveSubTab();
        });
    });

    document.getElementById('refresh-subscriptions-btn')?.addEventListener('click', loadSubscriptionOverview);
    initAssignPlanModal();
    initLaunchPremiumModal();
    initLogoutModal();

    await loadSubscriptionOverview();
});

async function loadSubscriptionOverview() {
    const token = getAdminToken();
    if (!token) return redirectToAdminSignin();

    try {
        const res = await fetch(`${API_URL}/admin/subscriptions/overview?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showSubBanner(data.message || 'Unable to load artist subscription data.', true);
            return;
        }
        subOverview = data;
        renderSummaryStats();
        renderActiveSubTab();
    } catch (_err) {
        showSubBanner('Unable to connect to subscription server.', true);
    }
}

function renderSummaryStats() {
    const s = subOverview?.summary || {};
    const setText = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
    };
    setText('sub-stat-approved', String(s.totalApprovedArtists || 0));
    setText('sub-stat-free', String(s.freeArtistsCount || 0));
    setText('sub-stat-pro', String(s.revaProActiveCount || 0));
    setText('sub-stat-premium-sub', `${Number(s.revaProTrialCount || 0)} on free trial · Reva Premium: ${Number(s.revaPremiumActiveCount || 0)}`);
    setText('sub-stat-revenue', formatNaira(s.totalSubscriptionRevenueNgn || 0));
    setText('sub-stat-payments-sub', `${Number(s.confirmedPaymentsCount || 0)} verified · ${Number(s.pendingPaymentsCount || 0)} pending`);
}

function renderActiveSubTab() {
    const container = document.getElementById('sub-admin-tab-content');
    if (!container || !subOverview) return;

    if (activeSubTab === 'plans') {
        renderPlansTab(container);
    } else if (activeSubTab === 'artists') {
        renderSubscribedArtistsTab(container);
    } else if (activeSubTab === 'payments') {
        renderPaymentsTab(container);
    } else if (activeSubTab === 'settings') {
        renderSettingsTab(container);
    }
}

function renderPlansTab(container) {
    const plans = Array.isArray(subOverview.plans) ? subOverview.plans : [];
    const artists = Array.isArray(subOverview.artistSubscriptions) ? subOverview.artistSubscriptions : [];

    container.innerHTML = `
        <div class="sub-admin-plans-grid">
            ${plans.map(plan => {
                const subCount = artists.filter(a => a.planSlug === plan.slug && (a.status === 'active' || a.status === 'trialing')).length;
                const isPremium = plan.slug === 'reva_premium';
                const isComingSoon = isPremium && (plan.comingSoon || !plan.isLaunched);
                const perm = plan.permissions || {};
                const settings = subOverview.settings || {};

                let statusBadge = '';
                if (isComingSoon) {
                    statusBadge = '<span class="sub-admin-pill coming-soon">COMING SOON (LOCKED)</span>';
                } else if (plan.isActive) {
                    statusBadge = '<span class="sub-admin-pill active">Active</span>';
                } else {
                    statusBadge = '<span class="sub-admin-pill inactive">Inactive</span>';
                }

                return `
                    <form class="sub-admin-plan-card" data-plan-form="${escapeHtml(plan.slug)}">
                        <div class="sub-admin-plan-header">
                            <div>
                                <h3>${escapeHtml(plan.name)}</h3>
                                <span style="font-size:0.8rem;color:var(--text-gray);">${subCount} active artist${subCount === 1 ? '' : 's'}</span>
                            </div>
                            ${statusBadge}
                        </div>

                        ${isPremium ? `
                            <div class="sub-admin-notice ${isComingSoon ? 'warn' : 'ready'}">
                                ${isComingSoon
                                    ? 'Reva Premium is locked in Coming Soon mode. Artists see the Coming Soon notice and cannot subscribe until you set price/duration and officially launch it.'
                                    : 'Reva Premium is officially launched and open for artist subscriptions.'}
                            </div>
                        ` : ''}

                        ${plan.slug === 'reva_pro' && !plan.isConfigured ? `
                            <div class="sub-admin-notice warn">
                                Monthly Reva Pro price is not set yet (${settings.trialEnabled !== false ? `${Number(settings.trialDurationDays || 30)}-day free trial is active for newly approved artists` : 'free trial disabled'}). Set the monthly price below to enable paid upgrades.
                            </div>
                        ` : ''}

                        <div class="sub-admin-field">
                            <label>Plan Name</label>
                            <input type="text" name="name" value="${escapeHtml(plan.name)}" maxlength="80" required>
                        </div>

                        <div class="sub-admin-field">
                            <label>Description</label>
                            <textarea name="description" rows="2" maxlength="600" placeholder="Describe who this plan is for...">${escapeHtml(plan.description || '')}</textarea>
                        </div>

                        <div class="sub-admin-row-2">
                            <div class="sub-admin-field">
                                <label>${plan.isFree ? 'Price (₦0 Free Forever)' : 'Monthly Price (₦ NGN)'}</label>
                                <input type="number" name="priceNgn" min="100" step="100"
                                    value="${plan.isFree ? '0' : (plan.priceNgn !== null && plan.priceNgn !== undefined ? escapeHtml(String(plan.priceNgn)) : '')}"
                                    ${plan.isFree ? 'disabled' : ''}
                                    placeholder="${plan.isFree ? '0' : 'Set monthly price in ₦'}">
                            </div>
                            <div class="sub-admin-field">
                                <label>${plan.isFree ? 'Renewal' : 'Duration (Days · Monthly = 30)'}</label>
                                <input type="number" name="durationDays" min="1" max="3650" step="1"
                                    value="${plan.isFree ? '' : (plan.durationDays !== null && plan.durationDays !== undefined ? escapeHtml(String(plan.durationDays)) : '')}"
                                    ${plan.isFree ? 'disabled' : ''}
                                    placeholder="${plan.isFree ? 'None (Free forever)' : '30'}">
                            </div>
                        </div>

                        <div class="sub-admin-field">
                            <label>Plan Benefits (one per line)</label>
                            <textarea name="benefits" rows="4" placeholder="Enter one benefit per line...">${escapeHtml((plan.benefits || []).join('\n'))}</textarea>
                        </div>

                        <div class="sub-admin-field">
                            <label>Plan Limitations (one per line)</label>
                            <textarea name="limitations" rows="3" placeholder="Enter one limitation per line...">${escapeHtml((plan.limitations || []).join('\n'))}</textarea>
                        </div>

                        <div class="sub-admin-perms-box">
                            <div class="sub-admin-perms-title">Server-Enforced Permissions, Limits &amp; Commission Fee</div>
                            <div class="sub-admin-row-2">
                                <div class="sub-admin-field" style="margin-bottom:0.5rem;">
                                    <label>Max Artwork Uploads (blank = unlimited)</label>
                                    <input type="number" name="maxPortfolioWorks" min="1" step="1" value="${perm.maxPortfolioWorks ? escapeHtml(String(perm.maxPortfolioWorks)) : ''}" placeholder="Unlimited">
                                </div>
                                <div class="sub-admin-field" style="margin-bottom:0.5rem;">
                                    <label>Max Simultaneous Active Orders (blank = unlimited)</label>
                                    <input type="number" name="maxActiveCommissions" min="1" step="1" value="${perm.maxActiveCommissions ? escapeHtml(String(perm.maxActiveCommissions)) : ''}" placeholder="Unlimited">
                                </div>
                            </div>
                            <div class="sub-admin-field" style="margin-bottom:0.65rem;">
                                <label>Platform Commission Fee on Sales (%)</label>
                                <input type="number" name="commissionRatePercent" min="0" max="50" step="0.5" value="${perm.commissionRatePercent !== null && perm.commissionRatePercent !== undefined ? escapeHtml(String(perm.commissionRatePercent)) : ''}" placeholder="${plan.slug === 'free' ? '5' : (plan.slug === 'reva_pro' ? '3' : 'e.g. 2')}">
                            </div>
                            <div class="sub-admin-checks">
                                <label><input type="checkbox" name="allowVideoUploads" ${perm.allowVideoUploads !== false ? 'checked' : ''}> Allow video portfolio uploads</label>
                                <label><input type="checkbox" name="priorityVisibility" ${perm.priorityVisibility ? 'checked' : ''}> Priority directory visibility</label>
                            </div>
                        </div>

                        ${isPremium ? `
                            <div class="sub-admin-field">
                                <label>Coming Soon Message</label>
                                <textarea name="comingSoonMessage" rows="2" maxlength="300">${escapeHtml(plan.comingSoonMessage || "We're preparing an exclusive experience for our artists. Reva Premium is coming soon.")}</textarea>
                            </div>
                        ` : ''}

                        <div class="sub-admin-checks" style="margin-bottom:0.85rem;">
                            <label>
                                <input type="checkbox" name="isActive" ${plan.isActive ? 'checked' : ''} ${isComingSoon ? 'disabled' : ''}>
                                Plan is active and selectable
                            </label>
                        </div>

                        <div class="sub-admin-plan-actions">
                            <button type="submit" class="btn-primary" style="padding:0.65rem 1.1rem;">Save ${escapeHtml(plan.name)}</button>
                            ${isPremium ? (
                                isComingSoon
                                    ? `<button type="button" class="btn-view sub-launch-premium-btn" data-launch-mode="launch">Officially Launch Reva Premium</button>`
                                    : `<button type="button" class="btn-view btn-suspend-inline sub-launch-premium-btn" data-launch-mode="unlaunch">Revert to Coming Soon</button>`
                            ) : ''}
                        </div>
                    </form>
                `;
            }).join('')}
        </div>
    `;

    container.querySelectorAll('[data-plan-form]').forEach(form => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const slug = form.getAttribute('data-plan-form');
            await savePlanForm(slug, form);
        });
    });

    container.querySelectorAll('.sub-launch-premium-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const mode = btn.getAttribute('data-launch-mode');
            const form = btn.closest('[data-plan-form]');
            openLaunchPremiumModal(mode, form);
        });
    });
}

function collectPlanPayloadFromForm(slug, form) {
    const val = (name) => form.querySelector(`[name="${name}"]`);
    const splitLines = (raw) => String(raw || '')
        .split(/\r?\n/)
        .map(s => s.trim())
        .filter(Boolean);

    const commRateRaw = val('commissionRatePercent')?.value;
    const commissionRatePercent = (commRateRaw !== '' && commRateRaw !== undefined) ? Number(commRateRaw) : null;

    const payload = {
        name: val('name')?.value.trim(),
        description: val('description')?.value.trim() || '',
        benefits: splitLines(val('benefits')?.value),
        limitations: splitLines(val('limitations')?.value),
        commissionRatePercent,
        permissions: {
            maxPortfolioWorks: val('maxPortfolioWorks')?.value ? Number(val('maxPortfolioWorks').value) : null,
            maxActiveCommissions: val('maxActiveCommissions')?.value ? Number(val('maxActiveCommissions').value) : null,
            commissionRatePercent,
            allowVideoUploads: Boolean(val('allowVideoUploads')?.checked),
            priorityVisibility: Boolean(val('priorityVisibility')?.checked)
        }
    };

    if (slug !== 'free') {
        const priceVal = val('priceNgn')?.value;
        const durationVal = val('durationDays')?.value;
        payload.priceNgn = priceVal !== '' && priceVal !== undefined ? Number(priceVal) : null;
        payload.durationDays = durationVal !== '' && durationVal !== undefined ? Number(durationVal) : null;
    }

    if (slug === 'reva_premium') {
        payload.comingSoonMessage = val('comingSoonMessage')?.value.trim() || '';
    }

    const activeCb = val('isActive');
    if (activeCb && !activeCb.disabled) {
        payload.isActive = Boolean(activeCb.checked);
    }

    return payload;
}

async function savePlanForm(slug, form, extraOverrides = {}) {
    const token = getAdminToken();
    if (!token) return redirectToAdminSignin();

    const submitBtn = form.querySelector('button[type="submit"]');
    const origText = submitBtn ? submitBtn.textContent : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Saving...';
    }

    try {
        const payload = {
            ...collectPlanPayloadFromForm(slug, form),
            ...extraOverrides
        };

        const res = await fetch(`${API_URL}/admin/subscriptions/plans/${encodeURIComponent(slug)}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });
        if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showSubBanner(data.message || 'Unable to update subscription plan.', true);
            return false;
        }
        showSubBanner(data.message || 'Plan updated successfully.');
        await loadSubscriptionOverview();
        return true;
    } catch (_err) {
        showSubBanner('Unable to contact server.', true);
        return false;
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = origText;
        }
    }
}

function initLaunchPremiumModal() {
    const modal = document.getElementById('launchPremiumModal');
    const cancelBtn = document.getElementById('cancel-launch-premium');
    const confirmBtn = document.getElementById('confirm-launch-premium');
    if (!modal) return;

    const close = () => {
        modal.classList.remove('open');
        pendingLaunchAction = null;
    };

    cancelBtn?.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });

    confirmBtn?.addEventListener('click', async () => {
        if (!pendingLaunchAction) return;
        const { mode, form } = pendingLaunchAction;
        confirmBtn.disabled = true;
        const ok = await savePlanForm('reva_premium', form, mode === 'launch'
            ? { isLaunched: true, comingSoon: false, isActive: true }
            : { isLaunched: false, comingSoon: true, isActive: false });
        confirmBtn.disabled = false;
        if (ok) close();
    });
}

function openLaunchPremiumModal(mode, form) {
    const modal = document.getElementById('launchPremiumModal');
    const titleEl = document.getElementById('launch-premium-title');
    const bodyEl = document.getElementById('launch-premium-body');
    const confirmBtn = document.getElementById('confirm-launch-premium');
    if (!modal || !form) return;

    pendingLaunchAction = { mode, form };
    if (mode === 'launch') {
        if (titleEl) titleEl.textContent = 'Officially Launch Reva Premium';
        if (bodyEl) bodyEl.textContent = 'Launching Reva Premium will remove the Coming Soon lock and allow approved artists to subscribe and pay via Paystack using the price and duration configured in this form.';
        if (confirmBtn) {
            confirmBtn.textContent = 'Launch Reva Premium';
            confirmBtn.className = 'btn-primary';
        }
    } else {
        if (titleEl) titleEl.textContent = 'Revert Reva Premium to Coming Soon';
        if (bodyEl) bodyEl.textContent = 'Reverting Reva Premium will restore the Coming Soon notice and disable new subscriptions and Paystack checkouts for this plan.';
        if (confirmBtn) {
            confirmBtn.textContent = 'Revert to Coming Soon';
            confirmBtn.className = 'btn-primary danger';
        }
    }
    modal.classList.add('open');
}

function renderSubscribedArtistsTab(container) {
    const rows = Array.isArray(subOverview.artistSubscriptions) ? subOverview.artistSubscriptions : [];
    const filtered = rows.filter(r => {
        if (artistPlanFilter !== 'all' && r.planSlug !== artistPlanFilter) return false;
        if (artistSearchQuery) {
            const hay = `${r.artistName} ${r.artistEmail} ${r.state} ${r.planName}`.toLowerCase();
            if (!hay.includes(artistSearchQuery.toLowerCase())) return false;
        }
        return true;
    });

    container.innerHTML = `
        <div class="sub-admin-toolbar">
            <input type="search" id="sub-artist-search" class="filter-select" style="flex:1;min-width:220px;" placeholder="Search artist name, email, or state..." value="${escapeHtml(artistSearchQuery)}">
            <select id="sub-artist-plan-filter" class="filter-select">
                <option value="all" ${artistPlanFilter === 'all' ? 'selected' : ''}>All Plans</option>
                <option value="free" ${artistPlanFilter === 'free' ? 'selected' : ''}>Free Plan</option>
                <option value="reva_pro" ${artistPlanFilter === 'reva_pro' ? 'selected' : ''}>Reva Pro</option>
                <option value="reva_premium" ${artistPlanFilter === 'reva_premium' ? 'selected' : ''}>Reva Premium</option>
                <option value="unassigned" ${artistPlanFilter === 'unassigned' ? 'selected' : ''}>Not Selected</option>
            </select>
        </div>

        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Artist</th>
                        <th>Plan</th>
                        <th>Status</th>
                        <th>Start Date</th>
                        <th>Expiry Date</th>
                        <th>Renewal</th>
                        <th>Actions</th>
                    </tr>
                </thead>
                <tbody>
                    ${filtered.length === 0 ? `
                        <tr><td colspan="7" style="text-align:center;color:var(--text-gray);padding:2rem;">No approved artists match this filter.</td></tr>
                    ` : filtered.map(a => {
                        const isActiveOrTrial = a.status === 'active' || a.status === 'trialing';
                        const statusText = a.isTrial ? 'free trial' : a.status;
                        const renewalText = a.planSlug === 'free'
                            ? 'None (Free forever)'
                            : (a.isTrial
                                ? `Free trial (ends ${formatDate(a.trialExpiryDate || a.expiryDate)})`
                                : (a.cancelAtPeriodEnd ? 'Cancels at expiry' : (a.autoRenew ? 'Auto-renew' : 'Manual')));
                        return `
                        <tr>
                            <td>
                                <strong>${escapeHtml(a.artistName)}</strong>
                                <div style="font-size:0.8rem;color:var(--text-gray);">${escapeHtml(a.artistEmail || a.state || '')}</div>
                            </td>
                            <td><strong>${escapeHtml(a.planName)}${a.isTrial ? ' (Trial)' : ''}</strong></td>
                            <td><span class="sub-admin-pill ${escapeHtml(isActiveOrTrial ? 'active' : 'inactive')}">${escapeHtml(statusText)}</span></td>
                            <td>${formatDate(a.startDate)}</td>
                            <td>${a.planSlug === 'free' ? 'No expiry' : formatDate(a.trialExpiryDate || a.expiryDate)}</td>
                            <td>${escapeHtml(renewalText)}</td>
                            <td>
                                <button type="button" class="btn-view sub-assign-artist-btn" data-artist-id="${escapeHtml(a.artistId)}" data-artist-name="${escapeHtml(a.artistName)}">Assign Plan</button>
                            </td>
                        </tr>
                    `;
                    }).join('')}
                </tbody>
            </table>
        </div>
    `;

    document.getElementById('sub-artist-search')?.addEventListener('input', (e) => {
        artistSearchQuery = e.target.value.trim();
        renderSubscribedArtistsTab(container);
    });
    document.getElementById('sub-artist-plan-filter')?.addEventListener('change', (e) => {
        artistPlanFilter = e.target.value;
        renderSubscribedArtistsTab(container);
    });
    container.querySelectorAll('.sub-assign-artist-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            openAssignPlanModal(btn.getAttribute('data-artist-id'), btn.getAttribute('data-artist-name'));
        });
    });
}

function initAssignPlanModal() {
    const modal = document.getElementById('assignPlanModal');
    const cancelBtn = document.getElementById('cancel-assign-plan');
    const form = document.getElementById('assign-plan-form');
    if (!modal || !form) return;

    const close = () => {
        modal.classList.remove('open');
        assignTargetArtistId = null;
    };

    cancelBtn?.addEventListener('click', close);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) close();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!assignTargetArtistId) return;
        const token = getAdminToken();
        if (!token) return redirectToAdminSignin();
        const planSlug = document.getElementById('assign-plan-select')?.value;
        const btn = document.getElementById('confirm-assign-plan');
        if (btn) btn.disabled = true;
        try {
            const res = await fetch(`${API_URL}/admin/subscriptions/artists/${encodeURIComponent(assignTargetArtistId)}/assign`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ planSlug })
            });
            if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showSubBanner(data.message || 'Unable to assign plan.', true);
                return;
            }
            close();
            showSubBanner(data.message || 'Plan assigned to artist.');
            await loadSubscriptionOverview();
        } catch (_err) {
            showSubBanner('Unable to contact server.', true);
        } finally {
            if (btn) btn.disabled = false;
        }
    });
}

function openAssignPlanModal(artistId, artistName) {
    const modal = document.getElementById('assignPlanModal');
    const summaryEl = document.getElementById('assign-plan-summary');
    const selectEl = document.getElementById('assign-plan-select');
    if (!modal || !selectEl) return;

    assignTargetArtistId = artistId;
    if (summaryEl) {
        summaryEl.textContent = `Assign an available launched plan to ${artistName || 'this artist'}.`;
    }
    const plans = Array.isArray(subOverview?.plans) ? subOverview.plans : [];
    const assignable = plans.filter(p => p.isActive && !(p.slug === 'reva_premium' && (p.comingSoon || !p.isLaunched)));

    selectEl.innerHTML = assignable.map(p => {
        const label = p.isFree
            ? `${p.name} (Free)`
            : `${p.name} (${p.isConfigured ? `${formatNaira(p.priceNgn)} / ${p.durationDays}d` : 'Configure duration first'})`;
        return `<option value="${escapeHtml(p.slug)}">${escapeHtml(label)}</option>`;
    }).join('');

    modal.classList.add('open');
}

function renderPaymentsTab(container) {
    const payments = Array.isArray(subOverview.payments) ? subOverview.payments : [];
    const filtered = payments.filter(p => paymentStatusFilter === 'all' || p.status === paymentStatusFilter);

    container.innerHTML = `
        <div class="sub-admin-toolbar">
            <select id="sub-payment-status-filter" class="filter-select">
                <option value="all" ${paymentStatusFilter === 'all' ? 'selected' : ''}>All Payment Statuses</option>
                <option value="confirmed" ${paymentStatusFilter === 'confirmed' ? 'selected' : ''}>Confirmed</option>
                <option value="awaiting_paystack_confirmation" ${paymentStatusFilter === 'awaiting_paystack_confirmation' ? 'selected' : ''}>Pending Paystack</option>
                <option value="failed" ${paymentStatusFilter === 'failed' ? 'selected' : ''}>Failed</option>
            </select>
        </div>

        <div class="finance-table-wrap">
            <table class="finance-table">
                <thead>
                    <tr>
                        <th>Reference</th>
                        <th>Artist</th>
                        <th>Plan</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Period</th>
                        <th>Date</th>
                        <th>Action</th>
                    </tr>
                </thead>
                <tbody>
                    ${filtered.length === 0 ? `
                        <tr><td colspan="8" style="text-align:center;color:var(--text-gray);padding:2rem;">No subscription payment records found.</td></tr>
                    ` : filtered.map(p => {
                        const isPending = p.status === 'awaiting_paystack_confirmation';
                        const badgeCls = p.status === 'confirmed' ? 'active' : 'inactive';
                        return `
                            <tr>
                                <td><code>${escapeHtml(p.reference)}</code></td>
                                <td>
                                    <strong>${escapeHtml(p.artistName || 'Artist')}</strong>
                                    <div style="font-size:0.8rem;color:var(--text-gray);">${escapeHtml(p.artistEmail || '')}</div>
                                </td>
                                <td>${escapeHtml(p.planName || p.planSlug)}</td>
                                <td><strong>${formatNaira(p.amountNgn)}</strong></td>
                                <td>
                                    <span class="sub-admin-pill ${escapeHtml(badgeCls)}">${escapeHtml(p.status)}</span>
                                    ${p.paystackChannel ? `<div style="font-size:0.75rem;color:var(--text-gray);margin-top:0.2rem;">via ${escapeHtml(p.paystackChannel)}</div>` : ''}
                                </td>
                                <td>${p.periodStart && p.periodEnd ? `${formatDate(p.periodStart)} – ${formatDate(p.periodEnd)}` : `${Number(p.durationDays || 0)} day(s)`}</td>
                                <td>${formatDate(p.paidAt || p.createdAt)}</td>
                                <td>
                                    ${isPending
                                        ? `<button type="button" class="btn-view sub-admin-verify-pay-btn" data-pay-ref="${escapeHtml(p.reference)}">Verify Paystack</button>`
                                        : '<span style="font-size:0.8rem;color:var(--text-gray);">—</span>'}
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div>
    `;

    document.getElementById('sub-payment-status-filter')?.addEventListener('change', (e) => {
        paymentStatusFilter = e.target.value;
        renderPaymentsTab(container);
    });

    container.querySelectorAll('.sub-admin-verify-pay-btn').forEach(btn => {
        btn.addEventListener('click', () => verifyAdminSubscriptionPayment(btn.getAttribute('data-pay-ref'), btn));
    });
}

async function verifyAdminSubscriptionPayment(reference, btn) {
    if (!reference) return;
    const token = getAdminToken();
    if (!token) return redirectToAdminSignin();
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Verifying...';
    try {
        const res = await fetch(`${API_URL}/admin/subscriptions/payments/${encodeURIComponent(reference)}/verify`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
        const data = await res.json().catch(() => ({}));
        showSubBanner(data.message || 'Checked Paystack transaction.', !res.ok || !data.success);
        await loadSubscriptionOverview();
    } catch (_err) {
        showSubBanner('Unable to contact server.', true);
    } finally {
        btn.disabled = false;
        btn.textContent = origText;
    }
}

function renderSettingsTab(container) {
    const s = subOverview.settings || {};
    const provider = subOverview.providerStatus || {};

    container.innerHTML = `
        <div class="finance-controls-grid">
            <div class="finance-panel-card">
                <h3>Subscription Lifecycle Settings</h3>
                <p style="font-size:0.86rem;color:var(--text-gray);margin-bottom:1rem;">
                    Control default artist onboarding, downgrade rules, grace periods, and renewal reminder windows.
                </p>
                <form id="sub-settings-form">
                    <div class="sub-admin-checks" style="margin-bottom:1rem;">
                        <label>
                            <input type="checkbox" id="set-trial-enabled" ${s.trialEnabled !== false ? 'checked' : ''}>
                            Automatically activate free Reva Pro trial for newly approved artists
                        </label>
                        <label>
                            <input type="checkbox" id="set-auto-free" ${s.autoAssignFreeOnApproval !== false ? 'checked' : ''}>
                            Fallback to Free Plan on approval when trial is disabled
                        </label>
                        <label>
                            <input type="checkbox" id="set-self-downgrade" ${s.allowSelfDowngrade !== false ? 'checked' : ''}>
                            Allow artists to switch back to Free Plan directly
                        </label>
                    </div>
                    <div class="sub-admin-row-2">
                        <div class="sub-admin-field">
                            <label for="set-trial-duration-days">Free Trial Duration (Days · 1 month = 30)</label>
                            <input type="number" id="set-trial-duration-days" min="1" max="365" value="${escapeHtml(String(s.trialDurationDays ?? 30))}" required>
                        </div>
                        <div class="sub-admin-field">
                            <label for="set-grace-days">Paid Plan Expiry Grace Period (Days)</label>
                            <input type="number" id="set-grace-days" min="0" max="60" value="${escapeHtml(String(s.gracePeriodDays ?? 0))}" required>
                        </div>
                    </div>
                    <div class="sub-admin-field">
                        <label for="set-reminder-days">Renewal Reminder Window (Days)</label>
                        <input type="number" id="set-reminder-days" min="0" max="30" value="${escapeHtml(String(s.renewalReminderDays ?? 5))}" required>
                    </div>
                    <button type="submit" class="btn-primary" id="save-sub-settings-btn" style="padding:0.65rem 1.2rem;">Save Settings</button>
                </form>
            </div>

            <div class="finance-panel-card">
                <h3>Paystack Subscription Gateway Status</h3>
                <p style="font-size:0.86rem;color:var(--text-gray);margin-bottom:0.65rem;">
                    Subscription checkouts and renewals use Paystack server-side verification and webhook validation at <code>/api/payments/webhook</code>.
                </p>
                <div class="finance-provider-box ${provider.configured ? 'ready' : ''}">
                    ${provider.configured
                        ? `<strong>Paystack Connected (${escapeHtml(provider.mode || 'test')} mode)</strong><br>Subscription payments are verified server-side with Paystack references and webhooks without touching artwork escrow or artist withdrawal balances.`
                        : `<strong>Paystack Key Not Set</strong><br>Add <code>PAYSTACK_SECRET_KEY</code> (e.g. test key <code>sk_test_...</code>) to backend environment variables to enable live Paystack subscription checkout.`}
                </div>
            </div>
        </div>
    `;

    document.getElementById('sub-settings-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const token = getAdminToken();
        if (!token) return redirectToAdminSignin();
        const btn = document.getElementById('save-sub-settings-btn');
        if (btn) btn.disabled = true;
        try {
            const res = await fetch(`${API_URL}/admin/subscriptions/settings`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                    trialEnabled: Boolean(document.getElementById('set-trial-enabled')?.checked),
                    trialDurationDays: Number(document.getElementById('set-trial-duration-days')?.value || 30),
                    autoAssignFreeOnApproval: Boolean(document.getElementById('set-auto-free')?.checked),
                    allowSelfDowngrade: Boolean(document.getElementById('set-self-downgrade')?.checked),
                    gracePeriodDays: Number(document.getElementById('set-grace-days')?.value || 0),
                    renewalReminderDays: Number(document.getElementById('set-reminder-days')?.value || 5)
                })
            });
            if (res.status === 401 || res.status === 403) return redirectToAdminSignin();
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showSubBanner(data.message || 'Unable to save subscription settings.', true);
                return;
            }
            showSubBanner(data.message || 'Subscription settings updated.');
            await loadSubscriptionOverview();
        } catch (_err) {
            showSubBanner('Unable to contact server.', true);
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
