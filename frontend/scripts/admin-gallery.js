// Admin Gallery Management JavaScript
const API_URL = '/api';

let galleryItems = [];
let pendingReplaceItemId = null;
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

    initReplaceInput();
    initAddModal();
    initLightbox();
    loadGalleryItems();
});

async function loadGalleryItems() {
    try {
        const res = await fetch(`${API_URL}/gallery?_t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        galleryItems = data.success && Array.isArray(data.items) ? data.items : [];
        renderGallerySections();
    } catch (error) {
        console.error('Error loading gallery items:', error);
        showBanner('Unable to load gallery items.', true);
    }
}

function renderGallerySections() {
    const slotsGrid = document.getElementById('landing-slots-grid');
    const communityGrid = document.getElementById('community-gallery-grid');

    const landingSlots = galleryItems.filter(i => i.section === 'hero' || i.section === 'category');
    const communityItems = galleryItems.filter(i => i.section === 'gallery');

    if (slotsGrid) {
        slotsGrid.innerHTML = landingSlots.length
            ? landingSlots.map(item => buildGalleryCardHtml(item, true)).join('')
            : '<div class="empty-state"><p>No showcase slots found.</p></div>';
    }

    if (communityGrid) {
        communityGrid.innerHTML = communityItems.length
            ? communityItems.map(item => buildGalleryCardHtml(item, false)).join('')
            : '<div class="empty-state"><p>No community gallery images yet. Click "+ Add Gallery Image" to upload one.</p></div>';
    }

    bindCardEvents();
}

function buildGalleryCardHtml(item, isSlot) {
    const slotLabel = isSlot
        ? (item.section === 'hero' ? `Hero Slot (${item.slot})` : `Category (${item.title})`)
        : (item.category || 'Gallery');

    return `
        <div class="gallery-item-card" data-item-id="${escapeHtml(item.id)}">
            <button type="button" class="gallery-thumb-btn" data-open-lightbox="${escapeHtml(item.id)}" title="Click for full view">
                <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Gallery image')}">
                <span class="gallery-slot-pill">${escapeHtml(slotLabel)}</span>
            </button>
            <div class="gallery-card-body">
                <input type="text" class="gallery-card-input title-input" value="${escapeHtml(item.title || '')}" placeholder="Artwork title">
                <input type="text" class="gallery-card-input caption-input" value="${escapeHtml(item.caption || '')}" placeholder="Caption">
                <div class="gallery-card-actions">
                    <button type="button" class="btn-replace-img" data-replace-id="${escapeHtml(item.id)}">Replace Image</button>
                    <button type="button" class="btn-save-meta" data-save-id="${escapeHtml(item.id)}">Save Text</button>
                    <button type="button" class="btn-danger-sm" data-delete-id="${escapeHtml(item.id)}">${isSlot ? 'Reset' : 'Delete'}</button>
                </div>
            </div>
        </div>
    `;
}

function bindCardEvents() {
    document.querySelectorAll('[data-open-lightbox]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-open-lightbox');
            const idx = galleryItems.findIndex(i => i.id === id);
            if (idx !== -1) openLightbox(idx);
        });
    });

    document.querySelectorAll('[data-replace-id]').forEach(btn => {
        btn.addEventListener('click', () => {
            pendingReplaceItemId = btn.getAttribute('data-replace-id');
            const input = document.getElementById('replace-gallery-file-input');
            if (input) {
                input.value = '';
                input.click();
            }
        });
    });

    document.querySelectorAll('[data-save-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-save-id');
            const card = btn.closest('.gallery-item-card');
            const title = card?.querySelector('.title-input')?.value.trim() || '';
            const caption = card?.querySelector('.caption-input')?.value.trim() || '';
            await updateGalleryMetadata(id, title, caption, btn);
        });
    });

    document.querySelectorAll('[data-delete-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-delete-id');
            await deleteOrResetGalleryItem(id, btn);
        });
    });
}

function initReplaceInput() {
    const fileInput = document.getElementById('replace-gallery-file-input');
    if (!fileInput) return;

    fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file || !pendingReplaceItemId) return;

        const itemId = pendingReplaceItemId;
        pendingReplaceItemId = null;

        const adminToken = getAdminToken();
        if (!adminToken) {
            redirectToAdminSignin();
            return;
        }
        const replaceBtn = Array.from(document.querySelectorAll('[data-replace-id]'))
            .find(b => b.getAttribute('data-replace-id') === itemId);
        if (replaceBtn) {
            replaceBtn.disabled = true;
            replaceBtn.textContent = 'Replacing...';
        }

        try {
            const card = Array.from(document.querySelectorAll('.gallery-item-card'))
                .find(c => c.getAttribute('data-item-id') === itemId);
            const title = card?.querySelector('.title-input')?.value.trim();
            const caption = card?.querySelector('.caption-input')?.value.trim();

            const fd = new FormData();
            fd.append('image', file);
            if (title !== undefined) fd.append('title', title);
            if (caption !== undefined) fd.append('caption', caption);

            const res = await fetch(`${API_URL}/gallery/${encodeURIComponent(itemId)}`, {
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
                throw new Error(data.message || 'Failed to replace image');
            }

            showBanner(data.message || 'Gallery image replaced and published immediately.', false);
            await loadGalleryItems();
        } catch (err) {
            showBanner(err.message || 'Error replacing image.', true);
        } finally {
            fileInput.value = '';
            if (replaceBtn) {
                replaceBtn.disabled = false;
                replaceBtn.textContent = 'Replace Image';
            }
        }
    });
}

async function updateGalleryMetadata(itemId, title, caption, btn) {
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
        const res = await fetch(`${API_URL}/gallery/${encodeURIComponent(itemId)}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ title, caption })
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Failed to update text');
        }
        showBanner('Gallery details saved.', false);
        await loadGalleryItems();
    } catch (err) {
        showBanner(err.message || 'Error saving changes.', true);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Save Text';
        }
    }
}

async function deleteOrResetGalleryItem(itemId, btn) {
    const adminToken = getAdminToken();
    if (!adminToken) {
        redirectToAdminSignin();
        return;
    }
    const originalLabel = btn ? btn.textContent : 'Delete';
    if (btn) {
        btn.disabled = true;
        btn.textContent = originalLabel.trim().toLowerCase() === 'reset' ? 'Resetting...' : 'Deleting...';
    }

    try {
        const res = await fetch(`${API_URL}/gallery/${encodeURIComponent(itemId)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${adminToken}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to remove image');
        }
        showBanner(data.message || 'Gallery updated.', false);
        await loadGalleryItems();
    } catch (err) {
        showBanner(err.message || 'Error updating gallery.', true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = originalLabel;
        }
    }
}

function initAddModal() {
    const modal = document.getElementById('addGalleryModal');
    const openBtn = document.getElementById('open-add-gallery-btn');
    const closeBtn = document.getElementById('close-add-gallery-modal');
    const cancelBtn = document.getElementById('cancel-add-gallery-modal');
    const form = document.getElementById('add-gallery-form');

    const closeModal = () => {
        if (modal) modal.style.display = 'none';
        if (form) form.reset();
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
            const file = document.getElementById('new-gallery-file')?.files?.[0];
            if (!file) return;

            const adminToken = getAdminToken();
            if (!adminToken) {
                redirectToAdminSignin();
                return;
            }
            const submitBtn = document.getElementById('submit-add-gallery-btn');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Uploading...';
            }

            try {
                const fd = new FormData();
                fd.append('image', file);
                fd.append('title', document.getElementById('new-gallery-title').value.trim());
                fd.append('category', document.getElementById('new-gallery-category').value);
                fd.append('caption', document.getElementById('new-gallery-caption').value.trim());

                const res = await fetch(`${API_URL}/gallery`, {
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
                    throw new Error(data.message || 'Failed to upload image');
                }
                closeModal();
                showBanner('New gallery image published.', false);
                await loadGalleryItems();
            } catch (err) {
                showBanner(err.message || 'Error uploading image.', true);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Upload Image';
                }
            }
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
        if (!lightbox || lightbox.style.display !== 'flex') return;
        if (e.key === 'Escape') closeLightbox();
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
    if (caption) caption.textContent = item.caption ? `${item.title} — ${item.caption}` : (item.title || 'Gallery');
    if (counter) counter.textContent = `${lightboxIdx + 1} / ${galleryItems.length}`;
    lightbox.style.display = 'flex';
}

function closeLightbox() {
    const lightbox = document.getElementById('admin-gallery-lightbox');
    if (lightbox) lightbox.style.display = 'none';
}

function showBanner(msg, isError) {
    const banner = document.getElementById('gallery-action-banner');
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
