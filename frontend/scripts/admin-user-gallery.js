// Admin User Gallery Management JavaScript (Strictly isolated to /api/user-gallery)
const API_URL = '/api';

let galleryItems = [];
let galleryCategories = [];
let activeCategoryFilter = 'all';
let activeStatusFilter = 'all';
let pendingReplace = null;
let pendingDeleteAction = null;
let pendingRenameCategoryId = null;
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

    initStatusFilter();
    initCategoryForm();
    initRenameCategoryModal();
    initAddModal();
    initReplaceFlow();
    initDeleteModal();
    initLivePreviewModal();
    initLightbox();
    loadUserGalleryAdmin();
});

async function loadUserGalleryAdmin() {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }

    try {
        const res = await fetch(`${API_URL}/user-gallery/admin?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${adminToken}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json();
        galleryItems = data.success && Array.isArray(data.items) ? data.items : [];
        galleryCategories = data.success && Array.isArray(data.categories) ? data.categories : [];
        renderCategoriesManager();
        renderCategoryFilterPills();
        populateCategoryDropdowns();
        renderGalleryGrid();
    } catch (error) {
        console.error('Error loading user gallery:', error);
        showBanner('Unable to load user gallery management data.', true);
    }
}

function initStatusFilter() {
    const select = document.getElementById('ug-status-filter');
    if (select) {
        select.addEventListener('change', () => {
            activeStatusFilter = select.value || 'all';
            renderGalleryGrid();
        });
    }
}

function renderCategoriesManager() {
    const listEl = document.getElementById('ug-categories-list');
    if (!listEl) return;

    if (!galleryCategories.length) {
        listEl.innerHTML = '<p style="font-size:0.88rem;color:#6B7280;">No categories found.</p>';
        return;
    }

    listEl.innerHTML = galleryCategories.map(cat => {
        const count = galleryItems.filter(i => String(i.category || '').trim().toLowerCase() === cat.name.toLowerCase()).length;
        const isEnabled = cat.enabled !== false;
        return `
            <div class="category-chip-card ${isEnabled ? '' : 'is-disabled'}" data-cat-id="${escapeHtml(cat.id)}">
                <div class="category-chip-head">
                    <span class="category-chip-name">${escapeHtml(cat.name)}</span>
                    <span class="category-chip-count">${count} item${count === 1 ? '' : 's'}</span>
                </div>
                <div class="category-chip-actions">
                    <button type="button" class="btn-order-step js-cat-rename" data-cat-id="${escapeHtml(cat.id)}">Rename</button>
                    <button type="button" class="btn-toggle-status ${isEnabled ? '' : 'is-disabled-action'} js-cat-toggle" data-cat-id="${escapeHtml(cat.id)}">${isEnabled ? 'Disable' : 'Enable'}</button>
                    ${galleryCategories.length > 1 ? `<button type="button" class="btn-danger-sm js-cat-delete" data-cat-id="${escapeHtml(cat.id)}">Delete</button>` : ''}
                </div>
            </div>
        `;
    }).join('');

    listEl.querySelectorAll('.js-cat-rename').forEach(btn => {
        btn.addEventListener('click', () => {
            const cat = galleryCategories.find(c => c.id === btn.getAttribute('data-cat-id'));
            if (cat) openRenameCategoryModal(cat);
        });
    });

    listEl.querySelectorAll('.js-cat-toggle').forEach(btn => {
        btn.addEventListener('click', async () => {
            const cat = galleryCategories.find(c => c.id === btn.getAttribute('data-cat-id'));
            if (cat) await toggleCategory(cat, btn);
        });
    });

    listEl.querySelectorAll('.js-cat-delete').forEach(btn => {
        btn.addEventListener('click', () => {
            const cat = galleryCategories.find(c => c.id === btn.getAttribute('data-cat-id'));
            if (cat) openCategoryDeleteModal(cat);
        });
    });
}

function renderCategoryFilterPills() {
    const bar = document.getElementById('ug-category-filters');
    if (!bar) return;

    const pills = [
        { key: 'all', label: 'All Categories' },
        ...galleryCategories.map(c => ({ key: c.name.toLowerCase(), label: c.name }))
    ];

    if (activeCategoryFilter !== 'all' && !pills.some(p => p.key === activeCategoryFilter)) {
        activeCategoryFilter = 'all';
    }

    bar.innerHTML = pills.map(p => `
        <button type="button" class="cat-filter-pill ${activeCategoryFilter === p.key ? 'active' : ''}" data-category-filter="${escapeHtml(p.key)}">
            ${escapeHtml(p.label)}
        </button>
    `).join('');

    bar.querySelectorAll('.cat-filter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            activeCategoryFilter = btn.getAttribute('data-category-filter') || 'all';
            renderCategoryFilterPills();
            renderGalleryGrid();
        });
    });
}

function populateCategoryDropdowns() {
    const addSelect = document.getElementById('new-ug-category');
    if (!addSelect) return;
    const prev = addSelect.value;
    addSelect.innerHTML = galleryCategories.map(c => `
        <option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}${c.enabled === false ? ' (Disabled)' : ''}</option>
    `).join('');
    if (prev && galleryCategories.some(c => c.name === prev)) {
        addSelect.value = prev;
    }
}

function initCategoryForm() {
    const form = document.getElementById('add-ug-category-form');
    const input = document.getElementById('new-ug-category-name');
    if (!form || !input) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = input.value.trim();
        if (!name) return;
        const adminToken = getAdminToken();
        if (!adminToken) {
            redirectToAdminSignin();
            return;
        }

        try {
            const res = await fetch(`${API_URL}/user-gallery/categories`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({ name })
            });
            if (res.status === 401 || res.status === 403) {
                redirectToAdminSignin();
                return;
            }
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                throw new Error(data.message || 'Unable to create category');
            }
            input.value = '';
            showBanner(`Category "${name}" added.`, false);
            await loadUserGalleryAdmin();
        } catch (err) {
            showBanner(err.message || 'Error adding category.', true);
        }
    });
}

function openRenameCategoryModal(cat) {
    pendingRenameCategoryId = cat.id;
    const modal = document.getElementById('ugRenameCategoryModal');
    const input = document.getElementById('ug-rename-cat-input');
    if (input) input.value = cat.name;
    if (modal) modal.style.display = 'flex';
}

function initRenameCategoryModal() {
    const modal = document.getElementById('ugRenameCategoryModal');
    const closeBtn = document.getElementById('close-ug-rename-cat-modal');
    const cancelBtn = document.getElementById('cancel-ug-rename-cat-modal');
    const form = document.getElementById('ug-rename-cat-form');
    const input = document.getElementById('ug-rename-cat-input');

    const closeModal = () => {
        pendingRenameCategoryId = null;
        if (modal) modal.style.display = 'none';
    };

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
            if (!pendingRenameCategoryId) return;
            const nextName = (input?.value || '').trim();
            if (!nextName) return;

            const adminToken = getAdminToken();
            if (!adminToken) {
                redirectToAdminSignin();
                return;
            }

            try {
                const res = await fetch(`${API_URL}/user-gallery/categories/${encodeURIComponent(pendingRenameCategoryId)}`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${adminToken}`
                    },
                    body: JSON.stringify({ name: nextName })
                });
                if (res.status === 401 || res.status === 403) {
                    redirectToAdminSignin();
                    return;
                }
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Unable to rename category');
                }
                closeModal();
                showBanner('Category renamed cleanly across gallery items.', false);
                await loadUserGalleryAdmin();
            } catch (err) {
                showBanner(err.message || 'Error renaming category.', true);
            }
        });
    }
}

async function toggleCategory(cat, btn) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    if (btn) btn.disabled = true;

    try {
        const res = await fetch(`${API_URL}/user-gallery/categories/${encodeURIComponent(cat.id)}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ enabled: cat.enabled === false })
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to update category');
        }
        showBanner(`Category "${cat.name}" ${cat.enabled === false ? 'enabled' : 'disabled'}.`, false);
        await loadUserGalleryAdmin();
    } catch (err) {
        showBanner(err.message || 'Error toggling category.', true);
        if (btn) btn.disabled = false;
    }
}

function getFilteredItems() {
    return galleryItems.filter(item => {
        const isEnabled = item.enabled !== false;
        if (activeStatusFilter === 'enabled' && !isEnabled) return false;
        if (activeStatusFilter === 'disabled' && isEnabled) return false;
        if (activeCategoryFilter !== 'all') {
            return String(item.category || '').trim().toLowerCase() === activeCategoryFilter;
        }
        return true;
    });
}

function renderGalleryGrid() {
    const grid = document.getElementById('ug-gallery-grid');
    const countTag = document.getElementById('ug-count-tag');
    if (countTag) {
        const enabledTotal = galleryItems.filter(i => i.enabled !== false).length;
        countTag.textContent = `${enabledTotal} enabled / ${galleryItems.length} total`;
    }
    if (!grid) return;

    const visible = getFilteredItems();
    if (!visible.length) {
        grid.innerHTML = '<div class="empty-state"><p>No user gallery images match the selected filter. Click "+ Upload Gallery Image" to add one.</p></div>';
        return;
    }

    grid.innerHTML = visible.map(item => {
        const globalIdx = galleryItems.findIndex(i => i.id === item.id);
        const isEnabled = item.enabled !== false;
        const categoryOpts = galleryCategories.map(c => `
            <option value="${escapeHtml(c.name)}" ${String(item.category || '').toLowerCase() === c.name.toLowerCase() ? 'selected' : ''}>${escapeHtml(c.name)}</option>
        `).join('');

        return `
            <div class="gallery-item-card ${isEnabled ? '' : 'is-disabled'}" data-item-id="${escapeHtml(item.id)}">
                <div class="gallery-order-bar">
                    <span class="gallery-order-num">Gallery Order #${globalIdx + 1}</span>
                    <div class="gallery-order-btns">
                        <button type="button" class="btn-order-step" data-move-id="${escapeHtml(item.id)}" data-dir="-1" ${globalIdx === 0 ? 'disabled' : ''} title="Move earlier">↑</button>
                        <button type="button" class="btn-order-step" data-move-id="${escapeHtml(item.id)}" data-dir="1" ${globalIdx >= galleryItems.length - 1 ? 'disabled' : ''} title="Move later">↓</button>
                    </div>
                </div>
                <button type="button" class="gallery-thumb-btn" data-open-lightbox="${escapeHtml(item.id)}" title="Click for full view">
                    <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Gallery image')}">
                    <span class="gallery-slot-pill">${escapeHtml(item.category || 'Curated')}</span>
                    <span class="gallery-status-pill ${isEnabled ? 'is-enabled' : 'is-disabled'}">${isEnabled ? 'Enabled' : 'Disabled'}</span>
                </button>
                <div class="gallery-card-body">
                    <label class="gallery-card-label">Title</label>
                    <input type="text" class="gallery-card-input title-input" value="${escapeHtml(item.title || '')}" placeholder="Artwork title">
                    <label class="gallery-card-label">Caption</label>
                    <input type="text" class="gallery-card-input caption-input" value="${escapeHtml(item.caption || '')}" placeholder="Caption">
                    <label class="gallery-card-label">Category</label>
                    <select class="gallery-card-select category-select">${categoryOpts}</select>
                    <div class="gallery-card-actions">
                        <button type="button" class="btn-replace-img" data-replace-id="${escapeHtml(item.id)}">Replace Image</button>
                        <button type="button" class="btn-save-meta" data-save-id="${escapeHtml(item.id)}">Save Details</button>
                        <button type="button" class="btn-toggle-status ${isEnabled ? '' : 'is-disabled-action'}" data-toggle-id="${escapeHtml(item.id)}">${isEnabled ? 'Disable' : 'Enable'}</button>
                        <button type="button" class="btn-danger-sm" data-delete-id="${escapeHtml(item.id)}">Delete</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    bindCardEvents();
}

function bindCardEvents() {
    document.querySelectorAll('[data-open-lightbox]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-open-lightbox');
            const idx = galleryItems.findIndex(i => i.id === id);
            if (idx !== -1) openLightbox(idx);
        });
    });

    document.querySelectorAll('[data-move-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-move-id');
            const dir = parseInt(btn.getAttribute('data-dir'), 10) || 0;
            moveGalleryItem(id, dir);
        });
    });

    document.querySelectorAll('[data-replace-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-replace-id');
            const input = document.getElementById('replace-ug-file-input');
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
            const category = card?.querySelector('.category-select')?.value || 'Curated';
            await updateGalleryMetadata(id, { title, caption, category }, btn);
        });
    });

    document.querySelectorAll('[data-toggle-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-toggle-id');
            await toggleGalleryItem(id, btn);
        });
    });

    document.querySelectorAll('[data-delete-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-delete-id');
            openItemDeleteModal(id);
        });
    });
}

async function moveGalleryItem(itemId, delta) {
    const idx = galleryItems.findIndex(i => i.id === itemId);
    const swapIdx = idx + delta;
    if (idx === -1 || swapIdx < 0 || swapIdx >= galleryItems.length) return;

    const copy = galleryItems.slice();
    const [moved] = copy.splice(idx, 1);
    copy.splice(swapIdx, 0, moved);
    const orderedIds = copy.map(i => i.id);

    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }

    try {
        const res = await fetch(`${API_URL}/user-gallery/reorder`, {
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
            throw new Error(data.message || 'Unable to save gallery order');
        }
        galleryItems = Array.isArray(data.items) ? data.items : copy;
        renderGalleryGrid();
        showBanner('User gallery display order saved.', false);
    } catch (err) {
        showBanner(err.message || 'Error reordering user gallery.', true);
    }
}

async function toggleGalleryItem(itemId, btn) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    if (btn) btn.disabled = true;

    try {
        const res = await fetch(`${API_URL}/user-gallery/${encodeURIComponent(itemId)}/toggle`, {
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
            throw new Error(data.message || 'Failed to update visibility');
        }
        showBanner(data.message || 'Gallery visibility updated.', false);
        await loadUserGalleryAdmin();
    } catch (err) {
        showBanner(err.message || 'Error updating visibility.', true);
        if (btn) btn.disabled = false;
    }
}

async function updateGalleryMetadata(itemId, payload, btn) {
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
        const res = await fetch(`${API_URL}/user-gallery/${encodeURIComponent(itemId)}`, {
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
            throw new Error(data.message || 'Failed to save gallery details');
        }
        showBanner('User gallery artwork details saved.', false);
        await loadUserGalleryAdmin();
    } catch (err) {
        showBanner(err.message || 'Error saving changes.', true);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Save Details';
        }
    }
}

function initReplaceFlow() {
    const fileInput = document.getElementById('replace-ug-file-input');
    const modal = document.getElementById('ugPreviewPublishModal');
    const closeBtn = document.getElementById('close-ug-replace-modal');
    const cancelBtn = document.getElementById('cancel-ug-replace-modal');
    const confirmBtn = document.getElementById('confirm-ug-replace-btn');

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

            const existing = galleryItems.find(i => i.id === itemId);
            if (!existing) return;

            const card = Array.from(document.querySelectorAll('.gallery-item-card'))
                .find(c => c.getAttribute('data-item-id') === itemId);
            const title = card?.querySelector('.title-input')?.value.trim() || existing.title || '';
            const caption = card?.querySelector('.caption-input')?.value.trim() || existing.caption || '';
            const category = card?.querySelector('.category-select')?.value || existing.category || 'Curated';

            const previewUrl = URL.createObjectURL(file);
            pendingReplace = { itemId, file, title, caption, category, previewUrl };

            const curImg = document.getElementById('ug-replace-current-img');
            const newImg = document.getElementById('ug-replace-new-img');
            const metaEl = document.getElementById('ug-replace-preview-meta');

            if (curImg) curImg.src = existing.imageUrl || '';
            if (newImg) newImg.src = previewUrl;
            if (metaEl) {
                metaEl.innerHTML = `
                    <strong>${escapeHtml(title || 'Untitled')}</strong>
                    <span style="display:block;color:#6B7280;margin-top:0.2rem;">Category: ${escapeHtml(category)} · Status: ${existing.enabled !== false ? 'Enabled' : 'Disabled'}</span>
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
                fd.append('category', pendingReplace.category);

                const res = await fetch(`${API_URL}/user-gallery/${encodeURIComponent(pendingReplace.itemId)}`, {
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
                showBanner(data.message || 'User gallery image replaced and published.', false);
                await loadUserGalleryAdmin();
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
    const modal = document.getElementById('addUgModal');
    const openBtn = document.getElementById('open-add-ug-btn');
    const closeBtn = document.getElementById('close-add-ug-modal');
    const cancelBtn = document.getElementById('cancel-add-ug-modal');
    const form = document.getElementById('add-ug-form');

    const fileInput = document.getElementById('new-ug-file');
    const titleInput = document.getElementById('new-ug-title');
    const categoryInput = document.getElementById('new-ug-category');
    const captionInput = document.getElementById('new-ug-caption');
    const enabledInput = document.getElementById('new-ug-enabled');
    const previewBox = document.getElementById('add-ug-preview-box');
    const previewImg = document.getElementById('add-ug-preview-img');
    const previewTitle = document.getElementById('add-ug-preview-title');
    const previewCat = document.getElementById('add-ug-preview-category');
    const previewCaption = document.getElementById('add-ug-preview-caption');

    let addObjectUrl = '';

    const refreshPreview = () => {
        if (!previewBox) return;
        const hasFile = Boolean(fileInput?.files?.[0]);
        if (!hasFile) {
            previewBox.style.display = 'none';
            return;
        }
        previewBox.style.display = 'block';
        if (previewTitle) previewTitle.textContent = (titleInput?.value || '').trim() || 'Gallery Artwork';
        if (previewCat) previewCat.textContent = `${categoryInput?.value || 'Curated'} · ${enabledInput?.checked ? 'Enabled' : 'Disabled'}`;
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

    [titleInput, categoryInput, captionInput, enabledInput].forEach(el => {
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
            const submitBtn = document.getElementById('submit-add-ug-btn');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Publishing...';
            }

            try {
                const fd = new FormData();
                fd.append('image', file);
                fd.append('title', titleInput?.value.trim() || 'Gallery Artwork');
                fd.append('category', categoryInput?.value || 'Curated');
                fd.append('caption', captionInput?.value.trim() || '');
                fd.append('enabled', enabledInput?.checked ? 'true' : 'false');

                const res = await fetch(`${API_URL}/user-gallery`, {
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
                    throw new Error(data.message || 'Failed to upload gallery image');
                }
                closeModal();
                showBanner('New user gallery image published.', false);
                await loadUserGalleryAdmin();
            } catch (err) {
                showBanner(err.message || 'Error uploading gallery image.', true);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Publish to User Gallery';
                }
            }
        });
    }
}

function openItemDeleteModal(itemId) {
    const item = galleryItems.find(i => i.id === itemId);
    if (!item) return;

    const modal = document.getElementById('ugDeleteModal');
    const heading = document.getElementById('ug-delete-modal-heading');
    const thumb = document.getElementById('ug-delete-thumb');
    const title = document.getElementById('ug-delete-title');
    const desc = document.getElementById('ug-delete-desc');

    if (heading) heading.textContent = 'Delete User Gallery Image';
    if (thumb) {
        thumb.src = item.imageUrl || '';
        thumb.style.display = 'block';
    }
    if (title) title.textContent = item.title || 'Gallery image';
    if (desc) desc.textContent = 'This deletes the artwork ONLY from the Customer & Artist Gallery. Landing page images are unaffected.';

    pendingDeleteAction = async () => {
        const adminToken = getAdminToken();
        if (!adminToken) {
            redirectToAdminSignin();
            return;
        }
        const res = await fetch(`${API_URL}/user-gallery/${encodeURIComponent(itemId)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to delete gallery image');
        }
        showBanner('User gallery image deleted.', false);
        await loadUserGalleryAdmin();
    };

    if (modal) modal.style.display = 'flex';
}

function openCategoryDeleteModal(cat) {
    const modal = document.getElementById('ugDeleteModal');
    const heading = document.getElementById('ug-delete-modal-heading');
    const thumb = document.getElementById('ug-delete-thumb');
    const title = document.getElementById('ug-delete-title');
    const desc = document.getElementById('ug-delete-desc');

    if (heading) heading.textContent = 'Delete Gallery Category';
    if (thumb) thumb.style.display = 'none';
    if (title) title.textContent = `Category: ${cat.name}`;
    if (desc) desc.textContent = 'Artworks currently in this category will automatically be reassigned to another active category.';

    pendingDeleteAction = async () => {
        const adminToken = getAdminToken();
        if (!adminToken) {
            redirectToAdminSignin();
            return;
        }
        const res = await fetch(`${API_URL}/user-gallery/categories/${encodeURIComponent(cat.id)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to delete category');
        }
        showBanner('Category deleted and artworks reassigned cleanly.', false);
        await loadUserGalleryAdmin();
    };

    if (modal) modal.style.display = 'flex';
}

function initDeleteModal() {
    const modal = document.getElementById('ugDeleteModal');
    const closeBtn = document.getElementById('close-ug-delete-modal');
    const cancelBtn = document.getElementById('cancel-ug-delete-modal');
    const confirmBtn = document.getElementById('confirm-ug-delete-btn');

    const closeModal = () => {
        pendingDeleteAction = null;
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
            if (typeof pendingDeleteAction !== 'function') return;
            confirmBtn.disabled = true;
            confirmBtn.textContent = 'Deleting...';
            try {
                await pendingDeleteAction();
                closeModal();
            } catch (err) {
                showBanner(err.message || 'Error completing deletion.', true);
            } finally {
                confirmBtn.disabled = false;
                confirmBtn.textContent = 'Delete Permanently';
            }
        });
    }
}

function initLivePreviewModal() {
    const openBtn = document.getElementById('open-ug-live-preview-btn');
    const modal = document.getElementById('ugLivePreviewModal');
    const closeBtn = document.getElementById('close-ug-live-preview');
    const body = document.getElementById('ug-live-preview-body');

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
            const disabledCats = new Set(
                galleryCategories.filter(c => c.enabled === false).map(c => c.name.toLowerCase())
            );
            const liveItems = galleryItems.filter(i => {
                if (i.enabled === false) return false;
                const cat = String(i.category || '').trim().toLowerCase();
                if (cat && disabledCats.has(cat)) return false;
                if (activeCategoryFilter !== 'all' && cat !== activeCategoryFilter) return false;
                return true;
            });

            if (body) {
                body.innerHTML = liveItems.length
                    ? `
                        <p style="margin-bottom:0.85rem;font-size:0.88rem;color:#4B5563;">
                            Showing <strong>${liveItems.length}</strong> visible gallery artwork${liveItems.length === 1 ? '' : 's'} as rendered for customers &amp; artists${activeCategoryFilter !== 'all' ? ` in "${escapeHtml(activeCategoryFilter)}"` : ''}.
                        </p>
                        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:0.85rem;">
                            ${liveItems.map((it, idx) => `
                                <div style="border:1px solid #E5E7EB;border-radius:10px;overflow:hidden;background:#FAFAF9;">
                                    <img src="${escapeHtml(it.imageUrl)}" alt="${escapeHtml(it.title)}" style="width:100%;height:125px;object-fit:cover;display:block;">
                                    <div style="padding:0.5rem 0.6rem;font-size:0.8rem;">
                                        <strong>#${idx + 1} ${escapeHtml(it.title || 'Artwork')}</strong>
                                        <div style="color:#6B7280;">${escapeHtml(it.category || 'Curated')}</div>
                                    </div>
                                </div>
                            `).join('')}
                        </div>
                    `
                    : '<p style="font-size:0.9rem;color:#6B7280;">No enabled gallery artworks match this category filter.</p>';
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
            ['addUgModal', 'ugPreviewPublishModal', 'ugLivePreviewModal', 'ugRenameCategoryModal', 'ugDeleteModal', 'adminLogoutModal'].forEach(id => {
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
    if (!galleryItems.length) return;
    lightboxIdx = (index + galleryItems.length) % galleryItems.length;
    const item = galleryItems[lightboxIdx];
    const lightbox = document.getElementById('admin-gallery-lightbox');
    const stage = document.getElementById('admin-lightbox-stage');
    const caption = document.getElementById('admin-lightbox-caption');
    const counter = document.getElementById('admin-lightbox-counter');
    if (!lightbox || !stage) return;

    stage.innerHTML = `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Artwork')}">`;
    if (caption) caption.textContent = item.caption ? `${item.title} (${item.category || 'Curated'}) — ${item.caption}` : `${item.title || 'Gallery'} (${item.category || 'Curated'})`;
    if (counter) counter.textContent = `${lightboxIdx + 1} / ${galleryItems.length}`;
    lightbox.style.display = 'flex';
}

function closeLightbox() {
    const lightbox = document.getElementById('admin-gallery-lightbox');
    if (lightbox) lightbox.style.display = 'none';
}

function showBanner(msg, isError) {
    const banner = document.getElementById('ug-action-banner');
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
