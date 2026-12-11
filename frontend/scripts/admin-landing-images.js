// Admin Landing Page Image Management JavaScript (Strictly isolated to /api/landing-images)
const API_URL = '/api';

let landingItems = [];
let activeSectionFilter = 'all';
let activeStatusFilter = 'all';
let pendingReplace = null; // { itemId, file, title, caption, section, previewUrl }
let pendingDeleteId = null;
let lightboxIdx = 0;
let bannerTimer = null;

function getAdminToken() {
    const raw = localStorage.getItem('adminToken');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function redirectToAdminSignin() {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminLoggedIn');
    window.location.href = 'admin-signin.html';
}

function safeParseJson(raw, fallback = {}) {
    try {
        return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
        return fallback;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = getAdminToken();
    const storedAdmin = safeParseJson(localStorage.getItem('admin'), {});

    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        redirectToAdminSignin();
        return;
    }

    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        const avatar = adminProfile.querySelector('.admin-avatar');
        const label = adminProfile.querySelector('span');
        const name = storedAdmin.fullName || 'Admin';
        if (avatar) avatar.textContent = name.charAt(0).toUpperCase();
        if (label) label.textContent = name;
        adminProfile.addEventListener('click', () => {
            const logoutModal = document.getElementById('adminLogoutModal');
            if (logoutModal) logoutModal.style.display = 'flex';
        });
    }

    const cancelLogout = document.getElementById('cancel-admin-logout');
    const confirmLogout = document.getElementById('confirm-admin-logout');
    if (cancelLogout) {
        cancelLogout.addEventListener('click', () => {
            const logoutModal = document.getElementById('adminLogoutModal');
            if (logoutModal) logoutModal.style.display = 'none';
        });
    }
    if (confirmLogout) {
        confirmLogout.addEventListener('click', () => {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
        });
    }

    initFilters();
    initAddModal();
    initReplaceFlow();
    initDeleteModal();
    initLayoutPreviewModal();
    initLightbox();
    loadLandingImages();
});

async function loadLandingImages() {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }

    try {
        const res = await fetch(`${API_URL}/landing-images/admin?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${adminToken}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json();
        landingItems = data.success && Array.isArray(data.items) ? data.items : [];
        renderLandingSections();
    } catch (error) {
        console.error('Error loading landing images:', error);
        showBanner('Unable to load landing page images.', true);
    }
}

function initFilters() {
    const pills = document.querySelectorAll('#landing-section-filters .cat-filter-pill');
    pills.forEach(btn => {
        btn.addEventListener('click', () => {
            pills.forEach(p => p.classList.remove('active'));
            btn.classList.add('active');
            activeSectionFilter = btn.getAttribute('data-section-filter') || 'all';
            renderLandingSections();
        });
    });

    const statusSelect = document.getElementById('landing-status-filter');
    if (statusSelect) {
        statusSelect.addEventListener('change', () => {
            activeStatusFilter = statusSelect.value || 'all';
            renderLandingSections();
        });
    }
}

function passesStatusFilter(item) {
    const isEnabled = item.enabled !== false;
    if (activeStatusFilter === 'enabled') return isEnabled;
    if (activeStatusFilter === 'disabled') return !isEnabled;
    return true;
}

function renderLandingSections() {
    const heroSectionEl = document.getElementById('landing-hero-section');
    const catSectionEl = document.getElementById('landing-category-section');
    const showcaseSectionEl = document.getElementById('landing-showcase-section');

    if (heroSectionEl) heroSectionEl.style.display = (activeSectionFilter === 'all' || activeSectionFilter === 'hero') ? 'block' : 'none';
    if (catSectionEl) catSectionEl.style.display = (activeSectionFilter === 'all' || activeSectionFilter === 'category') ? 'block' : 'none';
    if (showcaseSectionEl) showcaseSectionEl.style.display = (activeSectionFilter === 'all' || activeSectionFilter === 'showcase') ? 'block' : 'none';

    const heroAll = landingItems.filter(i => i.section === 'hero');
    const catAll = landingItems.filter(i => i.section === 'category');
    const showcaseAll = landingItems.filter(i => i.section !== 'hero' && i.section !== 'category');

    const heroList = heroAll.filter(passesStatusFilter);
    const catList = catAll.filter(passesStatusFilter);
    const showcaseList = showcaseAll.filter(passesStatusFilter);

    const setTag = (id, list) => {
        const el = document.getElementById(id);
        if (!el) return;
        const enabledCount = list.filter(i => i.enabled !== false).length;
        el.textContent = `${enabledCount} enabled / ${list.length} total`;
    };
    setTag('hero-count-tag', heroAll);
    setTag('category-count-tag', catAll);
    setTag('showcase-count-tag', showcaseAll);

    const heroGrid = document.getElementById('landing-hero-grid');
    const catGrid = document.getElementById('landing-category-grid');
    const showcaseGrid = document.getElementById('landing-showcase-grid');

    if (heroGrid) {
        heroGrid.innerHTML = heroList.length
            ? heroList.map((item, idx) => buildLandingCardHtml(item, idx, heroList.length)).join('')
            : '<div class="empty-state"><p>No hero showcase images match the current filter.</p></div>';
    }
    if (catGrid) {
        catGrid.innerHTML = catList.length
            ? catList.map((item, idx) => buildLandingCardHtml(item, idx, catList.length)).join('')
            : '<div class="empty-state"><p>No category cards match the current filter.</p></div>';
    }
    if (showcaseGrid) {
        showcaseGrid.innerHTML = showcaseList.length
            ? showcaseList.map((item, idx) => buildLandingCardHtml(item, idx, showcaseList.length)).join('')
            : '<div class="empty-state"><p>No additional showcase images match the current filter. Click "+ Upload Landing Image" to add one.</p></div>';
    }

    bindCardEvents();
}

function buildLandingCardHtml(item, sectionIdx, sectionTotal) {
    const isEnabled = item.enabled !== false;
    const slotText = item.section === 'hero'
        ? `Hero (${item.slot || '#'})`
        : (item.section === 'category' ? `Category (${item.slot || item.title})` : 'Landing Showcase');

    return `
        <div class="gallery-item-card ${isEnabled ? '' : 'is-disabled'}" data-item-id="${escapeHtml(item.id)}" data-section="${escapeHtml(item.section || 'showcase')}">
            <div class="gallery-order-bar">
                <span class="gallery-order-num">Display Order #${sectionIdx + 1}</span>
                <div class="gallery-order-btns">
                    <button type="button" class="btn-order-step" data-move-id="${escapeHtml(item.id)}" data-dir="-1" ${sectionIdx === 0 ? 'disabled' : ''} title="Move earlier">↑</button>
                    <button type="button" class="btn-order-step" data-move-id="${escapeHtml(item.id)}" data-dir="1" ${sectionIdx >= sectionTotal - 1 ? 'disabled' : ''} title="Move later">↓</button>
                </div>
            </div>
            <button type="button" class="gallery-thumb-btn" data-open-lightbox="${escapeHtml(item.id)}" title="Click for full preview">
                <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Landing image')}">
                <span class="gallery-slot-pill">${escapeHtml(slotText)}</span>
                <span class="gallery-status-pill ${isEnabled ? 'is-enabled' : 'is-disabled'}">${isEnabled ? 'Enabled' : 'Disabled'}</span>
            </button>
            <div class="gallery-card-body">
                <label class="gallery-card-label">Title</label>
                <input type="text" class="gallery-card-input title-input" value="${escapeHtml(item.title || '')}" placeholder="Image title">
                <label class="gallery-card-label">Caption</label>
                <input type="text" class="gallery-card-input caption-input" value="${escapeHtml(item.caption || '')}" placeholder="Caption">
                <label class="gallery-card-label">Landing Section</label>
                <select class="gallery-card-select section-select">
                    <option value="hero" ${item.section === 'hero' ? 'selected' : ''}>Hero Showcase Grid</option>
                    <option value="category" ${item.section === 'category' ? 'selected' : ''}>Category Cards</option>
                    <option value="showcase" ${(item.section !== 'hero' && item.section !== 'category') ? 'selected' : ''}>Featured Landing Showcase</option>
                </select>
                <div class="gallery-card-actions">
                    <button type="button" class="btn-replace-img" data-replace-id="${escapeHtml(item.id)}">Replace Image</button>
                    <button type="button" class="btn-save-meta" data-save-id="${escapeHtml(item.id)}">Save Details</button>
                    <button type="button" class="btn-toggle-status ${isEnabled ? '' : 'is-disabled-action'}" data-toggle-id="${escapeHtml(item.id)}">${isEnabled ? 'Disable' : 'Enable'}</button>
                    <button type="button" class="btn-danger-sm" data-delete-id="${escapeHtml(item.id)}">Delete</button>
                </div>
            </div>
        </div>
    `;
}

function bindCardEvents() {
    document.querySelectorAll('[data-open-lightbox]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-open-lightbox');
            const idx = landingItems.findIndex(i => i.id === id);
            if (idx !== -1) openLightbox(idx);
        });
    });

    document.querySelectorAll('[data-move-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-move-id');
            const dir = parseInt(btn.getAttribute('data-dir'), 10) || 0;
            moveLandingItemWithinSection(id, dir);
        });
    });

    document.querySelectorAll('[data-replace-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-replace-id');
            const input = document.getElementById('replace-landing-file-input');
            if (!input || !id) return;
            input.setAttribute('data-target-id', id);
            input.value = '';
            input.click();
        });
    });

    document.querySelectorAll('[data-save-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-save-id');
            const card = btn.closest('.gallery-item-card');
            const title = card?.querySelector('.title-input')?.value.trim() || '';
            const caption = card?.querySelector('.caption-input')?.value.trim() || '';
            const section = card?.querySelector('.section-select')?.value || 'showcase';
            await updateLandingMetadata(id, { title, caption, section }, btn);
        });
    });

    document.querySelectorAll('[data-toggle-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-toggle-id');
            await toggleLandingItem(id, btn);
        });
    });

    document.querySelectorAll('[data-delete-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-delete-id');
            openDeleteModal(id);
        });
    });
}

async function moveLandingItemWithinSection(itemId, delta) {
    const target = landingItems.find(i => i.id === itemId);
    if (!target || !delta) return;

    const sectionBucket = target.section === 'hero'
        ? 'hero'
        : (target.section === 'category' ? 'category' : 'showcase');

    const bucketItems = landingItems.filter(i => {
        const b = i.section === 'hero' ? 'hero' : (i.section === 'category' ? 'category' : 'showcase');
        return b === sectionBucket;
    });

    const curIdx = bucketItems.findIndex(i => i.id === itemId);
    const swapIdx = curIdx + delta;
    if (curIdx === -1 || swapIdx < 0 || swapIdx >= bucketItems.length) return;

    const copy = bucketItems.slice();
    const [moved] = copy.splice(curIdx, 1);
    copy.splice(swapIdx, 0, moved);

    const heroes = sectionBucket === 'hero' ? copy : landingItems.filter(i => i.section === 'hero');
    const cats = sectionBucket === 'category' ? copy : landingItems.filter(i => i.section === 'category');
    const showcases = sectionBucket === 'showcase' ? copy : landingItems.filter(i => i.section !== 'hero' && i.section !== 'category');

    const orderedIds = [...heroes, ...cats, ...showcases].map(i => i.id);
    await saveLandingOrder(orderedIds);
}

async function saveLandingOrder(orderedIds) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }

    try {
        const res = await fetch(`${API_URL}/landing-images/reorder`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ orderedIds })
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to save landing order');
        }
        landingItems = Array.isArray(data.items) ? data.items : landingItems;
        renderLandingSections();
        showBanner('Landing page display order updated.', false);
    } catch (err) {
        showBanner(err.message || 'Error updating display order.', true);
    }
}

async function toggleLandingItem(itemId, btn) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    if (btn) btn.disabled = true;

    try {
        const res = await fetch(`${API_URL}/landing-images/${encodeURIComponent(itemId)}/toggle`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            }
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Failed to update image status');
        }
        showBanner(data.message || 'Landing image visibility updated.', false);
        await loadLandingImages();
    } catch (err) {
        showBanner(err.message || 'Error toggling image visibility.', true);
        if (btn) btn.disabled = false;
    }
}

async function updateLandingMetadata(itemId, payload, btn) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Saving...';
    }

    try {
        const res = await fetch(`${API_URL}/landing-images/${encodeURIComponent(itemId)}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify(payload)
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Failed to update details');
        }
        showBanner('Landing page image details saved.', false);
        await loadLandingImages();
    } catch (err) {
        showBanner(err.message || 'Error saving landing page details.', true);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Save Details';
        }
    }
}

function initReplaceFlow() {
    const fileInput = document.getElementById('replace-landing-file-input');
    const modal = document.getElementById('landingPreviewPublishModal');
    const closeBtn = document.getElementById('close-replace-preview-modal');
    const cancelBtn = document.getElementById('cancel-replace-preview-modal');
    const confirmBtn = document.getElementById('confirm-replace-publish-btn');

    const closeModal = () => {
        if (modal) modal.style.display = 'none';
        if (pendingReplace?.previewUrl) {
            URL.revokeObjectURL(pendingReplace.previewUrl);
        }
        pendingReplace = null;
        if (fileInput) fileInput.value = '';
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }

    if (fileInput) {
        fileInput.addEventListener('change', () => {
            const file = fileInput.files?.[0];
            const itemId = fileInput.getAttribute('data-target-id');
            if (!file || !itemId) return;

            const existing = landingItems.find(i => i.id === itemId);
            if (!existing) return;

            const card = Array.from(document.querySelectorAll('.gallery-item-card'))
                .find(c => c.getAttribute('data-item-id') === itemId);
            const title = card?.querySelector('.title-input')?.value.trim() || existing.title || '';
            const caption = card?.querySelector('.caption-input')?.value.trim() || existing.caption || '';
            const section = card?.querySelector('.section-select')?.value || existing.section || 'showcase';

            const previewUrl = URL.createObjectURL(file);
            pendingReplace = { itemId, file, title, caption, section, previewUrl };

            const curImg = document.getElementById('replace-preview-current-img');
            const newImg = document.getElementById('replace-preview-new-img');
            const metaEl = document.getElementById('replace-preview-meta');

            if (curImg) curImg.src = existing.imageUrl || '';
            if (newImg) newImg.src = previewUrl;
            if (metaEl) {
                metaEl.innerHTML = `
                    <strong>${escapeHtml(title || 'Untitled')}</strong>
                    <span style="display:block;color:#6B7280;margin-top:0.2rem;">Section: ${escapeHtml(section)} · Status: ${existing.enabled !== false ? 'Enabled' : 'Disabled'}</span>
                    ${caption ? `<span style="display:block;color:#4B5563;margin-top:0.25rem;">${escapeHtml(caption)}</span>` : ''}
                `;
            }

            if (modal) modal.style.display = 'flex';
        });
    }

    if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
            if (!pendingReplace) return;
            const adminToken = getAdminToken();
            if (!adminToken) {
                redirectToAdminSignin();
                return;
            }

            confirmBtn.disabled = true;
            confirmBtn.textContent = 'Publishing...';

            try {
                const fd = new FormData();
                fd.append('image', pendingReplace.file);
                fd.append('title', pendingReplace.title);
                fd.append('caption', pendingReplace.caption);
                fd.append('section', pendingReplace.section);

                const res = await fetch(`${API_URL}/landing-images/${encodeURIComponent(pendingReplace.itemId)}`, {
                    method: 'PUT',
                    headers: { 'Authorization': `Bearer ${adminToken}` },
                    body: fd
                });
                if (res.status === 401 || res.status === 403) {
                    redirectToAdminSignin();
                    return;
                }
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Failed to publish replacement image');
                }
                closeModal();
                showBanner(data.message || 'Landing page image replaced and published.', false);
                await loadLandingImages();
            } catch (err) {
                showBanner(err.message || 'Error publishing replacement image.', true);
            } finally {
                confirmBtn.disabled = false;
                confirmBtn.textContent = 'Confirm & Publish Replacement';
            }
        });
    }
}

function initAddModal() {
    const modal = document.getElementById('addLandingModal');
    const openBtn = document.getElementById('open-add-landing-btn');
    const closeBtn = document.getElementById('close-add-landing-modal');
    const cancelBtn = document.getElementById('cancel-add-landing-modal');
    const form = document.getElementById('add-landing-form');

    const fileInput = document.getElementById('new-landing-file');
    const sectionInput = document.getElementById('new-landing-section');
    const titleInput = document.getElementById('new-landing-title');
    const captionInput = document.getElementById('new-landing-caption');
    const enabledInput = document.getElementById('new-landing-enabled');
    const previewBox = document.getElementById('add-landing-preview-box');
    const previewImg = document.getElementById('add-landing-preview-img');
    const previewTitle = document.getElementById('add-landing-preview-title');
    const previewSection = document.getElementById('add-landing-preview-section');
    const previewCaption = document.getElementById('add-landing-preview-caption');

    let addObjectUrl = '';

    const refreshPreview = () => {
        if (!previewBox) return;
        const hasFile = Boolean(fileInput?.files?.[0]);
        if (!hasFile) {
            previewBox.style.display = 'none';
            return;
        }
        previewBox.style.display = 'block';
        const sectionLabel = sectionInput?.options[sectionInput.selectedIndex]?.text || 'Landing Showcase';
        if (previewTitle) previewTitle.textContent = (titleInput?.value || '').trim() || 'Landing Artwork';
        if (previewSection) previewSection.textContent = `${sectionLabel} · ${enabledInput?.checked ? 'Enabled' : 'Disabled'}`;
        if (previewCaption) previewCaption.textContent = (captionInput?.value || '').trim();
    };

    if (fileInput) {
        fileInput.addEventListener('change', () => {
            if (addObjectUrl) URL.revokeObjectURL(addObjectUrl);
            addObjectUrl = '';
            const f = fileInput.files?.[0];
            if (f && previewImg) {
                addObjectUrl = URL.createObjectURL(f);
                previewImg.src = addObjectUrl;
            }
            refreshPreview();
        });
    }

    [sectionInput, titleInput, captionInput, enabledInput].forEach(el => {
        if (!el) return;
        el.addEventListener(el.tagName === 'INPUT' && el.type === 'text' || el.tagName === 'TEXTAREA' ? 'input' : 'change', refreshPreview);
    });

    const closeModal = () => {
        if (modal) modal.style.display = 'none';
        if (form) form.reset();
        if (previewBox) previewBox.style.display = 'none';
        if (addObjectUrl) {
            URL.revokeObjectURL(addObjectUrl);
            addObjectUrl = '';
        }
    };

    if (openBtn) openBtn.addEventListener('click', () => { if (modal) modal.style.display = 'flex'; });
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }

    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const file = fileInput?.files?.[0];
            if (!file) return;

            const adminToken = getAdminToken();
            if (!adminToken) {
                redirectToAdminSignin();
                return;
            }
            const submitBtn = document.getElementById('submit-add-landing-btn');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Publishing...';
            }

            try {
                const fd = new FormData();
                fd.append('image', file);
                fd.append('section', sectionInput?.value || 'showcase');
                fd.append('title', titleInput?.value.trim() || 'Landing Artwork');
                fd.append('caption', captionInput?.value.trim() || '');
                fd.append('enabled', enabledInput?.checked ? 'true' : 'false');

                const res = await fetch(`${API_URL}/landing-images`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${adminToken}` },
                    body: fd
                });
                if (res.status === 401 || res.status === 403) {
                    redirectToAdminSignin();
                    return;
                }
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Failed to upload landing image');
                }
                closeModal();
                showBanner('New landing page image published.', false);
                await loadLandingImages();
            } catch (err) {
                showBanner(err.message || 'Error uploading landing image.', true);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Publish to Landing Page';
                }
            }
        });
    }
}

function openDeleteModal(itemId) {
    const item = landingItems.find(i => i.id === itemId);
    if (!item) return;
    pendingDeleteId = itemId;

    const modal = document.getElementById('landingDeleteModal');
    const thumb = document.getElementById('delete-landing-thumb');
    const title = document.getElementById('delete-landing-title');
    if (thumb) thumb.src = item.imageUrl || '';
    if (title) title.textContent = item.title || 'Landing image';
    if (modal) modal.style.display = 'flex';
}

function initDeleteModal() {
    const modal = document.getElementById('landingDeleteModal');
    const closeBtn = document.getElementById('close-landing-delete-modal');
    const cancelBtn = document.getElementById('cancel-landing-delete-modal');
    const confirmBtn = document.getElementById('confirm-landing-delete-btn');

    const closeModal = () => {
        pendingDeleteId = null;
        if (modal) modal.style.display = 'none';
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }

    if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
            if (!pendingDeleteId) return;
            const adminToken = getAdminToken();
            if (!adminToken) {
                redirectToAdminSignin();
                return;
            }
            confirmBtn.disabled = true;
            confirmBtn.textContent = 'Deleting...';
            try {
                const res = await fetch(`${API_URL}/landing-images/${encodeURIComponent(pendingDeleteId)}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${adminToken}` }
                });
                if (res.status === 401 || res.status === 403) {
                    redirectToAdminSignin();
                    return;
                }
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Unable to delete landing image');
                }
                closeModal();
                showBanner('Landing page image deleted.', false);
                await loadLandingImages();
            } catch (err) {
                showBanner(err.message || 'Error deleting landing image.', true);
            } finally {
                confirmBtn.disabled = false;
                confirmBtn.textContent = 'Delete Permanently';
            }
        });
    }
}

function initLayoutPreviewModal() {
    const openBtn = document.getElementById('open-landing-live-preview-btn');
    const modal = document.getElementById('landingLayoutPreviewModal');
    const closeBtn = document.getElementById('close-layout-preview-modal');
    const body = document.getElementById('landing-layout-preview-body');

    const closeModal = () => {
        if (modal) modal.style.display = 'none';
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }

    if (openBtn) {
        openBtn.addEventListener('click', () => {
            const enabled = landingItems.filter(i => i.enabled !== false);
            const heroes = enabled.filter(i => i.section === 'hero');
            const cats = enabled.filter(i => i.section === 'category');
            const showcases = enabled.filter(i => i.section !== 'hero' && i.section !== 'category');

            const renderPreviewRow = (title, items) => `
                <div style="margin-bottom:1.25rem;">
                    <h4 style="margin-bottom:0.6rem;color:#191B28;font-size:0.98rem;">${escapeHtml(title)} (${items.length})</h4>
                    ${items.length ? `
                        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:0.75rem;">
                            ${items.map((it, idx) => `
                                <div style="border:1px solid #E5E7EB;border-radius:10px;overflow:hidden;background:#FAFAF9;">
                                    <img src="${escapeHtml(it.imageUrl)}" alt="${escapeHtml(it.title)}" style="width:100%;height:110px;object-fit:cover;display:block;">
                                    <div style="padding:0.45rem 0.55rem;font-size:0.78rem;">
                                        <strong>#${idx + 1} ${escapeHtml(it.title || 'Untitled')}</strong>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    ` : '<p style="font-size:0.86rem;color:#6B7280;">No enabled items in this section.</p>'}
                </div>
            `;

            if (body) {
                body.innerHTML =
                    renderPreviewRow('Hero Showcase Order', heroes) +
                    renderPreviewRow('Category Feature Cards Order', cats) +
                    renderPreviewRow('Featured Landing Showcase Order', showcases);
            }
            if (modal) modal.style.display = 'flex';
        });
    }
}

function initLightbox() {
    const lightbox = document.getElementById('admin-gallery-lightbox');
    const closeBtn = document.getElementById('admin-lightbox-close');
    const prevBtn = document.getElementById('admin-lightbox-prev');
    const nextBtn = document.getElementById('admin-lightbox-next');

    if (closeBtn) closeBtn.addEventListener('click', closeLightbox);
    if (prevBtn) prevBtn.addEventListener('click', () => openLightbox(lightboxIdx - 1));
    if (nextBtn) nextBtn.addEventListener('click', () => openLightbox(lightboxIdx + 1));
    if (lightbox) {
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox) closeLightbox();
        });
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            ['addLandingModal', 'landingPreviewPublishModal', 'landingLayoutPreviewModal', 'landingDeleteModal', 'adminLogoutModal'].forEach(id => {
                const el = document.getElementById(id);
                if (el && el.style.display === 'flex') el.style.display = 'none';
            });
            if (lightbox && lightbox.style.display === 'flex') closeLightbox();
            return;
        }
        if (!lightbox || lightbox.style.display !== 'flex') return;
        if (e.key === 'ArrowLeft') openLightbox(lightboxIdx - 1);
        if (e.key === 'ArrowRight') openLightbox(lightboxIdx + 1);
    });
}

function openLightbox(index) {
    if (!landingItems.length) return;
    lightboxIdx = (index + landingItems.length) % landingItems.length;
    const item = landingItems[lightboxIdx];
    const lightbox = document.getElementById('admin-gallery-lightbox');
    const stage = document.getElementById('admin-lightbox-stage');
    const caption = document.getElementById('admin-lightbox-caption');
    const counter = document.getElementById('admin-lightbox-counter');
    if (!lightbox || !stage) return;

    stage.innerHTML = `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Landing artwork')}">`;
    if (caption) caption.textContent = item.caption ? `${item.title} — ${item.caption}` : (item.title || 'Landing image');
    if (counter) counter.textContent = `${lightboxIdx + 1} / ${landingItems.length}`;
    lightbox.style.display = 'flex';
}

function closeLightbox() {
    const lightbox = document.getElementById('admin-gallery-lightbox');
    if (lightbox) lightbox.style.display = 'none';
}

function showBanner(msg, isError) {
    const banner = document.getElementById('landing-action-banner');
    if (!banner) return;
    if (bannerTimer) {
        clearTimeout(bannerTimer);
        bannerTimer = null;
    }
    banner.textContent = msg;
    banner.className = `gallery-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
    banner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    bannerTimer = setTimeout(() => {
        banner.style.display = 'none';
    }, 5000);
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
