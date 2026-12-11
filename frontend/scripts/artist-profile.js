// Artist Profile & Studio JavaScript
const API_URL = '/api';

let currentArtist = null;
let isOwnProfile = false;
let selectedAvatarChoice = '';
let pendingAvatarFile = null;
let lightboxItems = [];
let lightboxIndex = 0;
let artistCommissions = [];
let artistCommissionRatePercent = 10;
let activeQuoteCommissionId = null;
let activeDeliverOrderId = null;
let activeArtistDisputeOrderId = null;

document.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    const artistId = urlParams.get('id');

    initLightbox();
    initEditProfileModal();
    initAddWorkUpload();
    initQuoteCommissionModal();
    initDeliverOrderModal();
    initArtistDisputeModal();
    initWalletForms();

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
        const data = await res.json().catch(() => ({}));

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
    const rawToken = localStorage.getItem('token');
    const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';
    if (!token) {
        window.location.href = 'signin.html';
        return;
    }

    try {
        const res = await fetch(`${API_URL}/artists/me?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            window.location.replace('signin.html');
            return;
        }
        const data = await res.json().catch(() => ({}));

        if (res.status === 404) {
            window.location.replace('client-dashboard.html?noArtistRedirect=1');
            return;
        }

        if (!res.ok || !data.success || !data.artist) {
            showBanner(data.message || 'Unable to load your artist studio right now.', true);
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
    const studioTopLinks = document.getElementById('studio-top-links');
    const publicTopLinks = document.getElementById('public-top-links');
    const brandLink = document.getElementById('atelier-brand-link');

    if (isOwnProfile) {
        if (backLink) backLink.style.display = 'none';
        if (studioTopLinks) studioTopLinks.style.display = 'flex';
        if (publicTopLinks) publicTopLinks.style.display = 'none';
        if (brandLink) brandLink.href = 'artist-profile.html';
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
        if (artist.application_status === 'approved') {
            loadArtistCommissions();
            loadArtistWallet().then(() => {
                const tab = new URLSearchParams(window.location.search).get('tab');
                if (tab === 'earnings' || tab === 'wallet') {
                    const el = document.getElementById('artist-wallet-section');
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            });
        }
    } else {
        if (backLink) backLink.style.display = 'inline-flex';
        if (studioTopLinks) studioTopLinks.style.display = 'none';
        if (publicTopLinks) publicTopLinks.style.display = 'flex';
        if (brandLink) brandLink.href = 'client-dashboard.html';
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
            const reportBtn = document.getElementById('report-artist-btn');
            if (msgBtn) msgBtn.href = `messages.html?to=${encodeURIComponent(artist.user_id || artist.id)}`;
            if (reqBtn) reqBtn.href = `request-commission.html?artistId=${encodeURIComponent(artist.id)}`;
            if (reportBtn) {
                reportBtn.onclick = () => {
                    if (!window.ArtrevaSafety) return;
                    const token = localStorage.getItem('token');
                    if (!token) {
                        showBanner('Please sign in to report an account.', true);
                        return;
                    }
                    window.ArtrevaSafety.openReportModal({
                        reportedUserId: artist.user_id || '',
                        reportedArtistId: artist.id || '',
                        reportedName: name,
                        token,
                        onSubmitted: () => showBanner('Safety report submitted to Artreva Admin for review.', false)
                    });
                };
            }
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
                    <img src="${escapeHtml(file.file_path)}" alt="${escapeHtml(file.category || artistName)} work" class="portfolio-media-el" loading="lazy" referrerpolicy="no-referrer">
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
                <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Gallery image')}" loading="lazy" referrerpolicy="no-referrer">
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

function formatNaira(amount) {
    return `₦${Math.max(0, Math.round(Number(amount) || 0)).toLocaleString()}`;
}

function parseBudgetNumber(rawBudget) {
    const cleaned = String(rawBudget || '').replace(/,/g, '');
    const nums = cleaned.match(/\d+/g);
    if (!nums || nums.length === 0) return 0;
    return parseInt(nums[nums.length - 1], 10) || 0;
}

function getArtistCommissionStage(c) {
    const fin = c.financial || {};
    if (fin.disputeStatus === 'open') return { text: 'Disputed — Escrow On Hold', cls: 'declined' };
    if (fin.escrowStatus === 'refunded') return { text: 'Refunded to Customer', cls: 'declined' };
    if (fin.escrowStatus === 'released') return { text: 'Escrow Released to Wallet', cls: 'completed' };
    if (fin.customerConfirmedAt || fin.escrowStatus === 'release_requested') return { text: 'Customer Confirmed — Release Pending', cls: 'accepted' };
    if (fin.delivery?.deliveredAt) return { text: 'Completed & Delivered', cls: 'completed' };
    if (fin.paymentStatus === 'confirmed') return { text: 'Payment Confirmed (In Escrow)', cls: 'accepted' };
    if (fin.quotation?.status === 'accepted') return { text: 'Quotation Accepted — Awaiting Payment', cls: 'pending' };
    if (fin.quotation?.status === 'quoted') return { text: 'Quotation Sent', cls: 'pending' };
    if (c.status === 'declined') return { text: 'Declined', cls: 'declined' };
    return { text: 'Pending Quotation', cls: 'pending' };
}

async function loadArtistCommissions() {
    const section = document.getElementById('artist-commissions-section');
    const listEl = document.getElementById('artist-commissions-list');
    const countEl = document.getElementById('artist-commissions-count');
    const safetyEl = document.getElementById('studio-commissions-safety-notice');
    const token = localStorage.getItem('token');
    if (!section || !listEl || !token) return;

    section.style.display = 'block';
    if (safetyEl && window.ArtrevaSafety) {
        safetyEl.innerHTML = window.ArtrevaSafety.renderSafetyNoticeMarkup(true);
    }

    try {
        const res = await fetch(`${API_URL}/commissions/artist?_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        artistCommissions = (data.success && Array.isArray(data.commissions)) ? data.commissions : [];
        if (typeof data.commissionRatePercent === 'number') {
            artistCommissionRatePercent = data.commissionRatePercent;
        }
        if (countEl) {
            const pendingCount = artistCommissions.filter(c => !c.financial?.quotation && c.status === 'pending').length;
            countEl.textContent = pendingCount > 0
                ? `${pendingCount} awaiting quotation · ${artistCommissions.length} total`
                : `${artistCommissions.length} order${artistCommissions.length === 1 ? '' : 's'}`;
        }
        renderArtistCommissions();
    } catch (_err) {
        listEl.innerHTML = '<div class="portfolio-empty-card">Unable to load commission requests right now.</div>';
    }
}

function renderArtistCommissions() {
    const listEl = document.getElementById('artist-commissions-list');
    if (!listEl) return;

    if (artistCommissions.length === 0) {
        listEl.innerHTML = '<div class="portfolio-empty-card">No commission requests yet. When a client sends a request and reference photo, it appears here for you to send an official quotation.</div>';
        return;
    }

    listEl.innerHTML = artistCommissions.map(c => {
        const fin = c.financial || {};
        const stage = getArtistCommissionStage(c);
        const totalAmt = Number(fin.agreedPriceNgn || fin.quotation?.amountNgn || c.agreed_price || c.total_amount || 0);
        const isPaid = fin.paymentStatus === 'confirmed';
        const isDelivered = Boolean(fin.delivery?.deliveredAt);
        const isDisputed = fin.disputeStatus === 'open';
        const isReleased = fin.escrowStatus === 'released' || fin.escrowStatus === 'refunded';

        let paymentNoticeHtml = '';
        if (!fin.quotation && c.status !== 'declined') {
            paymentNoticeHtml = `<div class="comm-policy-pill">Inspect the reference photo and send an official Artreva quotation. Customers pay 100% upfront into escrow once they accept.</div>`;
        } else if (fin.quotation && !isPaid) {
            const accepted = fin.quotation.status === 'accepted';
            paymentNoticeHtml = `<div class="comm-policy-pill waiting">Quotation: <strong>${formatNaira(totalAmt)}</strong> (${escapeHtml(fin.quotation.turnaround || '1-2 weeks')}) · ${accepted ? 'Customer accepted quotation — waiting for full upfront escrow confirmation before starting work.' : 'Waiting for customer to accept quotation and pay full agreed price into escrow.'}</div>`;
        } else if (isPaid && !isDelivered && !isDisputed) {
            paymentNoticeHtml = `<div class="comm-policy-pill paid">Payment Confirmed in Escrow (<strong>${formatNaira(totalAmt)}</strong> credited to your Pending Earnings). Complete the artwork and submit delivery confirmation.</div>`;
        } else if (isPaid && isDelivered && !fin.customerConfirmedAt && !isDisputed) {
            paymentNoticeHtml = `<div class="comm-policy-pill waiting">Marked Completed &amp; Delivered. Waiting for customer satisfaction confirmation to trigger escrow release.</div>`;
        } else if (fin.customerConfirmedAt && fin.escrowStatus !== 'released' && !isDisputed) {
            paymentNoticeHtml = `<div class="comm-policy-pill waiting">Customer confirmed satisfaction. Funds move from Pending Earnings to Available Balance once the escrow provider confirms release.</div>`;
        } else if (fin.escrowStatus === 'released') {
            paymentNoticeHtml = `<div class="comm-policy-pill paid">Escrow Released! Net earnings (<strong>${formatNaira(fin.artistNetAmountNgn || 0)}</strong> after ${fin.commissionRatePercent ?? artistCommissionRatePercent}% Artreva commission) added to Available Balance.</div>`;
        } else if (isDisputed) {
            paymentNoticeHtml = `<div class="comm-policy-pill" style="background:#FEF2F2;color:#991B1B;border-color:#FECACA;">Dispute Open (${escapeHtml(fin.disputeReference || '')}). Funds remain on hold until Artreva Admin resolves the dispute.</div>`;
        }

        let actionsHtml = '';
        if (!isPaid && c.status !== 'declined') {
            actionsHtml += `<button type="button" class="btn-card-primary artist-quote-comm-btn" data-comm-id="${escapeHtml(c.id)}">${fin.quotation ? 'Update Quotation' : 'Send Official Quotation'}</button>`;
            if (c.status === 'pending') {
                actionsHtml += `<button type="button" class="btn-card-secondary btn-card-danger artist-decline-comm-btn" data-comm-id="${escapeHtml(c.id)}">Decline</button>`;
            }
        }
        if (isPaid && !isDelivered && !isDisputed && !isReleased) {
            actionsHtml += `<button type="button" class="btn-card-primary btn-card-success artist-deliver-comm-btn" data-comm-id="${escapeHtml(c.id)}">Mark Completed &amp; Delivered</button>`;
        }
        if (isPaid && !isDisputed && !isReleased) {
            actionsHtml += `<button type="button" class="btn-card-secondary btn-card-danger artist-dispute-comm-btn" data-comm-id="${escapeHtml(c.id)}">Open Dispute</button>`;
        }

        return `
            <div class="order-card artist-comm-card">
                <div class="order-card-header">
                    <div>
                        <strong class="artist-comm-title">${escapeHtml(c.client_name || 'Client')} · ${escapeHtml(c.size)}</strong>
                        <div class="artist-comm-meta">
                            Proposed budget: ${escapeHtml(c.budget)} · Needed by: ${escapeHtml(c.deadline)}
                        </div>
                    </div>
                    <span class="artist-comm-status-text ${escapeHtml(stage.cls)}">${escapeHtml(stage.text)}</span>
                </div>
                ${c.notes ? `<p class="artist-comm-notes">${escapeHtml(c.notes)}</p>` : ''}
                ${c.reference_photo_url ? `
                    <div style="margin:0.65rem 0;">
                        <button type="button" class="comm-ref-thumb-btn" data-ref-url="${escapeHtml(c.reference_photo_url)}" data-client="${escapeHtml(c.client_name || 'Client')}" title="Click to inspect reference photo">
                            <img src="${escapeHtml(c.reference_photo_url)}" alt="Client reference photo" referrerpolicy="no-referrer">
                            <span>Click to inspect reference</span>
                        </button>
                    </div>
                ` : '<p class="artist-comm-meta">No reference photo attached.</p>'}
                ${paymentNoticeHtml}
                <div class="artist-comm-actions">
                    ${actionsHtml}
                    <a href="messages.html?to=${encodeURIComponent(c.client_id)}" class="btn-card-secondary" style="text-decoration:none;">Message Client</a>
                    <button type="button" class="btn-card-secondary btn-card-danger artist-report-client-btn" data-client-id="${escapeHtml(c.client_id || '')}" data-client-name="${escapeHtml(c.client_name || 'Client')}" data-comm-id="${escapeHtml(c.id)}">Report</button>
                </div>
            </div>
        `;
    }).join('');

    listEl.querySelectorAll('.comm-ref-thumb-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const url = btn.getAttribute('data-ref-url');
            const client = btn.getAttribute('data-client') || 'Client';
            if (url) {
                openLightboxWithList([{
                    url,
                    type: 'image',
                    title: `Reference photo from ${client}`,
                    caption: `Reference photo submitted by ${client}`
                }], 0);
            }
        });
    });

    listEl.querySelectorAll('.artist-quote-comm-btn').forEach(btn => {
        btn.addEventListener('click', () => openQuoteCommissionModal(btn.getAttribute('data-comm-id')));
    });

    listEl.querySelectorAll('.artist-deliver-comm-btn').forEach(btn => {
        btn.addEventListener('click', () => openDeliverOrderModal(btn.getAttribute('data-comm-id')));
    });

    listEl.querySelectorAll('.artist-dispute-comm-btn').forEach(btn => {
        btn.addEventListener('click', () => openArtistDisputeModal(btn.getAttribute('data-comm-id')));
    });

    listEl.querySelectorAll('.artist-decline-comm-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-comm-id');
            if (id) await updateArtistCommissionStatus(id, { status: 'declined' });
        });
    });

    listEl.querySelectorAll('.artist-report-client-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!window.ArtrevaSafety) return;
            window.ArtrevaSafety.openReportModal({
                reportedUserId: btn.getAttribute('data-client-id') || '',
                reportedName: btn.getAttribute('data-client-name') || 'Client',
                orderId: btn.getAttribute('data-comm-id') || '',
                token: localStorage.getItem('token'),
                onSubmitted: () => showBanner('Safety report submitted to Artreva Admin.', false)
            });
        });
    });
}

function initQuoteCommissionModal() {
    const modal = document.getElementById('quoteCommissionModal');
    const closeBtn = document.getElementById('close-quote-comm-modal');
    const cancelBtn = document.getElementById('cancel-quote-comm-modal');
    const priceInput = document.getElementById('quote-agreed-price');
    const form = document.getElementById('quote-commission-form');

    if (!modal || !form) return;
    const closeModal = () => {
        modal.style.display = 'none';
        activeQuoteCommissionId = null;
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    if (priceInput) {
        priceInput.addEventListener('input', updateQuoteEscrowPreview);
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeQuoteCommissionId) return;
        const token = localStorage.getItem('token');
        const amountNgn = Number(priceInput?.value || 0);
        const turnaround = document.getElementById('quote-turnaround')?.value.trim() || '1-2 weeks';
        const scopeNotes = document.getElementById('quote-scope-notes')?.value.trim() || '';
        const submitBtn = document.getElementById('confirm-quote-comm-btn');

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Sending Quotation...';
        }

        try {
            const res = await fetch(`${API_URL}/commissions/${encodeURIComponent(activeQuoteCommissionId)}/quote`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ amountNgn, turnaround, scopeNotes })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showBanner(data.message || 'Unable to send official quotation.', true);
                return;
            }
            closeModal();
            showBanner(data.message || 'Official quotation sent to customer.', false);
            await loadArtistCommissions();
        } catch (_err) {
            showBanner('Unable to connect to server.', true);
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Send Official Quotation';
            }
        }
    });
}

function updateQuoteEscrowPreview() {
    const priceInput = document.getElementById('quote-agreed-price');
    const previewEl = document.getElementById('quote-escrow-preview');
    if (!priceInput || !previewEl) return;
    const total = Math.max(0, Math.round(Number(priceInput.value) || 0));
    const commissionAmt = Math.round((total * artistCommissionRatePercent) / 100);
    const netAmt = Math.max(0, total - commissionAmt);
    previewEl.innerHTML = `
        Customer pays <strong>100% upfront (${formatNaira(total)})</strong> into Artreva's escrow provider (partial payments disabled).<br>
        Estimated Artreva commission (${artistCommissionRatePercent}% deducted on release): <strong>${formatNaira(commissionAmt)}</strong> · Your Net Earnings: <strong>${formatNaira(netAmt)}</strong>
    `;
}

function openQuoteCommissionModal(commId) {
    const comm = artistCommissions.find(c => c.id === commId);
    const modal = document.getElementById('quoteCommissionModal');
    const summaryEl = document.getElementById('quote-comm-summary');
    const priceInput = document.getElementById('quote-agreed-price');
    const turnInput = document.getElementById('quote-turnaround');
    const scopeInput = document.getElementById('quote-scope-notes');
    if (!comm || !modal) return;

    activeQuoteCommissionId = comm.id;
    const parsedPrice = comm.financial?.quotation?.amountNgn || comm.agreed_price || comm.total_amount || parseBudgetNumber(comm.budget) || 25000;
    if (priceInput) priceInput.value = String(parsedPrice);
    if (turnInput) turnInput.value = comm.financial?.quotation?.turnaround || '1-2 weeks';
    if (scopeInput) scopeInput.value = comm.financial?.quotation?.scopeNotes || '';

    if (summaryEl) {
        summaryEl.innerHTML = `
            <div style="display:flex;gap:0.85rem;align-items:flex-start;background:#F8FAFC;padding:0.75rem;border-radius:12px;">
                ${comm.reference_photo_url ? `<img src="${escapeHtml(comm.reference_photo_url)}" alt="Reference" style="width:78px;height:78px;object-fit:cover;border-radius:10px;flex-shrink:0;">` : ''}
                <div style="font-size:0.88rem;color:#2B2D42;">
                    <div style="font-weight:700;margin-bottom:0.2rem;">${escapeHtml(comm.client_name || 'Client')} · ${escapeHtml(comm.size)}</div>
                    <div style="color:#6B6B7B;">Proposed Budget: ${escapeHtml(comm.budget)} · Needed by: ${escapeHtml(comm.deadline)}</div>
                    ${comm.notes ? `<div style="margin-top:0.35rem;color:#374151;">${escapeHtml(comm.notes)}</div>` : ''}
                </div>
            </div>
        `;
    }

    updateQuoteEscrowPreview();
    modal.style.display = 'flex';
}

function initDeliverOrderModal() {
    const modal = document.getElementById('deliverOrderModal');
    const closeBtn = document.getElementById('close-deliver-modal');
    const cancelBtn = document.getElementById('cancel-deliver-modal');
    const form = document.getElementById('deliver-order-form');
    if (!modal || !form) return;

    const closeModal = () => {
        modal.style.display = 'none';
        activeDeliverOrderId = null;
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeDeliverOrderId) return;
        const token = localStorage.getItem('token');
        const deliveryNote = document.getElementById('deliver-note')?.value.trim() || '';
        const proofUrl = document.getElementById('deliver-proof-url')?.value.trim() || '';
        const submitBtn = document.getElementById('confirm-deliver-btn');

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Recording Delivery...';
        }

        try {
            const res = await fetch(`${API_URL}/commissions/${encodeURIComponent(activeDeliverOrderId)}/deliver`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ deliveryNote, proofUrl })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showBanner(data.message || 'Unable to record delivery confirmation.', true);
                return;
            }
            closeModal();
            showBanner(data.message || 'Delivery confirmation recorded!', false);
            await Promise.all([loadArtistCommissions(), loadArtistWallet()]);
        } catch (_err) {
            showBanner('Unable to connect to server.', true);
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Confirm Delivery';
            }
        }
    });
}

function openDeliverOrderModal(commId) {
    const comm = artistCommissions.find(c => c.id === commId);
    const modal = document.getElementById('deliverOrderModal');
    const summaryEl = document.getElementById('deliver-order-summary');
    const noteEl = document.getElementById('deliver-note');
    const proofEl = document.getElementById('deliver-proof-url');
    if (!comm || !modal) return;

    activeDeliverOrderId = comm.id;
    if (summaryEl) summaryEl.textContent = `Order for ${comm.client_name || 'Client'} (${comm.size}) · Escrow Held: ${formatNaira(comm.financial?.agreedPriceNgn || comm.agreed_price || 0)}`;
    if (noteEl) noteEl.value = '';
    if (proofEl) proofEl.value = '';
    modal.style.display = 'flex';
}

function initArtistDisputeModal() {
    const modal = document.getElementById('artistDisputeModal');
    const closeBtn = document.getElementById('close-artist-dispute-modal');
    const cancelBtn = document.getElementById('cancel-artist-dispute-modal');
    const form = document.getElementById('artist-dispute-form');
    if (!modal || !form) return;

    const closeModal = () => {
        modal.style.display = 'none';
        activeArtistDisputeOrderId = null;
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeArtistDisputeOrderId) return;
        const token = localStorage.getItem('token');
        const reason = document.getElementById('artist-dispute-reason')?.value.trim() || '';
        const submitBtn = document.getElementById('submit-artist-dispute-btn');

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Submitting...';
        }

        try {
            const res = await fetch(`${API_URL}/commissions/${encodeURIComponent(activeArtistDisputeOrderId)}/dispute`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ reason })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showBanner(data.message || 'Unable to open dispute.', true);
                return;
            }
            closeModal();
            showBanner(data.message || 'Dispute opened.', false);
            await loadArtistCommissions();
        } catch (_err) {
            showBanner('Unable to connect to server.', true);
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Submit Dispute';
            }
        }
    });
}

function openArtistDisputeModal(commId) {
    const comm = artistCommissions.find(c => c.id === commId);
    const modal = document.getElementById('artistDisputeModal');
    const summaryEl = document.getElementById('artist-dispute-summary');
    const reasonEl = document.getElementById('artist-dispute-reason');
    if (!comm || !modal) return;

    activeArtistDisputeOrderId = comm.id;
    if (summaryEl) summaryEl.textContent = `Order for ${comm.client_name || 'Client'} (${comm.size})`;
    if (reasonEl) reasonEl.value = '';
    modal.style.display = 'flex';
}

async function updateArtistCommissionStatus(commId, payload) {
    const token = localStorage.getItem('token');
    if (!token) return false;

    try {
        const res = await fetch(`${API_URL}/commissions/${encodeURIComponent(commId)}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to update commission status.', true);
            return false;
        }
        showBanner(data.message || 'Commission status updated.', false);
        await loadArtistCommissions();
        return true;
    } catch (_err) {
        showBanner('Unable to connect to server.', true);
        return false;
    }
}

async function loadArtistWallet() {
    const section = document.getElementById('artist-wallet-section');
    const token = localStorage.getItem('token');
    if (!section || !token) return;

    section.style.display = 'block';
    try {
        const res = await fetch(`${API_URL}/wallet/me?_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (!res.ok || !data.success || !data.wallet) return;

        if (typeof data.commissionRatePercent === 'number') {
            artistCommissionRatePercent = data.commissionRatePercent;
        }
        renderArtistWallet(data);
    } catch (err) {
        console.error('Load wallet error:', err);
    }
}

function renderArtistWallet(data) {
    const w = data.wallet || {};
    const withdrawals = Array.isArray(data.withdrawals) ? data.withdrawals : [];
    const provider = data.providerStatus || {};

    const rateBadge = document.getElementById('wallet-commission-rate-badge');
    if (rateBadge) {
        rateBadge.textContent = `Artreva Commission: ${data.commissionRatePercent ?? artistCommissionRatePercent}% on confirmed release`;
    }

    const providerNotice = document.getElementById('wallet-provider-notice');
    if (providerNotice) {
        if (provider.configured) {
            providerNotice.innerHTML = `<div class="safety-banner-title">Escrow &amp; Payout Provider Connected (${escapeHtml(provider.providerName || 'Escrow Provider')})</div><p style="margin:0;font-size:0.84rem;">Pending Earnings clear to Available Balance automatically when verified release webhooks arrive.</p>`;
        } else {
            providerNotice.innerHTML = `<div class="safety-banner-title">Escrow &amp; Payout Provider Pending Configuration</div><p style="margin:0;font-size:0.84rem;">Your internal earnings wallet is active. Bank verification and live payouts require escrow provider credentials on the server.</p>`;
        }
    }

    const setTxt = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    };

    setTxt('wallet-pending-val', formatNaira(w.pendingEarnings || 0));
    setTxt('wallet-available-val', formatNaira(w.availableBalance || 0));
    setTxt('wallet-total-val', formatNaira(w.totalEarnings || 0));
    setTxt('wallet-withdrawn-val', formatNaira(w.totalWithdrawn || 0));
    setTxt('wallet-pending-payout-sub', `In payout queue: ${formatNaira(w.pendingWithdrawalBalance || 0)}`);

    const bankBadge = document.getElementById('wallet-bank-status-badge');
    const bankNote = document.getElementById('wallet-bank-status-note');
    const isVerified = w.bankVerificationStatus === 'Verified';
    if (bankBadge) {
        bankBadge.textContent = isVerified ? 'Verified' : (w.bankVerificationStatus || 'Unverified');
        bankBadge.className = `wallet-bank-status ${isVerified ? 'verified' : 'unverified'}`;
    }
    if (bankNote && w.bankVerificationNote) {
        bankNote.textContent = w.bankVerificationNote;
    }

    const bankNameInput = document.getElementById('wallet-bank-name');
    const accNumInput = document.getElementById('wallet-account-number');
    const accNameInput = document.getElementById('wallet-account-name');
    if (w.bankAccount) {
        if (bankNameInput && !bankNameInput.value) bankNameInput.value = w.bankAccount.bankName || '';
        if (accNumInput && !accNumInput.value) accNumInput.value = w.bankAccount.accountNumber || '';
        if (accNameInput && !accNameInput.value) accNameInput.value = w.bankAccount.accountName || '';
    }

    const withdrawListEl = document.getElementById('wallet-withdrawals-list');
    if (withdrawListEl) {
        if (withdrawals.length === 0) {
            withdrawListEl.innerHTML = '<p style="font-size:0.84rem;color:var(--text-gray);">No withdrawals requested yet.</p>';
        } else {
            withdrawListEl.innerHTML = `
                <table class="wallet-history-table">
                    <thead>
                        <tr><th>Reference</th><th>Bank</th><th>Amount</th><th>Status</th><th>Date</th></tr>
                    </thead>
                    <tbody>
                        ${withdrawals.map(wd => `
                            <tr>
                                <td><code>${escapeHtml(wd.reference)}</code></td>
                                <td>${escapeHtml(wd.bankAccount?.bankName || '')} ${escapeHtml(wd.bankAccount?.accountNumberMasked || '')}</td>
                                <td><strong>${formatNaira(wd.amountNgn)}</strong></td>
                                <td><span class="wallet-status-pill ${escapeHtml(String(wd.status || '').toLowerCase())}">${escapeHtml(wd.status)}</span></td>
                                <td>${wd.createdAt ? new Date(wd.createdAt).toLocaleDateString() : '—'}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;
        }
    }

    const txListEl = document.getElementById('wallet-transactions-list');
    const txs = Array.isArray(w.transactions) ? w.transactions : [];
    if (txListEl) {
        if (txs.length === 0) {
            txListEl.innerHTML = '<p style="font-size:0.84rem;color:var(--text-gray);">No wallet transactions recorded yet.</p>';
        } else {
            txListEl.innerHTML = `
                <table class="wallet-history-table">
                    <thead>
                        <tr><th>Date</th><th>Description</th><th>Reference</th><th>Gross</th><th>Commission</th><th>Net</th><th>Status</th></tr>
                    </thead>
                    <tbody>
                        ${txs.map(tx => `
                            <tr>
                                <td>${tx.createdAt ? new Date(tx.createdAt).toLocaleDateString() : '—'}</td>
                                <td>${escapeHtml(tx.label || tx.type)}</td>
                                <td><code>${escapeHtml(tx.reference || '—')}</code></td>
                                <td>${formatNaira(tx.grossAmountNgn || 0)}</td>
                                <td>${tx.commissionAmountNgn ? formatNaira(tx.commissionAmountNgn) : '—'}</td>
                                <td><strong>${formatNaira(tx.netAmountNgn || 0)}</strong></td>
                                <td><span class="wallet-status-pill ${escapeHtml(String(tx.status || '').toLowerCase())}">${escapeHtml(tx.status || '')}</span></td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            `;
        }
    }
}

function initWalletForms() {
    const bankForm = document.getElementById('wallet-bank-form');
    const verifyBtn = document.getElementById('verify-bank-btn');
    const withdrawForm = document.getElementById('wallet-withdraw-form');

    if (bankForm) {
        bankForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const token = localStorage.getItem('token');
            const saveBtn = document.getElementById('save-bank-btn');
            const bankName = document.getElementById('wallet-bank-name')?.value.trim() || '';
            const accountNumber = document.getElementById('wallet-account-number')?.value.trim() || '';
            const accountName = document.getElementById('wallet-account-name')?.value.trim() || '';

            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = 'Saving...';
            }

            try {
                const res = await fetch(`${API_URL}/wallet/bank-account`, {
                    method: 'PUT',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({ bankName, accountNumber, accountName })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    showBanner(data.message || 'Unable to save bank details.', true);
                    return;
                }
                showBanner(data.message || 'Bank account details saved.', false);
                await loadArtistWallet();
            } catch (_err) {
                showBanner('Unable to connect to server.', true);
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.textContent = 'Save Bank Details';
                }
            }
        });
    }

    if (verifyBtn) {
        verifyBtn.addEventListener('click', async () => {
            const token = localStorage.getItem('token');
            verifyBtn.disabled = true;
            verifyBtn.textContent = 'Verifying...';
            try {
                const res = await fetch(`${API_URL}/wallet/bank-account/verify`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    showBanner(data.message || 'Unable to verify bank account right now.', true);
                    return;
                }
                showBanner(data.message || 'Bank account verified successfully!', false);
                await loadArtistWallet();
            } catch (_err) {
                showBanner('Unable to connect to server.', true);
            } finally {
                verifyBtn.disabled = false;
                verifyBtn.textContent = 'Verify Bank Account';
            }
        });
    }

    if (withdrawForm) {
        withdrawForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const token = localStorage.getItem('token');
            const amountInput = document.getElementById('wallet-withdraw-amount');
            const submitBtn = document.getElementById('request-withdraw-btn');
            const amountNgn = Number(amountInput?.value || 0);

            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Submitting Withdrawal...';
            }

            try {
                const res = await fetch(`${API_URL}/wallet/withdraw`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({ amountNgn })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    showBanner(data.message || 'Unable to submit withdrawal request.', true);
                    return;
                }
                if (amountInput) amountInput.value = '';
                showBanner(data.message || 'Withdrawal request submitted!', false);
                await loadArtistWallet();
            } catch (_err) {
                showBanner('Unable to connect to server.', true);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Request Withdrawal';
                }
            }
        });
    }
}

