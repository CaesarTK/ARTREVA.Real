// Artist Profile & Studio JavaScript
const API_URL = '/api';

let currentArtist = null;
let isOwnProfile = false;
let selectedAvatarChoice = '';
let pendingAvatarFile = null;
let lightboxItems = [];
let lightboxIndex = 0;

document.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const artistId = urlParams.get('id');

    initLightbox();
    initEditProfileModal();
    initAddWorkUpload();

    if (artistId) {
        loadPublicArtistProfile(artistId);
    } else {
        loadOwnArtistProfile();
    }

    loadGalleryShowcase();
});

async function loadPublicArtistProfile(id) {
    try {
        const res = await fetch(`${API_URL}/artists/${encodeURIComponent(id)}?_t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();

        if (!res.ok || !data.success || !data.artist) {
            showBanner(data.message || 'Artist profile not found.', true);
            document.getElementById('artist-name').textContent = 'Artist not found';
            document.getElementById('portfolio-grid').innerHTML = '';
            return;
        }

        const storedUser = JSON.parse(localStorage.getItem('user') || '{}');
        isOwnProfile = Boolean(storedUser.id && storedUser.id === data.artist.user_id);
        renderArtist(data.artist);
    } catch (error) {
        console.error('Error loading artist profile:', error);
        showBanner('Unable to load artist profile.', true);
    }
}

async function loadOwnArtistProfile() {
    const token = localStorage.getItem('token');
    if (!token) {
        window.location.href = 'client-dashboard.html';
        return;
    }

    try {
        const res = await fetch(`${API_URL}/artists/me?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        const data = await res.json();

        if (!res.ok || !data.success || !data.artist) {
            window.location.href = 'client-dashboard.html';
            return;
        }

        isOwnProfile = true;
        renderArtist(data.artist);
    } catch (error) {
        console.error('Error loading own artist profile:', error);
        showBanner('Unable to load your artist studio.', true);
    }
}

function renderArtist(artist) {
    currentArtist = artist;
    const name = artist.user_profiles?.full_name || artist.account_name || 'Artreva Artist';
    const avatarUrl = artist.avatar_url || artist.user_profiles?.avatar_url || '';
    const specialties = Array.isArray(artist.specialties) && artist.specialties.length > 0
        ? artist.specialties.join(', ')
        : 'Graphite & charcoal';
    const location = artist.state || 'Nigeria';

    document.getElementById('artist-name').textContent = name;
    document.getElementById('artist-location').textContent = `${location} · ${specialties}`;
    document.getElementById('stat-experience').textContent = `${artist.years_of_experience ?? 0} yrs`;
    document.getElementById('stat-status').textContent = artist.application_status === 'approved'
        ? (artist.is_available === false ? 'Unavailable' : 'Available')
        : (artist.application_status || 'Pending');
    document.getElementById('stat-completed').textContent = String(artist.completed_orders ?? 0);
    document.getElementById('artist-bio').textContent = artist.bio || 'Hand-drawn realistic commissions made to order.';

    renderAvatarInto(document.getElementById('artist-avatar-display'), avatarUrl, name);

    const editBtn = document.getElementById('open-profile-editor-btn');
    const addWorkBtn = document.getElementById('add-work-btn');
    const publicActions = document.getElementById('public-artist-actions');
    const bottomNav = document.getElementById('artist-bottom-nav');
    const backLink = document.getElementById('back-link');
    const avatarDisplay = document.getElementById('artist-avatar-display');

    if (isOwnProfile) {
        if (backLink) backLink.style.display = 'none';
        if (editBtn) editBtn.style.display = 'inline-flex';
        if (addWorkBtn && artist.application_status === 'approved') addWorkBtn.style.display = 'inline-flex';
        if (publicActions) publicActions.style.display = 'none';
        if (bottomNav) bottomNav.style.display = 'flex';
        if (avatarDisplay && editBtn) {
            avatarDisplay.style.cursor = 'pointer';
            avatarDisplay.title = 'Click to add or change your profile image';
            avatarDisplay.onclick = () => editBtn.click();
        }
        if (!avatarUrl && (!Array.isArray(artist.portfolio_files) || artist.portfolio_files.length === 0)) {
            showBanner('Welcome to your Artist Portal! Add your profile image and upload your works so users can discover and message you.', false);
        }
    } else {
        if (backLink) backLink.style.display = 'inline-flex';
        if (editBtn) editBtn.style.display = 'none';
        if (addWorkBtn) addWorkBtn.style.display = 'none';
        if (bottomNav) bottomNav.style.display = 'none';
        if (avatarDisplay) {
            avatarDisplay.style.cursor = 'default';
            avatarDisplay.onclick = null;
        }
        if (publicActions) {
            publicActions.style.display = 'flex';
            const msgBtn = document.getElementById('message-artist-btn');
            const reqBtn = document.getElementById('request-commission-btn');
            if (msgBtn) msgBtn.href = `messages.html?to=${encodeURIComponent(artist.user_id || artist.id)}`;
            if (reqBtn) reqBtn.href = `request-commission.html?artistId=${encodeURIComponent(artist.id)}`;
        }
    }

    renderPortfolioGrid(artist.portfolio_files || [], name);
}

function renderAvatarInto(container, avatarUrl, name) {
    if (!container) return;
    if (avatarUrl) {
        container.innerHTML = `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;">`;
    } else {
        const initial = (name || 'A').charAt(0).toUpperCase();
        container.innerHTML = `<span>${escapeHtml(initial)}</span>`;
    }
}

function renderPortfolioGrid(files, artistName) {
    const grid = document.getElementById('portfolio-grid');
    if (!grid) return;

    if (!Array.isArray(files) || files.length === 0) {
        grid.innerHTML = `<div class="portfolio-empty-card">${isOwnProfile ? 'Upload your first artwork using "+ Add artwork" to showcase your work.' : 'No portfolio works uploaded yet.'}</div>`;
        return;
    }

    grid.innerHTML = files.map((file, idx) => {
        const isVideo = file.file_type === 'video' || /\.(mp4|mov|avi|mkv)(\?|$)/i.test(file.file_path || '');
        const deleteBtn = isOwnProfile
            ? `<button type="button" class="portfolio-delete-btn" data-file-id="${escapeHtml(file.id)}" title="Remove work">&times;</button>`
            : '';
        const catHtml = file.category ? `<span class="portfolio-work-cat">${escapeHtml(file.category)}</span>` : '';
        const sizeHtml = file.size ? `<span class="portfolio-work-size">${escapeHtml(file.size)}</span>` : '';
        const descHtml = file.description ? `<p class="portfolio-work-desc">${escapeHtml(file.description)}</p>` : '';
        const detailsBlock = (catHtml || sizeHtml || descHtml)
            ? `<div class="portfolio-work-info">
                    ${(catHtml || sizeHtml) ? `<div class="portfolio-work-meta-row">${catHtml}${sizeHtml}</div>` : ''}
                    ${descHtml}
               </div>`
            : '';

        if (isVideo) {
            return `
                <div class="portfolio-item portfolio-media-card" data-portfolio-idx="${idx}">
                    ${deleteBtn}
                    <div class="portfolio-media-frame">
                        <video src="${escapeHtml(file.file_path)}" muted playsinline class="portfolio-media-el"></video>
                        <span class="portfolio-type-label">Video · Click for full view</span>
                    </div>
                    ${detailsBlock}
                </div>
            `;
        }
        return `
            <div class="portfolio-item portfolio-media-card" data-portfolio-idx="${idx}">
                ${deleteBtn}
                <div class="portfolio-media-frame">
                    <img src="${escapeHtml(file.file_path)}" alt="${escapeHtml(file.category || artistName)} work" class="portfolio-media-el" loading="lazy">
                </div>
                ${detailsBlock}
            </div>
        `;
    }).join('');

    const portfolioAsLightboxItems = files.map((f, idx) => {
        const parts = [`${artistName} — Work ${idx + 1}`];
        if (f.category) parts.push(`Category: ${f.category}`);
        if (f.size) parts.push(`Size: ${f.size}`);
        if (f.description) parts.push(f.description);
        return {
            url: f.file_path,
            type: (f.file_type === 'video' || /\.(mp4|mov|avi|mkv)(\?|$)/i.test(f.file_path || '')) ? 'video' : 'image',
            title: `${artistName} — Work ${idx + 1}`,
            caption: parts.join(' · ')
        };
    });

    grid.querySelectorAll('.portfolio-media-card').forEach(card => {
        card.addEventListener('click', (e) => {
            if (e.target.closest('.portfolio-delete-btn')) return;
            const idx = parseInt(card.getAttribute('data-portfolio-idx'), 10) || 0;
            openLightboxWithList(portfolioAsLightboxItems, idx);
        });
    });

    grid.querySelectorAll('.portfolio-delete-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const fileId = btn.getAttribute('data-file-id');
            if (fileId) await deleteArtistWork(fileId);
        });
    });
}

async function loadGalleryShowcase() {
    const grid = document.getElementById('artist-gallery-grid');
    const section = document.getElementById('artist-gallery-section');
    if (!grid || !section) return;

    try {
        const res = await fetch(`${API_URL}/gallery?_t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        const items = data.success && Array.isArray(data.items) ? data.items.filter(i => i.imageUrl) : [];

        if (items.length === 0) {
            section.style.display = 'none';
            return;
        }

        section.style.display = 'block';
        const galleryItemsForLightbox = items.map(i => ({
            url: i.imageUrl,
            type: 'image',
            title: i.title || 'Artreva Gallery',
            caption: i.caption || i.title || ''
        }));

        grid.innerHTML = items.map((item, idx) => `
            <button type="button" class="gallery-showcase-tile" data-gallery-idx="${idx}">
                <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Gallery image')}" loading="lazy">
                <span class="gallery-showcase-caption">${escapeHtml(item.title || 'Artwork')}</span>
            </button>
        `).join('');

        grid.querySelectorAll('.gallery-showcase-tile').forEach(tile => {
            tile.addEventListener('click', () => {
                const idx = parseInt(tile.getAttribute('data-gallery-idx'), 10) || 0;
                openLightboxWithList(galleryItemsForLightbox, idx);
            });
        });
    } catch (error) {
        console.error('Error loading gallery showcase:', error);
    }
}

function initLightbox() {
    const lightbox = document.getElementById('gallery-lightbox');
    const closeBtn = document.getElementById('lightbox-close-btn');
    const prevBtn = document.getElementById('lightbox-prev-btn');
    const nextBtn = document.getElementById('lightbox-next-btn');
    if (!lightbox) return;

    if (closeBtn) closeBtn.addEventListener('click', closeLightbox);
    if (prevBtn) prevBtn.addEventListener('click', () => stepLightbox(-1));
    if (nextBtn) nextBtn.addEventListener('click', () => stepLightbox(1));

    lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox) closeLightbox();
    });

    document.addEventListener('keydown', (e) => {
        if (lightbox.style.display !== 'flex') return;
        if (e.key === 'Escape') closeLightbox();
        if (e.key === 'ArrowLeft') stepLightbox(-1);
        if (e.key === 'ArrowRight') stepLightbox(1);
    });
}

function openLightboxWithList(items, startIdx) {
    if (!Array.isArray(items) || items.length === 0) return;
    lightboxItems = items;
    lightboxIndex = (startIdx + items.length) % items.length;
    const item = lightboxItems[lightboxIndex];

    const lightbox = document.getElementById('gallery-lightbox');
    const stage = document.getElementById('lightbox-stage');
    const caption = document.getElementById('lightbox-caption');
    const counter = document.getElementById('lightbox-counter');
    if (!lightbox || !stage) return;

    if (item.type === 'video') {
        stage.innerHTML = `<video src="${escapeHtml(item.url)}" controls autoplay style="max-width:92vw;max-height:80vh;border-radius:12px;"></video>`;
    } else {
        stage.innerHTML = `<img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.title || 'Artwork')}">`;
    }

    if (caption) caption.textContent = item.caption || item.title || '';
    if (counter) counter.textContent = `${lightboxIndex + 1} / ${lightboxItems.length}`;
    lightbox.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function stepLightbox(delta) {
    if (!lightboxItems.length) return;
    openLightboxWithList(lightboxItems, lightboxIndex + delta);
}

function closeLightbox() {
    const lightbox = document.getElementById('gallery-lightbox');
    const stage = document.getElementById('lightbox-stage');
    if (stage) stage.innerHTML = '';
    if (lightbox) lightbox.style.display = 'none';
    document.body.style.overflow = '';
}

function initEditProfileModal() {
    const openBtn = document.getElementById('open-profile-editor-btn');
    const modal = document.getElementById('editArtistModal');
    const closeBtn = document.getElementById('close-edit-artist-modal');
    const cancelBtn = document.getElementById('cancel-edit-artist-modal');
    const uploadInput = document.getElementById('artist-avatar-upload');
    const form = document.getElementById('edit-artist-form');
    const suggestionBtns = document.querySelectorAll('#artist-suggested-avatars .suggested-avatar-option');

    if (openBtn) {
        openBtn.addEventListener('click', () => {
            if (!currentArtist) return;
            pendingAvatarFile = null;
            selectedAvatarChoice = currentArtist.avatar_url || currentArtist.user_profiles?.avatar_url || '';

            document.getElementById('edit-artist-name').value = currentArtist.user_profiles?.full_name || currentArtist.account_name || '';
            document.getElementById('edit-artist-specialties').value = Array.isArray(currentArtist.specialties) ? currentArtist.specialties.join(', ') : '';
            document.getElementById('edit-artist-bio').value = currentArtist.bio || '';

            updateModalAvatarPreview(selectedAvatarChoice, document.getElementById('edit-artist-name').value);
            suggestionBtns.forEach(btn => {
                btn.classList.toggle('selected', btn.getAttribute('data-avatar') === selectedAvatarChoice);
            });

            if (modal) modal.style.display = 'flex';
        });
    }

    const closeModal = () => {
        if (modal) modal.style.display = 'none';
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });
    }

    suggestionBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            pendingAvatarFile = null;
            if (uploadInput) uploadInput.value = '';
            selectedAvatarChoice = btn.getAttribute('data-avatar') || '';
            suggestionBtns.forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            updateModalAvatarPreview(selectedAvatarChoice, document.getElementById('edit-artist-name').value);
        });
    });

    if (uploadInput) {
        uploadInput.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            pendingAvatarFile = file;
            suggestionBtns.forEach(b => b.classList.remove('selected'));
            const reader = new FileReader();
            reader.onload = (ev) => {
                updateModalAvatarPreview(ev.target.result, document.getElementById('edit-artist-name').value);
            };
            reader.readAsDataURL(file);
        });
    }

    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const token = localStorage.getItem('token');
            const saveBtn = document.getElementById('save-artist-profile-btn');
            if (!token) return;

            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = 'Saving...';
            }

            try {
                let finalAvatarUrl = selectedAvatarChoice;

                if (pendingAvatarFile) {
                    const fd = new FormData();
                    fd.append('avatar', pendingAvatarFile);
                    const upRes = await fetch(`${API_URL}/artists/avatar`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${token}` },
                        body: fd
                    });
                    const upData = await upRes.json();
                    if (!upRes.ok || !upData.success) {
                        throw new Error(upData.message || 'Unable to upload profile image');
                    }
                    finalAvatarUrl = upData.avatarUrl;
                }

                const fullName = document.getElementById('edit-artist-name').value.trim();
                const specialties = document.getElementById('edit-artist-specialties').value
                    .split(',')
                    .map(s => s.trim())
                    .filter(Boolean);
                const bio = document.getElementById('edit-artist-bio').value.trim();

                const res = await fetch(`${API_URL}/artists/profile`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({
                        fullName,
                        specialties,
                        bio,
                        avatarUrl: finalAvatarUrl
                    })
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Failed to update profile');
                }

                // Sync localStorage user
                const storedUser = JSON.parse(localStorage.getItem('user') || '{}');
                localStorage.setItem('user', JSON.stringify({
                    ...storedUser,
                    fullName: data.artist?.user_profiles?.full_name || fullName,
                    avatarUrl: finalAvatarUrl
                }));

                closeModal();
                renderArtist(data.artist);
                showBanner('Artist profile and avatar updated successfully.', false);
            } catch (err) {
                showBanner(err.message || 'Error saving profile.', true);
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.textContent = 'Save changes';
                }
            }
        });
    }
}

function updateModalAvatarPreview(url, name) {
    const preview = document.getElementById('modal-avatar-preview');
    renderAvatarInto(preview, url, name);
}

function initAddWorkUpload() {
    const addBtn = document.getElementById('add-work-btn');
    const modal = document.getElementById('uploadWorkModal');
    const closeBtn = document.getElementById('close-upload-work-modal');
    const cancelBtn = document.getElementById('cancel-upload-work-modal');
    const form = document.getElementById('upload-work-form');
    const fileInput = document.getElementById('work-file-input');
    const previewEl = document.getElementById('work-file-preview');
    const categorySelect = document.getElementById('work-category-select');
    const customCatGroup = document.getElementById('work-custom-category-group');
    const customCatInput = document.getElementById('work-custom-category-input');
    const sizeInput = document.getElementById('work-size-input');
    const descInput = document.getElementById('work-description-input');
    const submitBtn = document.getElementById('upload-work-submit-btn');

    if (!addBtn || !modal || !form || !fileInput) return;

    const resetModal = () => {
        form.reset();
        if (previewEl) {
            previewEl.innerHTML = '';
            previewEl.style.display = 'none';
        }
        if (customCatGroup) customCatGroup.style.display = 'none';
        if (customCatInput) customCatInput.required = false;
    };

    const closeModal = () => {
        modal.style.display = 'none';
        resetModal();
    };

    addBtn.addEventListener('click', () => {
        resetModal();
        modal.style.display = 'flex';
    });

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    if (categorySelect && customCatGroup && customCatInput) {
        categorySelect.addEventListener('change', () => {
            const isCustom = categorySelect.value === 'Custom';
            customCatGroup.style.display = isCustom ? 'block' : 'none';
            customCatInput.required = isCustom;
            if (!isCustom) customCatInput.value = '';
        });
    }

    if (fileInput && previewEl) {
        fileInput.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) {
                previewEl.innerHTML = '';
                previewEl.style.display = 'none';
                return;
            }
            const reader = new FileReader();
            if (file.type.startsWith('video/')) {
                previewEl.innerHTML = `<div style="padding:0.75rem; font-size:0.88rem; color:#2B2D42;">Selected video: <strong>${escapeHtml(file.name)}</strong></div>`;
                previewEl.style.display = 'block';
            } else {
                reader.onload = (ev) => {
                    previewEl.innerHTML = `<img src="${ev.target.result}" alt="Artwork preview" style="width:100%; max-height:180px; object-fit:cover; border-radius:10px; display:block;">`;
                    previewEl.style.display = 'block';
                };
                reader.readAsDataURL(file);
            }
        });
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const file = fileInput.files?.[0];
        if (!file) {
            showBanner('Please select an image or video file.', true);
            return;
        }

        const token = localStorage.getItem('token');
        if (!token) return;

        const chosenCategory = categorySelect?.value === 'Custom'
            ? (customCatInput?.value || '').trim()
            : (categorySelect?.value || '').trim();
        const sizeVal = (sizeInput?.value || '').trim();
        const descVal = (descInput?.value || '').trim();

        if (!chosenCategory || !sizeVal || !descVal) {
            showBanner('Please provide artwork category, size, and description.', true);
            return;
        }

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Uploading...';
        }

        try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('category', chosenCategory);
            fd.append('size', sizeVal);
            fd.append('description', descVal);

            const res = await fetch(`${API_URL}/artists/works`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` },
                body: fd
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.message || 'Failed to upload artwork');
            }
            closeModal();
            showBanner('Artwork added to your portfolio.', false);
            await loadOwnArtistProfile();
        } catch (err) {
            showBanner(err.message || 'Error uploading artwork.', true);
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Upload Artwork';
            }
        }
    });
}

async function deleteArtistWork(fileId) {
    const token = localStorage.getItem('token');
    if (!token) return;

    try {
        const res = await fetch(`${API_URL}/artists/works/${encodeURIComponent(fileId)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to remove artwork');
        }
        showBanner('Artwork removed from portfolio.', false);
        await loadOwnArtistProfile();
    } catch (err) {
        showBanner(err.message || 'Error removing artwork.', true);
    }
}

function showBanner(msg, isError) {
    const banner = document.getElementById('artist-profile-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.className = `inline-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
    setTimeout(() => {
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
