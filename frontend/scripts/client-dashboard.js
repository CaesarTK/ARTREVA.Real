// Client Dashboard JavaScript
document.addEventListener('DOMContentLoaded', async () => {
    console.log('Client dashboard loaded');

    const rawToken = localStorage.getItem('token');
    const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';
    if (rawToken && !token) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
    }
    let user = JSON.parse(localStorage.getItem('user') || '{}');

    const filterTabs = document.querySelectorAll('.tab-btn');
    const searchInput = document.querySelector('.search-input');
    const artistsContainer = document.getElementById('artists-container');
    const emptyState = document.getElementById('artists-empty-state');

    const userGalleryContainer = document.getElementById('user-gallery-container');
    const userGalleryEmpty = document.getElementById('user-gallery-empty');
    const viewAllGalleryBtn = document.getElementById('user-gallery-view-all-btn');
    const userLightbox = document.getElementById('user-gallery-lightbox');
    const lbImg = document.getElementById('user-lb-img');
    const lbTitle = document.getElementById('user-lb-title');
    const lbDesc = document.getElementById('user-lb-desc');
    const lbThumbs = document.getElementById('user-lb-thumbs');
    const lbClose = document.getElementById('user-lb-close');
    const lbPrev = document.getElementById('user-lb-prev');
    const lbNext = document.getElementById('user-lb-next');

    let currentCategory = 'All';
    let currentSearch = '';
    let allArtists = [];
    let allUserGallery = [];
    let filteredUserGallery = [];
    let activeGalleryIdx = 0;

    // Show small top popup ("Apply for an artist account" or "Cancel")
    const artistApplyPop = document.getElementById('artist-apply-pop');
    const popApplyBtn = document.getElementById('top-pop-apply-btn');
    const popCancelBtn = document.getElementById('top-pop-cancel-btn');

    const artistSignupModal = document.getElementById('artist-signup-modal');
    const artistSignupModalTitle = document.getElementById('artist-signup-modal-title');
    const artistSignupModalMessage = document.getElementById('artist-signup-modal-message');
    const artistSignupModalPrimary = document.getElementById('artist-signup-modal-primary');
    const artistSignupModalSecondary = document.getElementById('artist-signup-modal-secondary');
    const artistSignupModalClose = document.getElementById('artist-signup-modal-close');

    let onModalPrimary = () => {
        window.location.href = 'signup.html?redirect=artist-application.html';
    };
    let onModalSecondary = () => {
        closeArtistSignupModal();
    };

    function closeArtistSignupModal() {
        if (artistSignupModal) {
            artistSignupModal.style.display = 'none';
            document.body.style.overflow = '';
        }
    }

    function openArtistSignupModal(title, message, options = {}) {
        if (!artistSignupModal) {
            window.location.href = 'signup.html?redirect=artist-application.html';
            return;
        }
        if (artistSignupModalTitle) artistSignupModalTitle.textContent = title;
        if (artistSignupModalMessage) artistSignupModalMessage.textContent = message;
        if (artistSignupModalPrimary) artistSignupModalPrimary.textContent = options.primaryLabel || 'Sign Up First';
        if (artistSignupModalSecondary) artistSignupModalSecondary.textContent = options.secondaryLabel || 'Cancel';
        onModalPrimary = typeof options.onPrimary === 'function'
            ? options.onPrimary
            : () => { window.location.href = 'signup.html?redirect=artist-application.html'; };
        onModalSecondary = typeof options.onSecondary === 'function'
            ? options.onSecondary
            : closeArtistSignupModal;
        artistSignupModal.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    }

    if (artistSignupModalClose) artistSignupModalClose.addEventListener('click', closeArtistSignupModal);
    if (artistSignupModalPrimary) artistSignupModalPrimary.addEventListener('click', () => onModalPrimary());
    if (artistSignupModalSecondary) artistSignupModalSecondary.addEventListener('click', () => onModalSecondary());
    if (artistSignupModal) {
        artistSignupModal.addEventListener('click', (e) => {
            if (e.target === artistSignupModal) closeArtistSignupModal();
        });
    }

    if (popApplyBtn) {
        popApplyBtn.addEventListener('click', (e) => {
            e.preventDefault();
            localStorage.removeItem('showArtistApplyPrompt');
            const activeToken = (localStorage.getItem('token') || '').trim();
            if (!activeToken || activeToken === 'undefined' || activeToken === 'null') {
                openArtistSignupModal(
                    'Sign up first to apply',
                    'Please sign up for an account first, then sign in to apply as an artist.',
                    {
                        primaryLabel: 'Sign Up First',
                        secondaryLabel: 'Cancel',
                        onPrimary: () => {
                            window.location.href = 'signup.html?redirect=artist-application.html';
                        }
                    }
                );
                return;
            }

            let signedUser = {};
            try {
                signedUser = JSON.parse(localStorage.getItem('user') || '{}');
            } catch (_err) {}
            openArtistSignupModal(
                'Sign up first to apply as an artist',
                `You are currently signed in${signedUser.email ? ` as ${signedUser.email}` : ''}. Would you like to sign up a new account first to apply as an artist, or apply with this account?`,
                {
                    primaryLabel: 'Sign Up First',
                    secondaryLabel: 'Use Current Account',
                    onPrimary: () => {
                        localStorage.removeItem('token');
                        localStorage.removeItem('user');
                        window.location.href = 'signup.html?redirect=artist-application.html';
                    },
                    onSecondary: () => {
                        window.location.href = 'artist-application.html';
                    }
                }
            );
        });
    }

    if (popCancelBtn) {
        popCancelBtn.addEventListener('click', () => {
            localStorage.removeItem('showArtistApplyPrompt');
            localStorage.setItem('dismissedArtistApplyPrompt', 'true');
            if (artistApplyPop) artistApplyPop.style.display = 'none';
        });
    }

    // Sync signed-in existing account with backend (role, status, application & approvals)
    if (token) {
        try {
            const meRes = await fetch('/api/auth/me', {
                cache: 'no-store',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (meRes.status === 401 || meRes.status === 403) {
                const errData = await meRes.json().catch(() => ({}));
                localStorage.removeItem('token');
                localStorage.removeItem('user');
                if (errData.message) sessionStorage.setItem('authNotice', errData.message);
                window.location.replace('signin.html');
                return;
            }
            if (meRes.ok) {
                const meData = await meRes.json();
                if (meData.success && meData.user) {
                    user = meData.user;
                    localStorage.setItem('user', JSON.stringify(user));
                    if (user.role === 'artist') {
                        window.location.replace('artist-studio.html');
                        return;
                    }
                }
            }
        } catch (_err) {}

        let appStatus = null;
        try {
            const appRes = await fetch('/api/artists/application', {
                cache: 'no-store',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (appRes.ok) {
                const appData = await appRes.json();
                if (appData.success && appData.application) {
                    appStatus = appData.application;
                }
            }
        } catch (_err) {}

        const approvedBanner = document.getElementById('artist-approved-banner');
        let hasPendingApproval = Boolean(
            appStatus &&
            appStatus.application_status === 'approved' &&
            !appStatus.artist_activated &&
            appStatus.approval_action_status !== 'rejected' &&
            appStatus.approval_action_status !== 'declined'
        );

        try {
            const msgRes = await fetch('/api/messages', {
                cache: 'no-store',
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (msgRes.ok) {
                const msgData = await msgRes.json();
                const approvalMsg = (msgData.messages || []).find(m => m.type === 'artist_approval');
                if (approvalMsg) {
                    hasPendingApproval = approvalMsg.action_status === 'pending';
                }
            }
        } catch (_err) {}

        if (hasPendingApproval) {
            if (approvedBanner && !document.getElementById('artist-approval-notif-bar')) {
                approvedBanner.style.display = 'flex';
            }
            if (artistApplyPop) artistApplyPop.style.display = 'none';
        } else if (
            artistApplyPop &&
            user.role !== 'artist' &&
            !appStatus &&
            (localStorage.getItem('showArtistApplyPrompt') === 'true' ||
                localStorage.getItem('dismissedArtistApplyPrompt') !== 'true')
        ) {
            artistApplyPop.style.display = 'flex';
        }
    } else if (
        artistApplyPop &&
        (localStorage.getItem('showArtistApplyPrompt') === 'true' ||
            localStorage.getItem('dismissedArtistApplyPrompt') !== 'true')
    ) {
        artistApplyPop.style.display = 'flex';
    }

    // Filter tab functionality
    filterTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            filterTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentCategory = tab.textContent.trim();
            renderUserGallery();
            renderArtists();
        });
    });

    // Search functionality
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            currentSearch = e.target.value.trim().toLowerCase();
            renderUserGallery();
            renderArtists();
        });
    }

    async function loadUserGallery() {
        try {
            const res = await fetch('/api/gallery?section=user', { cache: 'no-store' });
            const data = await res.json();
            allUserGallery = data.success && Array.isArray(data.images) ? data.images : [];
        } catch (err) {
            console.error('Error loading user gallery:', err);
            allUserGallery = [];
        }
        renderUserGallery();
    }

    function renderUserGallery() {
        if (!userGalleryContainer) return;
        let filtered = [...allUserGallery];

        if (currentCategory && currentCategory.toLowerCase() !== 'all') {
            const catLower = currentCategory.toLowerCase();
            filtered = filtered.filter(item => {
                const cat = (item.category || '').toLowerCase();
                return cat === catLower || cat.includes(catLower) || catLower.includes(cat);
            });
        }

        if (currentSearch) {
            filtered = filtered.filter(item => {
                const text = `${item.title || ''} ${item.category || ''}`.toLowerCase();
                return text.includes(currentSearch);
            });
        }

        filteredUserGallery = filtered;

        if (viewAllGalleryBtn) {
            viewAllGalleryBtn.style.display = filtered.length > 0 ? 'inline-block' : 'none';
        }

        if (filtered.length === 0) {
            userGalleryContainer.innerHTML = '';
            if (userGalleryEmpty) {
                userGalleryEmpty.style.display = 'flex';
                userGalleryEmpty.querySelector('p').textContent = allUserGallery.length === 0
                    ? 'No gallery pieces published yet.'
                    : 'No gallery pieces match this filter.';
            }
            return;
        }

        if (userGalleryEmpty) userGalleryEmpty.style.display = 'none';
        userGalleryContainer.innerHTML = filtered.map((item, idx) => `
            <div class="user-gallery-card" data-gallery-idx="${idx}">
                <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}" class="user-gallery-thumb">
                <div class="user-gallery-card-body">
                    <span class="user-gallery-cat">${escapeHtml(item.category || 'Artwork')}</span>
                    <h3 class="user-gallery-title">${escapeHtml(item.title || 'Featured Piece')}</h3>
                </div>
            </div>
        `).join('');

        userGalleryContainer.querySelectorAll('.user-gallery-card').forEach(card => {
            card.addEventListener('click', () => {
                const idx = parseInt(card.getAttribute('data-gallery-idx') || '0', 10);
                openUserLightbox(idx);
            });
        });
    }

    function openUserLightbox(index) {
        if (!userLightbox || !filteredUserGallery.length) return;
        activeGalleryIdx = (index + filteredUserGallery.length) % filteredUserGallery.length;
        updateUserLightbox();
        userLightbox.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    }

    function updateUserLightbox() {
        const item = filteredUserGallery[activeGalleryIdx];
        if (!item) return;
        if (lbImg) {
            lbImg.src = item.image_url;
            lbImg.alt = item.title || 'Gallery image';
        }
        if (lbTitle) {
            lbTitle.textContent = `${item.title || 'Featured Piece'} (${activeGalleryIdx + 1} / ${filteredUserGallery.length})`;
        }
        if (lbDesc) {
            lbDesc.textContent = item.category || '';
        }
        if (lbThumbs) {
            lbThumbs.innerHTML = filteredUserGallery.map((img, idx) => `
                <div class="user-lb-thumb ${idx === activeGalleryIdx ? 'active' : ''}" data-lb-idx="${idx}">
                    <img src="${escapeHtml(img.image_url)}" alt="${escapeHtml(img.title || 'Artwork')}">
                </div>
            `).join('');
            lbThumbs.querySelectorAll('.user-lb-thumb').forEach(el => {
                el.addEventListener('click', () => {
                    openUserLightbox(parseInt(el.getAttribute('data-lb-idx') || '0', 10));
                });
            });
        }
    }

    function closeUserLightbox() {
        if (userLightbox) userLightbox.style.display = 'none';
        document.body.style.overflow = '';
    }

    if (viewAllGalleryBtn) viewAllGalleryBtn.addEventListener('click', () => openUserLightbox(0));
    if (lbClose) lbClose.addEventListener('click', closeUserLightbox);
    if (lbPrev) lbPrev.addEventListener('click', (e) => { e.stopPropagation(); openUserLightbox(activeGalleryIdx - 1); });
    if (lbNext) lbNext.addEventListener('click', (e) => { e.stopPropagation(); openUserLightbox(activeGalleryIdx + 1); });
    if (userLightbox) {
        userLightbox.addEventListener('click', (e) => {
            if (e.target === userLightbox) closeUserLightbox();
        });
    }
    document.addEventListener('keydown', (e) => {
        if (userLightbox && userLightbox.style.display === 'flex') {
            if (e.key === 'Escape') closeUserLightbox();
            else if (e.key === 'ArrowLeft') openUserLightbox(activeGalleryIdx - 1);
            else if (e.key === 'ArrowRight') openUserLightbox(activeGalleryIdx + 1);
        }
    });

    async function loadArtists() {
        try {
            const res = await fetch('/api/artists');
            const data = await res.json();
            allArtists = data.success && Array.isArray(data.artists) ? data.artists : [];
        } catch (err) {
            console.error('Error loading artists:', err);
            allArtists = [];
        }
        renderArtists();
    }

    function renderArtists() {
        let filtered = [...allArtists];

        if (currentCategory && currentCategory.toLowerCase() !== 'all') {
            const catLower = currentCategory.toLowerCase();
            filtered = filtered.filter(a => {
                const hasWorkInCat = (a.artworks || []).some(w => (w.category || '').toLowerCase() === catLower);
                const hasSpec = (a.specialties || []).some(s => s.toLowerCase().includes(catLower));
                return hasWorkInCat || hasSpec;
            });
        }

        if (currentSearch) {
            filtered = filtered.filter(a => {
                const name = (a.artist_name || a.user_profiles?.full_name || a.account_name || '').toLowerCase();
                const state = (a.state || '').toLowerCase();
                const bio = (a.bio || '').toLowerCase();
                const specs = (a.specialties || []).join(' ').toLowerCase();
                const worksText = (a.artworks || []).map(w => `${w.title} ${w.category} ${w.description} ${(w.sizes || []).join(' ')}`).join(' ').toLowerCase();
                return name.includes(currentSearch) || state.includes(currentSearch) || bio.includes(currentSearch) || specs.includes(currentSearch) || worksText.includes(currentSearch);
            });
        }

        if (filtered.length === 0) {
            artistsContainer.innerHTML = '';
            if (emptyState) emptyState.style.display = 'flex';
            return;
        }

        if (emptyState) emptyState.style.display = 'none';
        artistsContainer.innerHTML = filtered.map(createArtistCard).join('');
    }

    function createArtistCard(artist) {
        const name = artist.artist_name || artist.user_profiles?.full_name || artist.account_name || 'Verified Artist';
        const location = artist.state || 'Nigeria';
        const medium = (artist.specialties && artist.specialties.length > 0)
            ? artist.specialties.join(', ')
            : 'Hand-drawn art';
        const startingPrice = Number(artist.starting_price || 25000).toLocaleString();
        const turnaround = artist.turnaround || '1-2 weeks';

        const works = artist.artworks || [];
        const firstImageWork = works.find(w => w.media_type !== 'video' && w.media_url);
        const portfolioImg = (artist.portfolio_files || []).find(f => f.file_type === 'image');
        const thumbUrl = firstImageWork?.media_url || portfolioImg?.file_path || '';

        const categories = [...new Set(works.map(w => w.category).filter(Boolean))];
        const catBadges = categories.length > 0
            ? `<div class="artist-card-tags">${categories.map(c => `<span class="tag-chip">${escapeHtml(c)}</span>`).join('')}</div>`
            : '';

        return `
            <div class="artist-card" onclick="window.location.href='artist-profile.html?id=${encodeURIComponent(artist.id)}'">
                <div class="artist-thumbnail">
                    ${thumbUrl ? `<img src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(name)}" class="artist-thumb-img">` : '<span>Portfolio</span>'}
                </div>
                <div class="artist-details">
                    <h3 class="artist-card-name">${escapeHtml(name)}</h3>
                    <p class="artist-card-meta">${escapeHtml(location)} · ${escapeHtml(medium)}</p>
                    <p class="artist-card-price">From ₦${startingPrice} · ${escapeHtml(turnaround)} · ${works.length} work${works.length === 1 ? '' : 's'}</p>
                    ${catBadges}
                </div>
            </div>
        `;
    }

    await Promise.all([loadUserGallery(), loadArtists()]);
});

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
