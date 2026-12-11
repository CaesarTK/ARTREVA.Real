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
let paystackBanksList = [];
let paystackBanksLoaded = false;
let activeBankCategory = 'all';
let isEditingBankAccount = false;
let verifiedBankPayload = null;
let resolveDebounceTimer = null;
let resolveRequestSeq = 0;
let artistSubscriptionState = null;
let subscriptionCallbackHandled = false;

function safeParseJson(raw, fallback = {}) {
    try {
        return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
        return fallback;
    }
}

function getCleanToken() {
    const raw = localStorage.getItem('token');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function redirectToSignin(noticeMessage = '') {
    try {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        if (noticeMessage) {
            sessionStorage.setItem('authNotice', noticeMessage);
        }
    } catch (_e) {}
    window.location.replace('signin.html');
}

function handleAuthFailure(res, data) {
    if (res && (res.status === 401 || res.status === 403)) {
        redirectToSignin(data?.message || 'Your session expired or your account requires sign-in.');
        return true;
    }
    return false;
}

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
    initSubscriptionModal();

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
            const nameEl = document.getElementById('artist-name');
            const gridEl = document.getElementById('portfolio-grid');
            if (nameEl) nameEl.textContent = 'Artist not found';
            if (gridEl) gridEl.innerHTML = '';
            return;
        }

        const storedUser = safeParseJson(localStorage.getItem('user'), {});
        isOwnProfile = Boolean(storedUser.id && storedUser.id === data.artist.user_id);
        renderArtist(data.artist);
    } catch (error) {
        console.error('Error loading artist profile:', error);
        showBanner('Unable to load artist profile.', true);
    }
}

async function loadOwnArtistProfile() {
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in to access your Artist Studio.');
        return;
    }

    try {
        const res = await fetch(`${API_URL}/artists/me?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;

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

    const setElText = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
    };

    setElText('artist-name', name);
    setElText('artist-location', `${location} · ${specialties}`);
    setElText('stat-experience', `${artist.years_of_experience ?? 0} yrs`);
    setElText(
        'stat-status',
        artist.application_status === 'approved'
            ? (artist.is_available === false ? 'Unavailable' : 'Available')
            : (artist.application_status === 'rejected' ? 'Not Approved' : 'Pending Review')
    );
    setElText('stat-completed', String(artist.completed_orders ?? 0));
    setElText('artist-bio', artist.bio || 'Hand-drawn realistic commissions made to order.');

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
    const commissionsSec = document.getElementById('artist-commissions-section');
    const walletSec = document.getElementById('artist-wallet-section');
    const walletNavLink = document.getElementById('studio-wallet-nav-link');
    const subSec = document.getElementById('artist-subscription-section');
    const planNavLink = document.getElementById('studio-plan-nav-link');
    const bottomPlanLink = document.getElementById('bottom-nav-plan-link');
    const isApproved = artist.application_status === 'approved';

    if (isOwnProfile) {
        if (studioTopLinks) studioTopLinks.style.display = isApproved ? 'flex' : 'none';
        if (publicTopLinks) publicTopLinks.style.display = isApproved ? 'none' : 'flex';
        if (backLink) backLink.style.display = isApproved ? 'none' : 'inline-flex';
        if (walletNavLink) walletNavLink.style.display = isApproved ? 'inline-flex' : 'none';
        if (planNavLink) planNavLink.style.display = isApproved ? 'inline-flex' : 'none';
        if (bottomPlanLink) bottomPlanLink.style.display = isApproved ? 'flex' : 'none';
        if (brandLink) brandLink.href = isApproved ? 'artist-profile.html' : 'client-dashboard.html';
        if (editBtn) editBtn.style.display = isApproved ? 'inline-flex' : 'none';
        if (addWorkBtn) addWorkBtn.style.display = isApproved ? 'inline-flex' : 'none';
        if (publicActions) publicActions.style.display = 'none';
        if (bottomNav) bottomNav.style.display = isApproved ? 'flex' : 'none';

        if (!isApproved) {
            if (commissionsSec) commissionsSec.style.display = 'none';
            if (walletSec) walletSec.style.display = 'none';
            if (subSec) subSec.style.display = 'none';
            if (avatarDisplay) {
                avatarDisplay.style.cursor = 'default';
                avatarDisplay.onclick = null;
            }
            if (artist.application_status === 'rejected') {
                const reasonText = artist.rejection_reason ? ` Reason: ${artist.rejection_reason}` : '';
                showBanner(`Your artist application was not approved.${reasonText}`, true, 0);
            } else {
                showBanner('Your artist application is currently under review. Once approved by Artreva Admin, your studio, portfolio uploads, and wallet will unlock here.', false, 0);
            }
        } else {
            if (avatarDisplay && editBtn) {
                avatarDisplay.style.cursor = 'pointer';
                avatarDisplay.title = 'Click to add or change your profile image';
                avatarDisplay.onclick = () => editBtn.click();
            }
            if (!avatarUrl && (!Array.isArray(artist.portfolio_files) || artist.portfolio_files.length === 0)) {
                showBanner('Welcome to your Artist Portal! Add your profile image and upload your works so users can discover and message you.', false);
            }
            loadArtistCommissions();
            loadArtistWallet().then(() => {
                const tab = new URLSearchParams(window.location.search).get('tab');
                if (tab === 'earnings' || tab === 'wallet') {
                    const el = document.getElementById('artist-wallet-section');
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            });
            loadArtistSubscription().then(() => {
                handleSubscriptionCallbackRef();
                const tab = new URLSearchParams(window.location.search).get('tab');
                if (tab === 'plan' || tab === 'subscription' || window.location.hash === '#artist-subscription-section') {
                    const el = document.getElementById('artist-subscription-section');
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
        if (commissionsSec) commissionsSec.style.display = 'none';
        if (walletSec) walletSec.style.display = 'none';
        if (subSec) subSec.style.display = 'none';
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
                    const token = getCleanToken();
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

    renderPortfolioGrid(artist.portfolio_files || [], name, isOwnProfile && isApproved);
}

function renderAvatarInto(container, avatarUrl, name) {
    if (!container) return;
    const safeUrl = sanitizeSafeUrl(avatarUrl, true);
    if (safeUrl) {
        container.innerHTML = `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(name)}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;">`;
    } else {
        const initial = (name || 'A').charAt(0).toUpperCase();
        container.innerHTML = `<span>${escapeHtml(initial)}</span>`;
    }
}

function renderPortfolioGrid(files, artistName, canManageOwnWorks = false) {
    const grid = document.getElementById('portfolio-grid');
    if (!grid) return;

    if (!Array.isArray(files) || files.length === 0) {
        grid.innerHTML = `<div class="portfolio-empty-card">${canManageOwnWorks ? 'Upload your first artwork using "+ Add artwork" to showcase your work.' : 'No portfolio works uploaded yet.'}</div>`;
        return;
    }

    grid.innerHTML = files.map((file, idx) => {
        const isVideo = file.file_type === 'video' || /\.(mp4|mov|avi|mkv)(\?|$)/i.test(file.file_path || '');
        const deleteBtn = canManageOwnWorks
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

        const safeFilePath = sanitizeSafeUrl(file.file_path, true);
        if (!safeFilePath) {
            return '';
        }

        if (isVideo) {
            return `
                <div class="portfolio-item portfolio-media-card" data-portfolio-idx="${idx}">
                    ${deleteBtn}
                    <div class="portfolio-media-frame">
                        <video src="${escapeHtml(safeFilePath)}" muted playsinline class="portfolio-media-el"></video>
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
                    <img src="${escapeHtml(safeFilePath)}" alt="${escapeHtml(file.category || artistName)} work" class="portfolio-media-el" loading="lazy" referrerpolicy="no-referrer">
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
        const res = await fetch(`${API_URL}/user-gallery?_t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        const items = data.success && Array.isArray(data.items)
            ? data.items.map(i => ({ ...i, imageUrl: sanitizeSafeUrl(i.imageUrl, true) })).filter(i => i.imageUrl)
            : [];

        if (items.length === 0) {
            section.style.display = 'none';
            return;
        }

        section.style.display = 'block';
        const galleryItemsForLightbox = items.map(i => ({
            url: i.imageUrl,
            type: 'image',
            title: i.title || 'Artreva Gallery',
            caption: [i.category, i.caption || i.title].filter(Boolean).join(' · ')
        }));

        grid.innerHTML = items.map((item, idx) => `
            <button type="button" class="gallery-showcase-tile" data-gallery-idx="${idx}">
                <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Gallery image')}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
                <span class="gallery-showcase-caption">${escapeHtml(item.title || 'Artwork')}${item.category ? ` · ${escapeHtml(item.category)}` : ''}</span>
            </button>
        `).join('');

        grid.querySelectorAll('.gallery-showcase-tile').forEach(tile => {
            tile.addEventListener('click', () => {
                const idx = parseInt(tile.getAttribute('data-gallery-idx'), 10) || 0;
                openLightboxWithList(galleryItemsForLightbox, idx);
            });
        });
    } catch (error) {
        console.error('Error loading user gallery showcase:', error);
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

    const safeMediaUrl = sanitizeSafeUrl(item.url, true);
    if (!safeMediaUrl) {
        stage.textContent = 'Media unavailable';
    } else if (item.type === 'video') {
        stage.innerHTML = `<video src="${escapeHtml(safeMediaUrl)}" controls autoplay style="max-width:92vw;max-height:80vh;border-radius:12px;"></video>`;
    } else {
        stage.innerHTML = `<img src="${escapeHtml(safeMediaUrl)}" alt="${escapeHtml(item.title || 'Artwork')}">`;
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
            const token = getCleanToken();
            const saveBtn = document.getElementById('save-artist-profile-btn');
            if (!token) {
                redirectToSignin('Please sign in again.');
                return;
            }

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
                    const upData = await upRes.json().catch(() => ({}));
                    if (handleAuthFailure(upRes, upData)) return;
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
                const data = await res.json().catch(() => ({}));
                if (handleAuthFailure(res, data)) return;
                if (!res.ok || !data.success) {
                    throw new Error(data.message || 'Failed to update profile');
                }

                // Sync localStorage user
                const storedUser = safeParseJson(localStorage.getItem('user'), {});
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

        const token = getCleanToken();
        if (!token) {
            redirectToSignin('Please sign in again.');
            return;
        }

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
            const data = await res.json().catch(() => ({}));
            if (handleAuthFailure(res, data)) return;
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
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return;
    }

    try {
        const res = await fetch(`${API_URL}/artists/works/${encodeURIComponent(fileId)}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to remove artwork');
        }
        showBanner('Artwork removed from portfolio.', false);
        await loadOwnArtistProfile();
    } catch (err) {
        showBanner(err.message || 'Error removing artwork.', true);
    }
}

function showBanner(msg, isError, durationMs = 5000) {
    const banner = document.getElementById('artist-profile-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.className = `inline-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
    if (durationMs > 0) {
        setTimeout(() => {
            banner.style.display = 'none';
        }, durationMs);
    }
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
    if (fin.disputeStatus === 'open') return { text: 'Disputed — Earnings On Hold', cls: 'declined' };
    if (fin.settlementStatus === 'refunded' || fin.escrowStatus === 'refunded') return { text: 'Refunded to Customer', cls: 'declined' };
    if (fin.settlementStatus === 'eligible_for_payout' || fin.escrowStatus === 'released') return { text: 'Eligible for Payout', cls: 'completed' };
    if (fin.delivery?.deliveredAt) return { text: 'Completed & Delivered', cls: 'completed' };
    if (fin.paymentStatus === 'confirmed') return { text: 'Paid via Paystack (Pending Earnings)', cls: 'accepted' };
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
    const token = getCleanToken();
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
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (!res.ok || !data.success) {
            listEl.innerHTML = `<div class="portfolio-empty-card">${escapeHtml(data.message || 'Unable to load commission requests right now.')}</div>`;
            return;
        }
        artistCommissions = Array.isArray(data.commissions) ? data.commissions : [];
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
        const isReleased =
            fin.settlementStatus === 'eligible_for_payout' ||
            fin.escrowStatus === 'released' ||
            fin.settlementStatus === 'refunded' ||
            fin.escrowStatus === 'refunded';

        let paymentNoticeHtml = '';
        if (!fin.quotation && c.status !== 'declined') {
            paymentNoticeHtml = `<div class="comm-policy-pill">Inspect the reference photo and send an official Artreva quotation. Customers pay 100% upfront through Paystack Checkout once they accept.</div>`;
        } else if (fin.quotation && !isPaid) {
            const accepted = fin.quotation.status === 'accepted';
            paymentNoticeHtml = `<div class="comm-policy-pill waiting">Quotation: <strong>${formatNaira(totalAmt)}</strong> (${escapeHtml(fin.quotation.turnaround || '1-2 weeks')}) · ${accepted ? 'Customer accepted quotation — waiting for Paystack payment confirmation before starting work.' : 'Waiting for customer to accept quotation and pay full agreed price via Paystack.'}</div>`;
        } else if (isPaid && !isDelivered && !isDisputed) {
            paymentNoticeHtml = `<div class="comm-policy-pill paid">Paystack Payment Received (<strong>${formatNaira(totalAmt)}</strong> credited to your Pending Earnings). Complete the artwork and submit delivery confirmation.</div>`;
        } else if (isPaid && isDelivered && !fin.customerConfirmedAt && !isDisputed && !isReleased) {
            paymentNoticeHtml = `<div class="comm-policy-pill waiting">Marked Completed &amp; Delivered. Waiting for customer receipt &amp; satisfaction confirmation to move net earnings to Available Balance.</div>`;
        } else if (fin.settlementStatus === 'eligible_for_payout' || fin.escrowStatus === 'released') {
            paymentNoticeHtml = `<div class="comm-policy-pill paid">Eligible for Payout! Net earnings (<strong>${formatNaira(fin.artistNetAmountNgn || 0)}</strong> after ${fin.commissionRatePercent ?? artistCommissionRatePercent}% Artreva commission) added to Available Balance.</div>`;
        } else if (isDisputed) {
            paymentNoticeHtml = `<div class="comm-policy-pill" style="background:#FEF2F2;color:#991B1B;border-color:#FECACA;">Dispute Open (${escapeHtml(fin.disputeReference || '')}). Pending earnings remain on hold until Artreva Admin resolves the dispute.</div>`;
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

        const deliveredProofUrl = sanitizeSafeUrl(fin.delivery?.proofUrl, true);
        let deliveredImageHtml = '';
        if (isDelivered && deliveredProofUrl) {
            deliveredImageHtml = `
                <div style="margin:0.65rem 0;">
                    <button type="button" class="comm-ref-thumb-btn comm-delivered-thumb-btn" data-ref-url="${escapeHtml(deliveredProofUrl)}" data-client="${escapeHtml(c.client_name || 'Client')}" title="Click to inspect delivered item image">
                        <img src="${escapeHtml(deliveredProofUrl)}" alt="Delivered item image" referrerpolicy="no-referrer">
                        <span>Delivered item image · Click to inspect</span>
                    </button>
                </div>
            `;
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
                ${sanitizeSafeUrl(c.reference_photo_url, true) ? `
                    <div style="margin:0.65rem 0;">
                        <button type="button" class="comm-ref-thumb-btn" data-ref-url="${escapeHtml(sanitizeSafeUrl(c.reference_photo_url, true))}" data-client="${escapeHtml(c.client_name || 'Client')}" title="Click to inspect reference photo">
                            <img src="${escapeHtml(sanitizeSafeUrl(c.reference_photo_url, true))}" alt="Client reference photo" referrerpolicy="no-referrer">
                            <span>Click to inspect reference</span>
                        </button>
                    </div>
                ` : '<p class="artist-comm-meta">No reference photo attached.</p>'}
                ${deliveredImageHtml}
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
            const isDeliveredImg = btn.classList.contains('comm-delivered-thumb-btn');
            if (url) {
                openLightboxWithList([{
                    url,
                    type: 'image',
                    title: isDeliveredImg ? `Delivered item for ${client}` : `Reference photo from ${client}`,
                    caption: isDeliveredImg ? `Delivered item photo uploaded for ${client}` : `Reference photo submitted by ${client}`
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
                token: getCleanToken(),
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
        const token = getCleanToken();
        if (!token) {
            redirectToSignin('Please sign in again.');
            return;
        }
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
            if (handleAuthFailure(res, data)) return;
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
        Customer pays <strong>100% upfront (${formatNaira(total)})</strong> via Paystack Checkout (partial payments disabled).<br>
        Artreva commission (${artistCommissionRatePercent}% deducted on completion): <strong>${formatNaira(commissionAmt)}</strong> · Your Net Earnings: <strong>${formatNaira(netAmt)}</strong>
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
                ${sanitizeSafeUrl(comm.reference_photo_url, true) ? `<img src="${escapeHtml(sanitizeSafeUrl(comm.reference_photo_url, true))}" alt="Reference" style="width:78px;height:78px;object-fit:cover;border-radius:10px;flex-shrink:0;">` : ''}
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

let deliverProofPreviewObjectUrl = '';

function resetDeliverImagePreview() {
    const proofInput = document.getElementById('deliver-proof-image');
    const previewEl = document.getElementById('deliver-proof-preview');
    if (deliverProofPreviewObjectUrl) {
        URL.revokeObjectURL(deliverProofPreviewObjectUrl);
        deliverProofPreviewObjectUrl = '';
    }
    if (proofInput) proofInput.value = '';
    if (previewEl) {
        previewEl.style.display = 'none';
        previewEl.innerHTML = '';
    }
}

function isAllowedClientImageFile(file) {
    if (!file) return false;
    const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']);
    const mime = String(file.mimetype || file.type || '').toLowerCase().split(';')[0].trim();
    const nameOk = /\.(jpe?g|png|gif|webp|jfif)$/i.test(file.name || '');
    return allowedMimes.has(mime) && nameOk;
}

function initDeliverOrderModal() {
    const modal = document.getElementById('deliverOrderModal');
    const closeBtn = document.getElementById('close-deliver-modal');
    const cancelBtn = document.getElementById('cancel-deliver-modal');
    const form = document.getElementById('deliver-order-form');
    const proofInput = document.getElementById('deliver-proof-image');
    const previewEl = document.getElementById('deliver-proof-preview');
    if (!modal || !form) return;

    const closeModal = () => {
        modal.style.display = 'none';
        activeDeliverOrderId = null;
        resetDeliverImagePreview();
    };

    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    if (proofInput) {
        proofInput.addEventListener('change', () => {
            const file = proofInput.files && proofInput.files[0];
            if (!file) {
                resetDeliverImagePreview();
                return;
            }
            if (!isAllowedClientImageFile(file)) {
                resetDeliverImagePreview();
                showBanner('Only JPEG, PNG, GIF, or WEBP image files are allowed for the delivered item.', true);
                return;
            }
            if (file.size > 10 * 1024 * 1024) {
                resetDeliverImagePreview();
                showBanner('Delivered item image must be under 10MB.', true);
                return;
            }
            if (deliverProofPreviewObjectUrl) {
                URL.revokeObjectURL(deliverProofPreviewObjectUrl);
            }
            deliverProofPreviewObjectUrl = URL.createObjectURL(file);
            if (previewEl) {
                previewEl.style.display = 'block';
                previewEl.innerHTML = `
                    <img src="${escapeHtml(deliverProofPreviewObjectUrl)}" alt="Delivered item preview" style="max-width:100%;max-height:180px;border-radius:8px;object-fit:contain;display:block;margin:0 auto;">
                    <p style="font-size:0.8rem;color:#4B5563;margin:0.4rem 0 0;text-align:center;">${escapeHtml(file.name)}</p>
                `;
            }
        });
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activeDeliverOrderId) return;
        const token = getCleanToken();
        if (!token) {
            redirectToSignin('Please sign in again.');
            return;
        }
        const deliveryNote = document.getElementById('deliver-note')?.value.trim() || '';
        const proofFile = proofInput?.files && proofInput.files[0] ? proofInput.files[0] : null;
        if (!proofFile || !isAllowedClientImageFile(proofFile)) {
            showBanner('Please upload an image file (JPEG, PNG, GIF, or WEBP) of the delivered item.', true);
            return;
        }

        const submitBtn = document.getElementById('confirm-deliver-btn');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Uploading Image...';
        }

        try {
            const formData = new FormData();
            formData.append('deliveryNote', deliveryNote);
            formData.append('deliveryImage', proofFile);

            const res = await fetch(`${API_URL}/commissions/${encodeURIComponent(activeDeliverOrderId)}/deliver`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`
                },
                body: formData
            });
            const data = await res.json().catch(() => ({}));
            if (handleAuthFailure(res, data)) return;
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
    if (!comm || !modal) return;

    activeDeliverOrderId = comm.id;
    if (summaryEl) summaryEl.textContent = `Order for ${comm.client_name || 'Client'} (${comm.size}) · Paid Amount: ${formatNaira(comm.financial?.agreedPriceNgn || comm.agreed_price || 0)}`;
    if (noteEl) noteEl.value = '';
    resetDeliverImagePreview();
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
        const token = getCleanToken();
        if (!token) {
            redirectToSignin('Please sign in again.');
            return;
        }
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
            if (handleAuthFailure(res, data)) return;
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
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return false;
    }

    try {
        const res = await fetch(`${API_URL}/commissions/${encodeURIComponent(commId)}/status`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify(payload)
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return false;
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
    const providerNotice = document.getElementById('wallet-provider-notice');
    const token = getCleanToken();
    if (!section || !token) return;

    section.style.display = 'block';
    try {
        const res = await fetch(`${API_URL}/wallet/me?_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (!res.ok || !data.success || !data.wallet) {
            if (providerNotice) {
                providerNotice.innerHTML = `<div class="safety-banner-title">Earnings Wallet Unavailable</div><p style="margin:0;font-size:0.84rem;color:#991B1B;">${escapeHtml(data.message || 'Unable to load your earnings wallet right now.')}</p>`;
            }
            return;
        }

        if (typeof data.commissionRatePercent === 'number') {
            artistCommissionRatePercent = data.commissionRatePercent;
        }
        renderArtistWallet(data);
        if (data.providerStatus?.configured && !paystackBanksLoaded) {
            loadNigerianBanks(false);
        }
    } catch (err) {
        console.error('Load wallet error:', err);
        if (providerNotice) {
            providerNotice.innerHTML = '<div class="safety-banner-title">Earnings Wallet Unavailable</div><p style="margin:0;font-size:0.84rem;color:#991B1B;">Unable to connect to your earnings wallet right now.</p>';
        }
    }
}

async function loadNigerianBanks(forceRefresh = false) {
    const token = getCleanToken();
    const searchInput = document.getElementById('wallet-bank-search');
    const refreshBtn = document.getElementById('refresh-banks-btn');
    if (!token) return;

    if (refreshBtn) {
        refreshBtn.disabled = true;
        refreshBtn.textContent = 'Loading...';
    }
    if (searchInput && !paystackBanksLoaded) {
        searchInput.placeholder = 'Loading supported Nigerian banks from Paystack...';
    }

    try {
        const res = await fetch(`${API_URL}/wallet/banks${forceRefresh ? '?refresh=1' : ''}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !Array.isArray(data.banks)) {
            if (searchInput) {
                searchInput.placeholder = data.message || 'Paystack bank list unavailable';
            }
            return;
        }
        paystackBanksList = data.banks;
        paystackBanksLoaded = true;
        if (searchInput) {
            searchInput.placeholder = `Search ${paystackBanksList.length} Nigerian banks (e.g. First Bank, GTBank, Kuda)...`;
        }
        renderBankDropdown();
    } catch (_err) {
        if (searchInput) searchInput.placeholder = 'Unable to load bank list';
    } finally {
        if (refreshBtn) {
            refreshBtn.disabled = false;
            refreshBtn.textContent = 'Refresh Banks';
        }
    }
}

function getFilteredBanks() {
    const searchVal = String(document.getElementById('wallet-bank-search')?.value || '').trim().toLowerCase();
    return paystackBanksList.filter(bank => {
        if (activeBankCategory !== 'all' && bank.category !== activeBankCategory) {
            return false;
        }
        if (searchVal && !bank.name.toLowerCase().includes(searchVal)) {
            return false;
        }
        return true;
    });
}

function renderBankDropdown() {
    const dropdown = document.getElementById('wallet-bank-dropdown');
    if (!dropdown) return;

    if (!paystackBanksLoaded) {
        dropdown.innerHTML = '<div style="padding:0.7rem 0.85rem;font-size:0.84rem;color:#64748B;">Loading supported Nigerian banks...</div>';
        return;
    }

    const matches = getFilteredBanks();
    if (matches.length === 0) {
        dropdown.innerHTML = '<div style="padding:0.7rem 0.85rem;font-size:0.84rem;color:#64748B;">No matching Nigerian bank found for this filter.</div>';
        return;
    }

    const selectedCode = document.getElementById('wallet-bank-code')?.value || '';
    dropdown.innerHTML = matches.slice(0, 120).map(bank => `
        <button type="button" class="bank-dropdown-item ${bank.code === selectedCode ? 'selected' : ''}" data-bank-code="${escapeHtml(bank.code)}" data-bank-name="${escapeHtml(bank.name)}">
            <span>${escapeHtml(bank.name)}</span>
            <span class="bank-dropdown-cat">${escapeHtml(bank.categoryLabel || 'Bank')}</span>
        </button>
    `).join('');

    dropdown.querySelectorAll('.bank-dropdown-item').forEach(btn => {
        btn.addEventListener('click', () => {
            selectPaystackBank(btn.getAttribute('data-bank-code') || '', btn.getAttribute('data-bank-name') || '');
        });
    });
}

function selectPaystackBank(bankCode, bankName) {
    const codeInput = document.getElementById('wallet-bank-code');
    const nameInput = document.getElementById('wallet-bank-name');
    const searchInput = document.getElementById('wallet-bank-search');
    const dropdown = document.getElementById('wallet-bank-dropdown');
    const chip = document.getElementById('wallet-selected-bank-chip');

    if (codeInput) codeInput.value = bankCode;
    if (nameInput) nameInput.value = bankName;
    if (searchInput) searchInput.value = bankName;
    if (dropdown) dropdown.style.display = 'none';

    if (chip) {
        if (bankCode && bankName) {
            chip.innerHTML = `<span>Selected: <strong>${escapeHtml(bankName)}</strong></span><button type="button" id="clear-selected-bank-btn" class="bank-cat-btn" style="padding:0.15rem 0.5rem;">Change</button>`;
            chip.style.display = 'flex';
            document.getElementById('clear-selected-bank-btn')?.addEventListener('click', () => {
                if (codeInput) codeInput.value = '';
                if (nameInput) nameInput.value = '';
                if (searchInput) {
                    searchInput.value = '';
                    searchInput.focus();
                }
                chip.style.display = 'none';
                resetBankVerificationState();
                if (dropdown) {
                    renderBankDropdown();
                    dropdown.style.display = 'block';
                }
            });
        } else {
            chip.style.display = 'none';
        }
    }

    resetBankVerificationState();
    maybeAutoResolveBankAccount();
}

let bankEntryMode = 'paystack';
let latestArtistWalletSnapshot = null;

function updateManualBankSaveButton() {
    if (bankEntryMode !== 'manual') return;
    const saveBtn = document.getElementById('save-bank-btn');
    const bName = String(document.getElementById('wallet-manual-bank-name')?.value || '').trim();
    const aNum = String(document.getElementById('wallet-manual-account-number')?.value || '').trim().replace(/\s+/g, '');
    const aName = String(document.getElementById('wallet-manual-account-name')?.value || '').trim();
    if (saveBtn) {
        saveBtn.disabled = !(bName.length >= 2 && aNum.length >= 4 && aName.length >= 2);
    }
}

function setBankEntryMode(mode, prefill = {}) {
    bankEntryMode = mode === 'manual' ? 'manual' : 'paystack';
    const paystackBox = document.getElementById('paystack-bank-fields');
    const manualBox = document.getElementById('manual-bank-fields');
    const retryBtn = document.getElementById('verify-bank-btn');

    document.querySelectorAll('[data-bank-entry-mode]').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-bank-entry-mode') === bankEntryMode);
    });

    if (paystackBox) paystackBox.style.display = bankEntryMode === 'paystack' ? 'block' : 'none';
    if (manualBox) manualBox.style.display = bankEntryMode === 'manual' ? 'block' : 'none';

    if (bankEntryMode === 'manual') {
        if (retryBtn) retryBtn.style.display = 'none';
        const mb = document.getElementById('wallet-manual-bank-name');
        const ma = document.getElementById('wallet-manual-account-number');
        const mn = document.getElementById('wallet-manual-account-name');
        const mr = document.getElementById('wallet-manual-routing');
        if (mb && prefill.bankName && !mb.value) mb.value = prefill.bankName;
        if (ma && prefill.accountNumber && !ma.value) ma.value = prefill.accountNumber;
        if (mn && prefill.accountName && !mn.value) mn.value = prefill.accountName;
        if (mr && prefill.routingDetails && !mr.value) mr.value = prefill.routingDetails;
        updateManualBankSaveButton();
    } else {
        const saveBtn = document.getElementById('save-bank-btn');
        if (saveBtn) saveBtn.disabled = !verifiedBankPayload;
    }
}

function resetBankVerificationState() {
    verifiedBankPayload = null;
    const saveBtn = document.getElementById('save-bank-btn');
    const retryBtn = document.getElementById('verify-bank-btn');
    const preview = document.getElementById('wallet-bank-verify-preview');
    if (saveBtn && bankEntryMode !== 'manual') saveBtn.disabled = true;
    if (retryBtn) retryBtn.style.display = 'none';
    if (preview) {
        preview.style.display = 'none';
        preview.className = 'bank-verify-preview';
        preview.innerHTML = '';
    }
    if (bankEntryMode === 'manual') updateManualBankSaveButton();
}

function maybeAutoResolveBankAccount() {
    const bankCode = document.getElementById('wallet-bank-code')?.value.trim() || '';
    const accNum = document.getElementById('wallet-account-number')?.value.trim() || '';

    if (resolveDebounceTimer) clearTimeout(resolveDebounceTimer);
    if (!bankCode || !/^\d{10}$/.test(accNum)) {
        return;
    }

    resolveDebounceTimer = setTimeout(() => {
        runPaystackAccountResolution();
    }, 180);
}

async function runPaystackAccountResolution() {
    const token = getCleanToken();
    const bankCode = document.getElementById('wallet-bank-code')?.value.trim() || '';
    const bankName = document.getElementById('wallet-bank-name')?.value.trim() || '';
    const accountNumber = document.getElementById('wallet-account-number')?.value.trim() || '';
    const preview = document.getElementById('wallet-bank-verify-preview');
    const saveBtn = document.getElementById('save-bank-btn');
    const retryBtn = document.getElementById('verify-bank-btn');

    if (!token || !bankCode || !/^\d{10}$/.test(accountNumber)) {
        return;
    }

    const seq = ++resolveRequestSeq;
    verifiedBankPayload = null;
    if (saveBtn) saveBtn.disabled = true;
    if (retryBtn) retryBtn.style.display = 'none';
    if (preview) {
        preview.className = 'bank-verify-preview loading';
        preview.style.display = 'block';
        preview.innerHTML = `Verifying account number <strong>${escapeHtml(accountNumber)}</strong> with ${escapeHtml(bankName)} via Paystack...`;
    }

    try {
        const res = await fetch(`${API_URL}/wallet/bank-account/resolve`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ bankCode, bankName, accountNumber })
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (seq !== resolveRequestSeq) return; // Ignore stale response

        if (!res.ok || !data.success || !data.verification?.accountName) {
            verifiedBankPayload = null;
            if (saveBtn && bankEntryMode !== 'manual') saveBtn.disabled = true;
            if (retryBtn) retryBtn.style.display = 'inline-flex';
            if (preview) {
                preview.className = 'bank-verify-preview error';
                preview.style.display = 'block';
                preview.innerHTML = `
                    <strong>Automatic Lookup Unavailable</strong><br>
                    ${escapeHtml(data.message || 'Could not resolve this bank account via Paystack.')}
                    <div style="margin-top:0.5rem;">
                        <button type="button" id="switch-to-manual-bank-btn" class="bank-cat-btn">Enter Account Manually Instead</button>
                    </div>
                `;
                document.getElementById('switch-to-manual-bank-btn')?.addEventListener('click', () => {
                    setBankEntryMode('manual', { bankName, accountNumber });
                });
            }
            return;
        }

        verifiedBankPayload = data.verification;
        if (saveBtn) saveBtn.disabled = false;
        if (retryBtn) retryBtn.style.display = 'none';
        if (preview) {
            preview.className = 'bank-verify-preview verified';
            preview.style.display = 'block';
            preview.innerHTML = `
                <div><strong>Bank:</strong> ${escapeHtml(verifiedBankPayload.bankName || bankName)}</div>
                <div><strong>Account Number:</strong> ${escapeHtml(verifiedBankPayload.accountNumber)}</div>
                <div><strong>Verified Account Name:</strong> ${escapeHtml(verifiedBankPayload.accountName)}</div>
                <div><strong>Status:</strong> Verified</div>
            `;
        }
    } catch (_err) {
        if (seq !== resolveRequestSeq) return;
        verifiedBankPayload = null;
        if (saveBtn) saveBtn.disabled = true;
        if (retryBtn) retryBtn.style.display = 'inline-flex';
        if (preview) {
            preview.className = 'bank-verify-preview error';
            preview.style.display = 'block';
            preview.innerHTML = '<strong>Network Error</strong><br>Unable to reach Paystack verification right now.';
        }
    }
}

function renderArtistWallet(data) {
    const w = data.wallet || {};
    latestArtistWalletSnapshot = w;
    const withdrawals = Array.isArray(data.withdrawals) ? data.withdrawals : [];
    const provider = data.providerStatus || {};

    const rateBadge = document.getElementById('wallet-commission-rate-badge');
    if (rateBadge) {
        rateBadge.textContent = `Artreva Commission: ${data.commissionRatePercent ?? artistCommissionRatePercent}% on completed order`;
    }

    const providerNotice = document.getElementById('wallet-provider-notice');
    if (providerNotice) {
        if (provider.configured) {
            const modeLabel = provider.mode === 'test' ? 'Test Mode' : 'Live Mode';
            providerNotice.innerHTML = `<div class="safety-banner-title">Payouts Ready (${modeLabel})</div><p style="margin:0;font-size:0.84rem;">Customer payments credit your Pending Earnings. Once delivered and confirmed by the customer, net earnings move to Available Balance and can be withdrawn to any saved bank or payout account.</p>`;
        } else {
            providerNotice.innerHTML = `<div class="safety-banner-title">Direct Payout Queue Active</div><p style="margin:0;font-size:0.84rem;">You can save any bank or payout account below and initiate withdrawals from your Available Balance at any time.</p>`;
            const bankSearchEl = document.getElementById('wallet-bank-search');
            if (bankSearchEl && !paystackBanksLoaded) {
                bankSearchEl.placeholder = 'Paystack lookup unavailable — switch to "Enter Any Account Manually"';
            }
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
    const savedCard = document.getElementById('wallet-saved-bank-card');
    const bankForm = document.getElementById('wallet-bank-form');
    const cancelEditBtn = document.getElementById('cancel-bank-edit-btn');
    const hasSavedBank = Boolean(w.bankAccount?.bankName && (w.bankAccount?.accountNumberMasked || w.bankAccount?.accountLast4));
    const isVerified = w.bankVerificationStatus === 'Verified' && w.bankAccount?.accountName;
    const badgeLabel = isVerified ? 'Verified' : (hasSavedBank ? (w.bankVerificationStatus === 'Unverified' ? 'Saved' : (w.bankVerificationStatus || 'Saved')) : 'Not Set');

    if (bankBadge) {
        bankBadge.textContent = badgeLabel;
        bankBadge.className = `wallet-bank-status ${hasSavedBank ? 'verified' : 'unverified'}`;
    }
    if (bankNote && w.bankVerificationNote) {
        bankNote.textContent = w.bankVerificationNote;
    }

    if (savedCard && bankForm) {
        if (hasSavedBank && !isEditingBankAccount) {
            const b = w.bankAccount || {};
            const dateVal = b.verifiedAt || b.savedAt;
            const dateLabel = b.verifiedAt ? 'Date Verified' : 'Date Saved';
            const dateText = dateVal ? new Date(dateVal).toLocaleString() : 'Active';
            savedCard.innerHTML = `
                <div class="bank-saved-row"><span>Bank / Institution</span><strong>${escapeHtml(b.bankName || '')}</strong></div>
                <div class="bank-saved-row"><span>Account / ID</span><strong>${escapeHtml(b.accountNumberMasked || '')}</strong></div>
                ${b.accountName ? `<div class="bank-saved-row"><span>Account Holder</span><strong>${escapeHtml(b.accountName)}</strong></div>` : ''}
                ${b.routingDetails ? `<div class="bank-saved-row"><span>Routing / Details</span><span>${escapeHtml(b.routingDetails)}</span></div>` : ''}
                <div class="bank-saved-row"><span>${escapeHtml(dateLabel)}</span><span>${escapeHtml(dateText)}</span></div>
                ${b.recipientCode ? `<div class="bank-saved-row"><span>Paystack Recipient</span><code>${escapeHtml(b.recipientCode)}</code></div>` : `<div class="bank-saved-row"><span>Payout Route</span><span>Direct Payout Queue</span></div>`}
                <div style="margin-top:0.75rem;">
                    <button type="button" id="change-bank-details-btn" class="btn-card-secondary">Change Payout Account</button>
                </div>
            `;
            savedCard.style.display = 'block';
            bankForm.style.display = 'none';
            document.getElementById('change-bank-details-btn')?.addEventListener('click', () => {
                isEditingBankAccount = true;
                savedCard.style.display = 'none';
                bankForm.style.display = 'block';
                if (cancelEditBtn) cancelEditBtn.style.display = 'inline-flex';
                resetBankVerificationState();
                const accInput = document.getElementById('wallet-account-number');
                if (accInput) accInput.value = '';
                if (!provider.configured) {
                    setBankEntryMode('manual', { bankName: b.bankName, accountName: b.accountName, routingDetails: b.routingDetails });
                } else if (!paystackBanksLoaded) {
                    loadNigerianBanks(false);
                }
            });
        } else {
            savedCard.style.display = 'none';
            bankForm.style.display = 'block';
            if (cancelEditBtn) cancelEditBtn.style.display = hasSavedBank ? 'inline-flex' : 'none';
            if (!provider.configured && bankEntryMode === 'paystack') {
                setBankEntryMode('manual');
            }
        }
    }

    const withdrawListEl = document.getElementById('wallet-withdrawals-list');
    if (withdrawListEl) {
        if (withdrawals.length === 0) {
            withdrawListEl.innerHTML = '<p style="font-size:0.84rem;color:var(--text-gray);">No withdrawals requested yet.</p>';
        } else {
            withdrawListEl.innerHTML = `
                <table class="wallet-history-table">
                    <thead>
                        <tr><th>Reference</th><th>Bank</th><th>Amount</th><th>Status</th><th>Requested</th><th>Completed</th></tr>
                    </thead>
                    <tbody>
                        ${withdrawals.map(wd => {
                            const isActive = wd.status === 'Pending' || wd.status === 'Processing';
                            const canCheckPaystack = isActive && wd.payoutChannel !== 'direct_payout_queue' && Boolean(wd.transferCode);
                            return `
                                <tr>
                                    <td><code>${escapeHtml(wd.reference)}</code></td>
                                    <td>${escapeHtml(wd.bankAccount?.bankName || '')} ${escapeHtml(wd.bankAccount?.accountNumberMasked || '')}</td>
                                    <td><strong>${formatNaira(wd.amountNgn)}</strong></td>
                                    <td>
                                        <span class="wallet-status-pill ${escapeHtml(String(wd.status || '').toLowerCase())}">${escapeHtml(wd.status)}</span>
                                        ${canCheckPaystack ? `<button type="button" class="bank-cat-btn verify-withdrawal-status-btn" data-wdr-ref="${escapeHtml(wd.reference)}" style="margin-top:0.3rem;display:block;">Check Status</button>` : ''}
                                        ${isActive && !canCheckPaystack ? `<div style="font-size:0.75rem;color:#64748B;margin-top:0.2rem;">Queued for direct payout</div>` : ''}
                                        ${wd.failureReason ? `<div style="font-size:0.75rem;color:#991B1B;margin-top:0.2rem;">${escapeHtml(wd.failureReason)}</div>` : ''}
                                    </td>
                                    <td>${wd.createdAt ? new Date(wd.createdAt).toLocaleDateString() : '—'}</td>
                                    <td>${wd.completedAt ? new Date(wd.completedAt).toLocaleDateString() : '—'}</td>
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            `;

            withdrawListEl.querySelectorAll('.verify-withdrawal-status-btn').forEach(btn => {
                btn.addEventListener('click', () => verifyArtistWithdrawalStatus(btn.getAttribute('data-wdr-ref'), btn));
            });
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

async function verifyArtistWithdrawalStatus(reference, btn) {
    if (!reference) return;
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return;
    }
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Checking...';
    try {
        const res = await fetch(`${API_URL}/wallet/withdrawals/${encodeURIComponent(reference)}/verify`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        showBanner(data.message || 'Checked Paystack transfer status.', !res.ok || !data.success);
        await loadArtistWallet();
    } catch (_err) {
        showBanner('Unable to check Paystack transfer status right now.', true);
    } finally {
        btn.disabled = false;
        btn.textContent = orig;
    }
}

function initWalletForms() {
    const bankForm = document.getElementById('wallet-bank-form');
    const searchInput = document.getElementById('wallet-bank-search');
    const dropdown = document.getElementById('wallet-bank-dropdown');
    const accInput = document.getElementById('wallet-account-number');
    const verifyBtn = document.getElementById('verify-bank-btn');
    const refreshBtn = document.getElementById('refresh-banks-btn');
    const cancelEditBtn = document.getElementById('cancel-bank-edit-btn');
    const withdrawForm = document.getElementById('wallet-withdraw-form');

    document.querySelectorAll('[data-bank-entry-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            const nextMode = btn.getAttribute('data-bank-entry-mode') || 'paystack';
            setBankEntryMode(nextMode);
        });
    });

    ['wallet-manual-bank-name', 'wallet-manual-account-number', 'wallet-manual-account-name'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', updateManualBankSaveButton);
    });

    document.querySelectorAll('[data-bank-cat]').forEach(btn => {
        btn.addEventListener('click', () => {
            activeBankCategory = btn.getAttribute('data-bank-cat') || 'all';
            document.querySelectorAll('[data-bank-cat]').forEach(b => {
                b.classList.toggle('active', b.getAttribute('data-bank-cat') === activeBankCategory);
            });
            renderBankDropdown();
            if (dropdown) dropdown.style.display = 'block';
        });
    });

    if (refreshBtn) {
        refreshBtn.addEventListener('click', () => loadNigerianBanks(true));
    }

    if (cancelEditBtn) {
        cancelEditBtn.addEventListener('click', () => {
            isEditingBankAccount = false;
            resetBankVerificationState();
            loadArtistWallet();
        });
    }

    if (searchInput && dropdown) {
        searchInput.addEventListener('focus', () => {
            if (!paystackBanksLoaded) loadNigerianBanks(false);
            renderBankDropdown();
            dropdown.style.display = 'block';
        });
        searchInput.addEventListener('input', () => {
            const codeInput = document.getElementById('wallet-bank-code');
            const nameInput = document.getElementById('wallet-bank-name');
            if (nameInput && searchInput.value.trim() !== nameInput.value.trim()) {
                if (codeInput) codeInput.value = '';
                if (nameInput) nameInput.value = '';
                const chip = document.getElementById('wallet-selected-bank-chip');
                if (chip) chip.style.display = 'none';
                resetBankVerificationState();
            }
            renderBankDropdown();
            dropdown.style.display = 'block';
        });
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.bank-picker-wrap')) {
                dropdown.style.display = 'none';
            }
        });
    }

    if (accInput) {
        accInput.addEventListener('input', () => {
            accInput.value = accInput.value.replace(/\D/g, '').slice(0, 10);
            resetBankVerificationState();
            maybeAutoResolveBankAccount();
        });
    }

    if (verifyBtn) {
        verifyBtn.addEventListener('click', () => {
            runPaystackAccountResolution();
        });
    }

    if (bankForm) {
        bankForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            let payload = null;
            if (bankEntryMode === 'manual') {
                const bankName = String(document.getElementById('wallet-manual-bank-name')?.value || '').trim();
                const accountNumber = String(document.getElementById('wallet-manual-account-number')?.value || '').trim().replace(/\s+/g, '');
                const accountName = String(document.getElementById('wallet-manual-account-name')?.value || '').trim();
                const routingDetails = String(document.getElementById('wallet-manual-routing')?.value || '').trim();
                if (bankName.length < 2 || accountNumber.length < 4 || accountName.length < 2) {
                    showBanner('Enter a valid bank name, account number/ID, and account holder name.', true);
                    return;
                }
                payload = {
                    manualEntry: true,
                    bankName,
                    accountNumber,
                    accountName,
                    routingDetails
                };
            } else {
                if (!verifiedBankPayload || !verifiedBankPayload.verificationToken) {
                    showBanner('Verify your Nigerian bank account via Paystack or switch to "Enter Any Account Manually".', true);
                    return;
                }
                payload = {
                    bankCode: verifiedBankPayload.bankCode,
                    bankName: verifiedBankPayload.bankName,
                    accountNumber: verifiedBankPayload.accountNumber,
                    accountName: verifiedBankPayload.accountName,
                    verificationToken: verifiedBankPayload.verificationToken
                };
            }

            const token = getCleanToken();
            if (!token) {
                redirectToSignin('Please sign in again.');
                return;
            }
            const saveBtn = document.getElementById('save-bank-btn');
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
                    body: JSON.stringify(payload)
                });
                const data = await res.json().catch(() => ({}));
                if (handleAuthFailure(res, data)) return;
                if (!res.ok || !data.success) {
                    showBanner(data.message || 'Unable to save payout account details.', true);
                    if (saveBtn) saveBtn.disabled = false;
                    return;
                }
                isEditingBankAccount = false;
                resetBankVerificationState();
                ['wallet-manual-bank-name', 'wallet-manual-account-number', 'wallet-manual-account-name', 'wallet-manual-routing'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) el.value = '';
                });
                showBanner(data.message || 'Payout account details saved.', false);
                await loadArtistWallet();
            } catch (_err) {
                showBanner('Unable to connect to server.', true);
                if (saveBtn) saveBtn.disabled = false;
            } finally {
                if (saveBtn) saveBtn.textContent = 'Save Account Details';
            }
        });
    }

    if (withdrawForm) {
        withdrawForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const token = getCleanToken();
            if (!token) {
                redirectToSignin('Please sign in again.');
                return;
            }
            const amountInput = document.getElementById('wallet-withdraw-amount');
            const submitBtn = document.getElementById('request-withdraw-btn');
            const amountNgn = Number(amountInput?.value || 0);

            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Initiating Transfer...';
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
                if (handleAuthFailure(res, data)) return;
                if (!res.ok || !data.success) {
                    showBanner(data.message || 'Unable to submit withdrawal request.', true);
                    return;
                }
                if (amountInput) amountInput.value = '';
                showBanner(data.message || 'Withdrawal initiated via Paystack.', false);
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

function sanitizeSafeUrl(raw, allowDataMedia = false) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (allowDataMedia && /^data:(image\/(jpeg|jpg|png|gif|webp)|video\/(mp4|quicktime));base64,[a-z0-9+/=]+$/i.test(val)) {
        return val;
    }
    if (val.startsWith('/') && !val.startsWith('//')) {
        return val;
    }
    try {
        const parsed = new URL(val, window.location.origin);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return parsed.href;
        }
    } catch (_err) {}
    return '';
}

// ==================== ARTIST SUBSCRIPTION & MY PLAN ====================

function formatSubDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function initSubscriptionModal() {
    const modal = document.getElementById('cancelSubscriptionModal');
    const closeBtn = document.getElementById('close-cancel-sub-modal');
    const keepBtn = document.getElementById('keep-sub-modal-btn');
    const confirmBtn = document.getElementById('confirm-cancel-sub-btn');
    if (modal) {
        const closeModal = () => {
            modal.style.display = 'none';
        };

        if (closeBtn) closeBtn.addEventListener('click', closeModal);
        if (keepBtn) keepBtn.addEventListener('click', closeModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal();
        });

        if (confirmBtn) {
            confirmBtn.addEventListener('click', async () => {
                const token = getCleanToken();
                if (!token) {
                    redirectToSignin('Please sign in again.');
                    return;
                }
                const origText = confirmBtn.textContent;
                confirmBtn.disabled = true;
                confirmBtn.textContent = 'Cancelling...';
                try {
                    const res = await fetch(`${API_URL}/subscriptions/cancel`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${token}` }
                    });
                    const data = await res.json().catch(() => ({}));
                    if (handleAuthFailure(res, data)) return;
                    if (!res.ok || !data.success) {
                        showBanner(data.message || 'Unable to cancel subscription.', true);
                        return;
                    }
                    closeModal();
                    showBanner(data.message || 'Subscription renewal cancelled.', false);
                    await loadArtistSubscription();
                } catch (_err) {
                    showBanner('Unable to connect to server.', true);
                } finally {
                    confirmBtn.disabled = false;
                    confirmBtn.textContent = origText;
                }
            });
        }
    }

    const trialModal = document.getElementById('trialWelcomeModal');
    const startExploringBtn = document.getElementById('confirm-trial-welcome-btn');
    if (trialModal && startExploringBtn) {
        startExploringBtn.addEventListener('click', () => acknowledgeAndCloseTrialWelcome(startExploringBtn));
    }
}

function openTrialWelcomeModal() {
    const modal = document.getElementById('trialWelcomeModal');
    if (!modal || modal.style.display === 'flex') return;
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

async function acknowledgeAndCloseTrialWelcome(btn) {
    const modal = document.getElementById('trialWelcomeModal');
    const token = getCleanToken();
    const origText = btn ? btn.textContent : 'START EXPLORING';
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Opening Studio...';
    }
    try {
        if (token) {
            await fetch(`${API_URL}/subscriptions/acknowledge-trial-welcome`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` }
            }).catch(() => {});
        }
        if (artistSubscriptionState) {
            artistSubscriptionState.shouldShowTrialWelcomePopup = false;
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = origText;
        }
        if (modal) modal.style.display = 'none';
        document.body.style.overflow = '';
    }
}

function openCancelSubscriptionModal() {
    const modal = document.getElementById('cancelSubscriptionModal');
    const textEl = document.getElementById('cancel-sub-modal-text');
    const sub = artistSubscriptionState?.subscription;
    if (!modal) return;
    if (textEl) {
        const planName = sub?.planName || 'your current paid plan';
        const expiryStr = sub?.expiryDate ? formatSubDate(sub.expiryDate) : 'the end of your billing period';
        textEl.textContent = `Your ${planName} benefits will remain active until ${expiryStr}. After that date, auto-renewal stops and your studio returns to the Free Plan.`;
    }
    modal.style.display = 'flex';
}

async function handleSubscriptionCallbackRef() {
    if (subscriptionCallbackHandled) return;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('subscriptionRef') || params.get('trxref') || params.get('reference');
    if (!ref || !String(ref).startsWith('ART-SUB-')) return;

    subscriptionCallbackHandled = true;
    await verifySubscriptionPayment(ref, null, true);

    params.delete('subscriptionRef');
    params.delete('trxref');
    params.delete('reference');
    const nextSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}#artist-subscription-section`;
    window.history.replaceState({}, document.title, cleanUrl);
}

async function loadArtistSubscription() {
    const section = document.getElementById('artist-subscription-section');
    const summaryEl = document.getElementById('sub-current-summary');
    const token = getCleanToken();
    if (!section || !token) return;

    section.style.display = 'block';
    try {
        const res = await fetch(`${API_URL}/subscriptions/me?_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (!res.ok || !data.success) {
            if (summaryEl) {
                summaryEl.innerHTML = `<div style="color:#991B1B;font-size:0.9rem;">${escapeHtml(data.message || 'Unable to load subscription details right now.')}</div>`;
            }
            return;
        }
        artistSubscriptionState = data;
        if (typeof data.commissionRatePercent === 'number') {
            artistCommissionRatePercent = data.commissionRatePercent;
        }
        renderArtistSubscription(data);
        if (data.shouldShowTrialWelcomePopup) {
            openTrialWelcomeModal();
        }
    } catch (_err) {
        if (summaryEl) {
            summaryEl.innerHTML = '<div style="color:#991B1B;font-size:0.9rem;">Unable to connect to subscription service right now.</div>';
        }
    }
}

function renderArtistSubscription(data) {
    const sub = data.subscription || null;
    const activePlan = data.activePlan || null;
    const plans = Array.isArray(data.plans) ? data.plans : [];
    const usage = data.usage || { portfolioWorksCount: 0, activeCommissionsCount: 0 };
    const permissions = data.permissions || {};
    const payments = Array.isArray(data.paymentHistory) ? data.paymentHistory : [];
    const provider = data.providerStatus || {};

    const pillEl = document.getElementById('sub-current-plan-pill');
    const noticeEl = document.getElementById('sub-provider-notice');
    const summaryEl = document.getElementById('sub-current-summary');
    const gridEl = document.getElementById('sub-plans-grid');
    const historyEl = document.getElementById('sub-payments-history');

    const currentSlug = sub?.planSlug || activePlan?.slug || 'unassigned';
    const currentName = activePlan?.name || sub?.planName || (currentSlug === 'free' ? 'Free' : 'Not Selected');
    const isTrialActive = Boolean(data.isTrial || (sub?.isTrial && sub?.status === 'trialing'));
    const trialDaysRemaining = Number(data.trialDaysRemaining || 0);
    const trialExpiryIso = data.trialExpiryDate || sub?.trialExpiryDate || sub?.expiryDate || null;
    const isPaidActive = currentSlug !== 'free' && currentSlug !== 'unassigned' && sub?.status === 'active' && !isTrialActive;
    const commissionFeePercent = Number.isFinite(Number(data.commissionRatePercent))
        ? Number(data.commissionRatePercent)
        : (Number.isFinite(Number(permissions.commissionRatePercent)) ? Number(permissions.commissionRatePercent) : 5);

    if (pillEl) {
        if (isTrialActive) {
            pillEl.textContent = `${currentName} Free Trial · ${trialDaysRemaining} day${trialDaysRemaining === 1 ? '' : 's'} left`;
        } else if (currentSlug === 'free') {
            pillEl.textContent = 'Using Free Plan';
        } else {
            pillEl.textContent = `${currentName} · ${sub?.status === 'active' ? 'Active' : (sub?.status || 'Inactive')}`;
        }
    }

    if (noticeEl) {
        if (!provider.configured) {
            noticeEl.style.display = 'block';
            noticeEl.innerHTML = `
                <div class="safety-banner-title">Paystack Checkout Not Configured</div>
                <p style="margin:0;font-size:0.84rem;">Paid plan checkout requires Paystack test or live keys on the backend server. You can continue using the Free Plan while Paystack keys are configured.</p>
            `;
        } else if (provider.mode === 'test') {
            noticeEl.style.display = 'block';
            noticeEl.innerHTML = `
                <div class="safety-banner-title">Paystack Test Mode Active</div>
                <p style="margin:0;font-size:0.84rem;">Subscription payments are verified server-side using Paystack test credentials and webhooks.</p>
            `;
        } else {
            noticeEl.style.display = 'none';
        }
    }

    if (summaryEl) {
        let statusLabel = 'Active';
        let statusClass = 'active';
        if (!sub || currentSlug === 'unassigned') {
            statusLabel = 'Not Selected';
            statusClass = '';
        } else if (isTrialActive) {
            statusLabel = `Free Trial · ${trialDaysRemaining} day${trialDaysRemaining === 1 ? '' : 's'} left`;
            statusClass = 'trialing';
        } else if (sub.status === 'expired') {
            statusLabel = 'Expired';
            statusClass = 'expired';
        } else if (sub.status === 'cancelled') {
            statusLabel = 'Cancelled';
            statusClass = 'cancelled';
        } else if (sub.cancelAtPeriodEnd) {
            statusLabel = 'Active (Cancels at Expiry)';
            statusClass = 'cancelling';
        }

        const startText = sub?.startDate ? formatSubDate(sub.startDate) : '—';
        const expiryText = currentSlug === 'free'
            ? 'No expiry (Free forever)'
            : (isTrialActive && trialExpiryIso
                ? formatSubDate(trialExpiryIso)
                : (sub?.expiryDate ? formatSubDate(sub.expiryDate) : '—'));
        const renewalText = currentSlug === 'free'
            ? 'None · Free forever'
            : (isTrialActive
                ? `${trialDaysRemaining} day${trialDaysRemaining === 1 ? '' : 's'} left · Ends ${expiryText}`
                : (sub?.cancelAtPeriodEnd
                    ? `Ends on ${expiryText}`
                    : (sub?.autoRenew ? `Renews ${expiryText}` : `Manual renewal by ${expiryText}`)));

        const worksLimitText = permissions.maxPortfolioWorks
            ? `${usage.portfolioWorksCount} / ${permissions.maxPortfolioWorks} uploaded`
            : `${usage.portfolioWorksCount} uploaded (Unlimited)`;
        const commLimitText = permissions.maxActiveCommissions
            ? `${usage.activeCommissionsCount} / ${permissions.maxActiveCommissions} active`
            : `${usage.activeCommissionsCount} active (Unlimited)`;

        const activeBenefits = Array.isArray(activePlan?.benefits) ? activePlan.benefits : [];

        let manageBtns = '';
        if (currentSlug === 'unassigned') {
            manageBtns += `<button type="button" class="btn-card-primary" id="sub-summary-select-free-btn">Select Free Plan</button>`;
        } else if (isPaidActive && !sub.cancelAtPeriodEnd) {
            manageBtns += `<button type="button" class="btn-card-secondary btn-card-danger" id="sub-summary-cancel-btn">Cancel Subscription</button>`;
        } else if (isPaidActive && sub.cancelAtPeriodEnd) {
            manageBtns += `<button type="button" class="btn-card-primary" id="sub-summary-reactivate-btn">Reactivate Renewal</button>`;
        }

        const revaProPlan = plans.find(p => p.slug === 'reva_pro');
        if ((currentSlug === 'free' || isTrialActive) && revaProPlan && revaProPlan.isActive && revaProPlan.isConfigured) {
            manageBtns += `<button type="button" class="btn-card-primary" id="sub-summary-upgrade-pro-btn">${isTrialActive ? 'Subscribe to Reva Pro' : 'Upgrade to Reva Pro'} (${formatNaira(revaProPlan.priceNgn)}/mo)</button>`;
        } else if (currentSlug === 'reva_pro' && !isTrialActive && revaProPlan && revaProPlan.isActive && revaProPlan.isConfigured) {
            manageBtns += `<button type="button" class="btn-card-secondary" id="sub-summary-renew-pro-btn">Extend / Renew Reva Pro</button>`;
        }

        let trialNoticeBanner = '';
        if (isTrialActive) {
            trialNoticeBanner = `
                <div class="sub-trial-banner active-trial">
                    <strong>One-Month Free Reva Pro Trial Active:</strong> You have <strong>${trialDaysRemaining} day${trialDaysRemaining === 1 ? '' : 's'} remaining</strong> (expires <strong>${escapeHtml(expiryText)}</strong>). Enjoy up to ${Number(permissions.maxPortfolioWorks || 25)} artwork uploads, ${Number(permissions.maxActiveCommissions || 3)} simultaneous active orders, and a ${commissionFeePercent}% sales commission. You will not be auto-charged when the trial ends.
                </div>
            `;
        } else if (currentSlug === 'free' && sub?.downgradedFromTrialAt) {
            trialNoticeBanner = `
                <div class="sub-trial-banner trial-ended">
                    <strong>Your Free Reva Pro Trial Has Ended:</strong> Your account automatically moved to <strong>Reva Free</strong> (10 uploads, 1 active order, 5% commission) with all existing artworks and orders kept safe. Subscribe to <strong>Reva Pro</strong> whenever you are ready to restore 25 uploads, 3 active orders, and 3% commission.
                </div>
            `;
        }

        summaryEl.innerHTML = `
            <div class="sub-summary-top">
                <div>
                    <div class="sub-plan-headline">
                        <h3>${escapeHtml(currentSlug === 'free' ? 'Free Plan' : (isTrialActive ? `${currentName} (Free Trial)` : currentName))}</h3>
                        <span class="sub-status-pill ${escapeHtml(statusClass)}">${escapeHtml(statusLabel)}</span>
                    </div>
                    <p style="margin:0;font-size:0.87rem;color:var(--atelier-ink-secondary);">
                        ${escapeHtml(activePlan?.description || (currentSlug === 'free' ? 'You are currently using the Free Plan on Artreva.' : 'Your active Artreva artist subscription plan.'))}
                    </p>
                </div>
                <div style="display:flex;gap:0.6rem;flex-wrap:wrap;align-items:center;">
                    ${manageBtns}
                </div>
            </div>

            <div class="sub-meta-grid">
                <div class="sub-meta-item">
                    <label>Current Plan</label>
                    <strong>${escapeHtml(isTrialActive ? `${currentName} Trial` : currentName)}</strong>
                </div>
                <div class="sub-meta-item">
                    <label>Start Date</label>
                    <strong>${escapeHtml(startText)}</strong>
                </div>
                <div class="sub-meta-item">
                    <label>${isTrialActive ? 'Trial Days Remaining / Expiry' : 'Expiry / Renewal'}</label>
                    <strong>${escapeHtml(renewalText)}</strong>
                </div>
                <div class="sub-meta-item">
                    <label>Artwork Uploads</label>
                    <strong>${escapeHtml(worksLimitText)}</strong>
                </div>
                <div class="sub-meta-item">
                    <label>Simultaneous Active Orders</label>
                    <strong>${escapeHtml(commLimitText)}</strong>
                </div>
                <div class="sub-meta-item">
                    <label>Sales Commission Fee</label>
                    <strong>${escapeHtml(`${commissionFeePercent}% per sale`)}</strong>
                </div>
            </div>

            ${trialNoticeBanner}

            ${activeBenefits.length > 0 ? `
                <div>
                    <div class="sub-list-label" style="margin-top:0.9rem;">Included Plan Benefits</div>
                    <div class="sub-benefits-inline">
                        ${activeBenefits.map(b => `<span class="sub-benefit-chip">✓ ${escapeHtml(b)}</span>`).join('')}
                    </div>
                </div>
            ` : ''}
        `;

        document.getElementById('sub-summary-select-free-btn')?.addEventListener('click', (e) => selectArtistFreePlan(e.currentTarget));
        document.getElementById('sub-summary-cancel-btn')?.addEventListener('click', openCancelSubscriptionModal);
        document.getElementById('sub-summary-reactivate-btn')?.addEventListener('click', (e) => reactivateArtistSubscription(e.currentTarget));
        document.getElementById('sub-summary-upgrade-pro-btn')?.addEventListener('click', (e) => startArtistSubscriptionCheckout('reva_pro', e.currentTarget));
        document.getElementById('sub-summary-renew-pro-btn')?.addEventListener('click', (e) => startArtistSubscriptionCheckout('reva_pro', e.currentTarget));
    }

    if (gridEl) {
        gridEl.innerHTML = plans.map(plan => {
            const isCurrentTrial = isTrialActive && currentSlug === plan.slug;
            const isCurrent = currentSlug === plan.slug && (!sub || sub.status === 'active' || sub.status === 'trialing');
            const isComingSoon = plan.slug === 'reva_premium' && (plan.comingSoon || !plan.isLaunched);
            const benefits = Array.isArray(plan.benefits) ? plan.benefits : [];
            const limitations = Array.isArray(plan.limitations) ? plan.limitations : [];

            let cardClasses = 'sub-plan-card';
            if (isCurrent) cardClasses += ' current';
            else if (plan.slug === 'reva_pro') cardClasses += ' featured';
            if (isComingSoon) cardClasses += ' coming-soon';

            let badgeHtml = '';
            if (isComingSoon) {
                badgeHtml = '<span class="sub-plan-badge coming-soon">COMING SOON</span>';
            } else if (isCurrentTrial) {
                badgeHtml = `<span class="sub-plan-badge trialing">Free Trial · ${trialDaysRemaining}d left</span>`;
            } else if (isCurrent) {
                badgeHtml = '<span class="sub-plan-badge current">Current Plan</span>';
            } else if (!plan.isActive) {
                badgeHtml = '<span class="sub-plan-badge inactive">Unavailable</span>';
            }

            let priceRowHtml = '';
            if (isComingSoon) {
                priceRowHtml = `<div class="sub-plan-price-row"><span class="sub-plan-price" style="font-size:1.15rem;color:#92400E;">Coming Soon</span></div>`;
            } else if (plan.isFree) {
                priceRowHtml = `<div class="sub-plan-price-row"><span class="sub-plan-price">₦0</span><span class="sub-plan-duration">· Free forever · No renewal fee</span></div>`;
            } else if (plan.isConfigured) {
                const durLabel = Number(plan.durationDays) === 30 ? 'Monthly (30 days)' : `${Number(plan.durationDays)} day${Number(plan.durationDays) === 1 ? '' : 's'}`;
                priceRowHtml = `<div class="sub-plan-price-row"><span class="sub-plan-price">${formatNaira(plan.priceNgn)}</span><span class="sub-plan-duration">/ ${escapeHtml(durLabel)}</span></div>`;
            } else {
                priceRowHtml = `<div class="sub-plan-price-row"><span class="sub-plan-price" style="font-size:1.05rem;color:var(--atelier-ink-secondary);">Monthly · Price set by Admin</span></div>`;
            }

            const comingSoonMessageHtml = isComingSoon
                ? `<div class="sub-coming-soon-box">${escapeHtml(plan.comingSoonMessage || "We're preparing an exclusive experience for our artists. Reva Premium is coming soon.")}</div>`
                : '';

            const descHtml = !isComingSoon
                ? `<p class="sub-plan-desc">${escapeHtml(plan.description || (plan.isFree ? 'Essential Artreva studio access for approved artists.' : 'Plan details configured by Artreva Admin.'))}</p>`
                : (plan.description ? `<p class="sub-plan-desc">${escapeHtml(plan.description)}</p>` : '');

            const benefitsHtml = benefits.length > 0
                ? `<div class="sub-list-label">Benefits</div><ul class="sub-feature-list benefits">${benefits.map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`
                : (!isComingSoon && !plan.isFree ? '<p style="font-size:0.82rem;color:var(--atelier-ink-secondary);margin:0;">Benefits will appear here once configured by Admin.</p>' : '');

            const limitationsHtml = limitations.length > 0
                ? `<div class="sub-list-label">Limitations</div><ul class="sub-feature-list limitations">${limitations.map(l => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
                : '';

            let footerActionHtml = '';
            if (isComingSoon) {
                footerActionHtml = `<button type="button" class="btn-card-secondary" style="width:100%;" disabled>Coming Soon — Unavailable</button>`;
            } else if (plan.isFree) {
                if (isCurrent) {
                    footerActionHtml = `<button type="button" class="btn-card-secondary" style="width:100%;" disabled>Currently on Free Plan</button>`;
                } else {
                    footerActionHtml = `<button type="button" class="btn-card-secondary sub-select-free-btn" style="width:100%;" ${!plan.isActive ? 'disabled' : ''}>${plan.isActive ? 'Select Free Plan' : 'Free Plan Unavailable'}</button>`;
                }
            } else {
                const disabledReason = !plan.isActive
                    ? 'Plan Currently Unavailable'
                    : (!plan.isConfigured ? 'Monthly Pricing Pending Admin Setup' : '');
                if (disabledReason) {
                    footerActionHtml = `<button type="button" class="btn-card-secondary" style="width:100%;" disabled>${escapeHtml(disabledReason)}</button>`;
                } else if (isCurrentTrial) {
                    footerActionHtml = `<button type="button" class="btn-card-primary sub-checkout-btn" data-plan-slug="${escapeHtml(plan.slug)}" style="width:100%;">Subscribe to ${escapeHtml(plan.name)} (${formatNaira(plan.priceNgn)}/mo)</button>`;
                } else if (isCurrent) {
                    footerActionHtml = `<button type="button" class="btn-card-secondary sub-checkout-btn" data-plan-slug="${escapeHtml(plan.slug)}" style="width:100%;">Renew ${escapeHtml(plan.name)} (${formatNaira(plan.priceNgn)})</button>`;
                } else {
                    footerActionHtml = `<button type="button" class="btn-card-primary sub-checkout-btn" data-plan-slug="${escapeHtml(plan.slug)}" style="width:100%;">Upgrade to ${escapeHtml(plan.name)} (${formatNaira(plan.priceNgn)})</button>`;
                }
            }

            return `
                <article class="${escapeHtml(cardClasses)}" data-plan-card="${escapeHtml(plan.slug)}">
                    <div>
                        <div class="sub-plan-card-header">
                            <h3 class="sub-plan-card-title">${escapeHtml(plan.name)}</h3>
                            ${badgeHtml}
                        </div>
                        ${priceRowHtml}
                        ${comingSoonMessageHtml}
                        ${descHtml}
                        ${benefitsHtml}
                        ${limitationsHtml}
                    </div>
                    <div class="sub-plan-footer">
                        ${footerActionHtml}
                    </div>
                </article>
            `;
        }).join('');

        gridEl.querySelectorAll('.sub-select-free-btn').forEach(btn => {
            btn.addEventListener('click', () => selectArtistFreePlan(btn));
        });
        gridEl.querySelectorAll('.sub-checkout-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const slug = btn.getAttribute('data-plan-slug');
                if (slug) startArtistSubscriptionCheckout(slug, btn);
            });
        });
    }

    if (historyEl) {
        if (payments.length === 0) {
            historyEl.innerHTML = '<p style="font-size:0.84rem;color:var(--text-gray);">No subscription payments recorded yet.</p>';
        } else {
            historyEl.innerHTML = `
                <table class="wallet-history-table">
                    <thead>
                        <tr>
                            <th>Reference</th>
                            <th>Plan</th>
                            <th>Amount</th>
                            <th>Status</th>
                            <th>Coverage Period</th>
                            <th>Date</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${payments.map(p => {
                            const statusStr = String(p.status || 'pending');
                            const isPending = statusStr === 'awaiting_paystack_confirmation';
                            const statusClass = statusStr === 'confirmed' ? 'completed' : (statusStr === 'failed' ? 'failed' : 'pending');
                            const statusLabel = statusStr === 'confirmed' ? 'Verified' : (isPending ? 'Pending Paystack' : statusStr);
                            const periodText = p.periodStart && p.periodEnd
                                ? `${formatSubDate(p.periodStart)} – ${formatSubDate(p.periodEnd)}`
                                : `${Number(p.durationDays || 0)} day(s)`;
                            return `
                                <tr>
                                    <td><code>${escapeHtml(p.reference)}</code></td>
                                    <td><strong>${escapeHtml(p.planName || p.planSlug)}</strong></td>
                                    <td>${formatNaira(p.amountNgn)}</td>
                                    <td>
                                        <span class="wallet-status-pill ${escapeHtml(statusClass)}">${escapeHtml(statusLabel)}</span>
                                        ${isPending ? `<button type="button" class="bank-cat-btn sub-verify-payment-btn" data-sub-ref="${escapeHtml(p.reference)}" style="margin-top:0.3rem;display:block;">Verify Payment</button>` : ''}
                                    </td>
                                    <td>${escapeHtml(periodText)}</td>
                                    <td>${formatSubDate(p.paidAt || p.createdAt)}</td>
                                </tr>
                            `;
                        }).join('')}
                    </tbody>
                </table>
            `;

            historyEl.querySelectorAll('.sub-verify-payment-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    const ref = btn.getAttribute('data-sub-ref');
                    if (ref) verifySubscriptionPayment(ref, btn, false);
                });
            });
        }
    }
}

async function selectArtistFreePlan(triggerBtn) {
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return;
    }
    const origText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = 'Activating Free Plan...';
    }
    try {
        const res = await fetch(`${API_URL}/subscriptions/select-free`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to switch to the Free Plan.', true);
            return;
        }
        showBanner(data.message || 'Free Plan activated.', false);
        await loadArtistSubscription();
    } catch (_err) {
        showBanner('Unable to connect to server.', true);
    } finally {
        if (triggerBtn) {
            triggerBtn.disabled = false;
            triggerBtn.textContent = origText;
        }
    }
}

async function startArtistSubscriptionCheckout(planSlug, triggerBtn) {
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return;
    }
    const origText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = 'Connecting to Paystack...';
    }
    try {
        const res = await fetch(`${API_URL}/subscriptions/checkout`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ planSlug })
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (!res.ok || !data.success || !data.checkoutUrl) {
            showBanner(data.message || 'Unable to start Paystack subscription checkout.', true);
            return;
        }
        const safeCheckoutUrl = sanitizeSafeUrl(data.checkoutUrl, false);
        if (!safeCheckoutUrl) {
            showBanner('Invalid Paystack checkout URL received.', true);
            return;
        }
        showBanner(data.message || 'Redirecting to Paystack Checkout...', false);
        window.location.href = safeCheckoutUrl;
    } catch (_err) {
        showBanner('Unable to connect to server.', true);
    } finally {
        if (triggerBtn) {
            triggerBtn.disabled = false;
            triggerBtn.textContent = origText;
        }
    }
}

async function verifySubscriptionPayment(reference, triggerBtn, isCallback = false) {
    const token = getCleanToken();
    if (!token || !reference) return;
    const origText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = 'Verifying...';
    }
    try {
        const res = await fetch(`${API_URL}/subscriptions/payments/verify/${encodeURIComponent(reference)}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (res.ok && data.success) {
            showBanner(data.message || 'Subscription payment verified and activated!', false);
            await loadArtistSubscription();
        } else {
            const msg = data.message || (isCallback ? 'Payment verification did not complete yet.' : 'Payment not yet confirmed on Paystack.');
            showBanner(msg, true);
            await loadArtistSubscription();
        }
    } catch (_err) {
        showBanner('Unable to verify Paystack payment right now.', true);
    } finally {
        if (triggerBtn) {
            triggerBtn.disabled = false;
            triggerBtn.textContent = origText;
        }
    }
}

async function reactivateArtistSubscription(triggerBtn) {
    const token = getCleanToken();
    if (!token) {
        redirectToSignin('Please sign in again.');
        return;
    }
    const origText = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = 'Updating...';
    }
    try {
        const res = await fetch(`${API_URL}/subscriptions/reactivate`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json().catch(() => ({}));
        if (handleAuthFailure(res, data)) return;
        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to reactivate subscription.', true);
            return;
        }
        showBanner(data.message || 'Subscription renewal reactivated.', false);
        await loadArtistSubscription();
    } catch (_err) {
        showBanner('Unable to connect to server.', true);
    } finally {
        if (triggerBtn) {
            triggerBtn.disabled = false;
            triggerBtn.textContent = origText;
        }
    }
}


