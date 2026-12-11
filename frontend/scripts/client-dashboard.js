// Client Dashboard JavaScript
const API_URL = '/api';

let allArtists = [];
let activeCategory = 'all';
let allGalleryItems = [];
let galleryCategories = [];
let activeGalleryCategory = 'all';
let galleryLightboxItems = [];
let lightboxIndex = 0;

document.addEventListener('DOMContentLoaded', () => {
    const filterTabs = document.querySelectorAll('.tab-btn');
    const searchInput = document.querySelector('.search-input');

    filterTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            filterTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            activeCategory = (tab.getAttribute('data-category') || tab.textContent || 'all').trim().toLowerCase();
            renderFilteredArtists();
        });
    });

    if (searchInput) {
        searchInput.addEventListener('input', () => {
            renderFilteredArtists();
        });
    }

    initGalleryLightbox();
    loadArtistApplicationBanner();
    loadArtists();
    loadClientGallery();
});

async function loadArtistApplicationBanner() {
    const bar = document.getElementById('client-artist-status-bar');
    if (!bar) return;

    const rawToken = localStorage.getItem('token');
    const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';
    if (!token) return;

    let user = {};
    try {
        user = JSON.parse(localStorage.getItem('user') || '{}');
    } catch (_e) {}

    if (user.role === 'artist') return;

    const dismissKey = `artreva_dismissed_apply_banner_${user.id || 'default'}`;

    const renderApplyBanner = () => {
        if (localStorage.getItem(dismissKey) === '1') {
            bar.style.display = 'none';
            return;
        }
        bar.className = 'top-pop-banner top-pop-apply';
        bar.innerHTML = `
            <div class="top-pop-text">
                <strong>Apply as an artist</strong>
                <span>Want to showcase and sell your hand-drawn artwork on Artreva? Complete your artist application.</span>
            </div>
            <div class="top-pop-actions">
                <a href="artist-application.html" class="top-pop-btn-apply">Apply as an artist</a>
                <button type="button" id="dismiss-apply-banner-btn" class="top-pop-btn-cancel" aria-label="Cancel artist application prompt">Cancel</button>
            </div>
        `;
        bar.style.display = 'flex';
        const dismissBtn = document.getElementById('dismiss-apply-banner-btn');
        if (dismissBtn) {
            dismissBtn.addEventListener('click', () => {
                localStorage.setItem(dismissKey, '1');
                bar.style.display = 'none';
            });
        }
    };

    try {
        const res = await fetch(`${API_URL}/artists/application?_t=${Date.now()}`, {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (res.status === 404) {
            renderApplyBanner();
            return;
        }

        if (!res.ok) return;
        const data = await res.json();
        const app = data.application;
        if (!app) {
            renderApplyBanner();
            return;
        }

        if (app.application_status === 'pending') {
            bar.className = 'top-pop-banner top-pop-pending';
            bar.innerHTML = `
                <div class="top-pop-text">
                    <strong>Artist application pending</strong>
                    <span>Your application has been submitted. Response will be sent within 48 hours.</span>
                </div>
            `;
            bar.style.display = 'flex';
        } else if (app.application_status === 'rejected') {
            bar.className = 'top-pop-banner top-pop-rejected';
            const reason = app.rejection_reason ? escapeHtml(app.rejection_reason) : 'Please review your application details and try again.';
            bar.innerHTML = `
                <div class="top-pop-text">
                    <strong>Artist application not approved</strong>
                    <span>${reason}</span>
                </div>
                <div class="top-pop-actions">
                    <a href="artist-application.html" class="top-pop-btn-apply">Apply as an artist</a>
                </div>
            `;
            bar.style.display = 'flex';
        }
    } catch (_err) {}
}

async function loadArtists() {
    const container = document.getElementById('artists-container');
    const emptyState = document.getElementById('artists-empty-state');
    try {
        const res = await fetch(`${API_URL}/artists?limit=50&_t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            throw new Error(data.message || 'Unable to load artists');
        }
        allArtists = Array.isArray(data.artists) ? data.artists : [];
        if (emptyState) {
            const emptyHeading = emptyState.querySelector('h3');
            if (emptyHeading) emptyHeading.textContent = 'No artists match your search';
        }
        renderFilteredArtists();
    } catch (error) {
        console.error('Error fetching artists:', error);
        if (container) container.innerHTML = '';
        if (emptyState) {
            const emptyHeading = emptyState.querySelector('h3');
            if (emptyHeading) emptyHeading.textContent = 'Unable to load artists right now. Please refresh and try again.';
            emptyState.style.display = 'flex';
        }
    }
}

function renderFilteredArtists() {
    const container = document.getElementById('artists-container');
    const emptyState = document.getElementById('artists-empty-state');
    const searchInput = document.querySelector('.search-input');
    const query = (searchInput?.value || '').trim().toLowerCase();

    if (!container) return;

    const filtered = allArtists.filter(artist => {
        const name = (artist.user_profiles?.full_name || artist.account_name || '').toLowerCase();
        const specs = Array.isArray(artist.specialties) ? artist.specialties.join(' ').toLowerCase() : '';
        const bio = (artist.bio || '').toLowerCase();
        const state = (artist.state || '').toLowerCase();
        const workMetaText = Array.isArray(artist.portfolio_files)
            ? artist.portfolio_files.map(f => `${f.category || ''} ${f.size || ''} ${f.description || ''}`).join(' ').toLowerCase()
            : '';

        const matchesCategory = activeCategory === 'all' ||
            specs.includes(activeCategory) ||
            bio.includes(activeCategory) ||
            workMetaText.includes(activeCategory) ||
            (activeCategory === 'portraits' && (specs.includes('charcoal') || specs.includes('pencil') || specs.includes('graphite')));

        const matchesQuery = !query || name.includes(query) || specs.includes(query) || bio.includes(query) || state.includes(query) || workMetaText.includes(query);
        return matchesCategory && matchesQuery;
    });

    const countLabel = document.getElementById('artists-count-label');
    if (countLabel) {
        countLabel.textContent = `${filtered.length} ${filtered.length === 1 ? 'verified artist' : 'verified artists'}`;
    }

    if (filtered.length === 0) {
        container.innerHTML = '';
        if (emptyState) emptyState.style.display = 'flex';
        return;
    }

    if (emptyState) emptyState.style.display = 'none';
    container.innerHTML = filtered.map(createArtistCard).join('');

    container.querySelectorAll('img[data-fallback-monogram]').forEach(img => {
        img.addEventListener('error', () => {
            const parent = img.parentElement;
            if (!parent) return;
            const letter = img.getAttribute('data-fallback-monogram') || 'A';
            const label = img.getAttribute('data-fallback-label') || 'Artist studio';
            parent.innerHTML = `
                <div class="artist-thumb-fallback">
                    <span class="artist-thumb-monogram">${escapeHtml(letter)}</span>
                    <span class="artist-thumb-sub">${escapeHtml(label)}</span>
                </div>
            `;
        }, { once: true });
    });

    container.querySelectorAll('[data-artist-url]').forEach(el => {
        el.addEventListener('click', () => {
            const targetUrl = el.getAttribute('data-artist-url');
            if (targetUrl && /^artist-profile\.html\?id=/.test(targetUrl)) {
                window.location.href = targetUrl;
            }
        });
    });

    container.querySelectorAll('.artist-card-work-thumb').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const artistId = btn.getAttribute('data-artist-id');
            const workIdx = parseInt(btn.getAttribute('data-work-idx'), 10) || 0;
            const artist = allArtists.find(a => a.id === artistId);
            if (!artist || !Array.isArray(artist.portfolio_files)) return;
            const name = artist.user_profiles?.full_name || artist.account_name || 'Artreva Artist';
            const items = artist.portfolio_files.map((f, idx) => {
                const capParts = [`${name} (${artist.state || 'Nigeria'})`];
                if (f.category) capParts.push(`Category: ${f.category}`);
                if (f.size) capParts.push(`Size: ${f.size}`);
                if (f.description) capParts.push(f.description);
                return {
                    imageUrl: sanitizeSafeUrl(f.file_path, false),
                    fileType: (f.file_type === 'video' || /\.(mp4|mov|avi|mkv)(\?|$)/i.test(f.file_path || '')) ? 'video' : 'image',
                    title: `${name} — Work ${idx + 1}`,
                    caption: capParts.join(' · ')
                };
            }).filter(it => it.imageUrl);
            if (items.length > 0) openCustomLightbox(items, workIdx);
        });
    });
}

function sanitizeSafeUrl(raw, allowDataImage = false) {
    if (!raw || typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (allowDataImage && /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
        return trimmed;
    }
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
        return trimmed;
    }
    try {
        const parsed = new URL(trimmed, window.location.origin);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            return trimmed;
        }
    } catch (_err) {
        return '';
    }
    return '';
}

function createArtistCard(artist) {
    const name = artist.user_profiles?.full_name || artist.account_name || 'Artreva Artist';
    const location = artist.state || 'Nigeria';
    const specialties = Array.isArray(artist.specialties) && artist.specialties.length > 0
        ? artist.specialties.join(', ')
        : 'Graphite & Charcoal';
    const avatarUrl = sanitizeSafeUrl(artist.avatar_url || artist.user_profiles?.avatar_url || '', true);
    const works = Array.isArray(artist.portfolio_files) ? artist.portfolio_files : [];
    const rawFirstImg = works.find(f => f.file_type !== 'video' && !/\.(mp4|mov|avi|mkv)(\?|$)/i.test(f.file_path || ''))?.file_path || '';
    const firstPortfolioImg = sanitizeSafeUrl(rawFirstImg, false);
    const initial = name.charAt(0).toUpperCase();
    const expYears = artist.years_of_experience ?? 0;

    const avatarMarkup = avatarUrl
        ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" class="artist-card-avatar-img" referrerpolicy="no-referrer">`
        : `<div class="artist-card-avatar-fallback">${escapeHtml(initial)}</div>`;

    const thumbMarkup = firstPortfolioImg
        ? `<img src="${escapeHtml(firstPortfolioImg)}" alt="${escapeHtml(name)} artwork" class="artist-thumb-img" referrerpolicy="no-referrer" data-fallback-monogram="${escapeHtml(initial)}" data-fallback-label="${escapeHtml(specialties)}">`
        : (avatarUrl
            ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" class="artist-thumb-img" referrerpolicy="no-referrer" data-fallback-monogram="${escapeHtml(initial)}" data-fallback-label="${escapeHtml(specialties)}">`
            : `<div class="artist-thumb-fallback"><span class="artist-thumb-monogram">${escapeHtml(initial)}</span><span class="artist-thumb-sub">${escapeHtml(specialties)}</span></div>`);

    const previewWorks = works.slice(0, 4);
    const worksStripMarkup = previewWorks.length > 0
        ? `
            <div class="artist-card-works-strip">
                ${previewWorks.map((f, idx) => {
                    const safePath = sanitizeSafeUrl(f.file_path, false);
                    if (!safePath) return '';
                    const isVideo = f.file_type === 'video' || /\.(mp4|mov|avi|mkv)(\?|$)/i.test(safePath);
                    const media = isVideo
                        ? `<video src="${escapeHtml(safePath)}" muted playsinline></video>`
                        : `<img src="${escapeHtml(safePath)}" alt="${escapeHtml(name)} work ${idx + 1}" loading="lazy" referrerpolicy="no-referrer">`;
                    return `<button type="button" class="artist-card-work-thumb" data-artist-id="${escapeHtml(artist.id)}" data-work-idx="${idx}" title="View full artwork">${media}</button>`;
                }).join('')}
                ${works.length > 4 ? `<a href="artist-profile.html?id=${encodeURIComponent(artist.id)}" class="artist-card-work-more">+${works.length - 4} more</a>` : ''}
            </div>
        `
        : '';

    const profilePath = `artist-profile.html?id=${encodeURIComponent(artist.id)}`;
    return `
        <article class="artist-card">
            <div class="artist-thumbnail" data-artist-url="${escapeHtml(profilePath)}" style="cursor:pointer;">
                ${thumbMarkup}
            </div>
            <div class="artist-details">
                <div class="artist-card-header" data-artist-url="${escapeHtml(profilePath)}" style="cursor:pointer;">
                    <div class="artist-mini-avatar">${avatarMarkup}</div>
                    <div style="min-width:0;">
                        <h3 class="artist-card-name">${escapeHtml(name)}</h3>
                        <p class="artist-card-meta">${escapeHtml(location)} · ${escapeHtml(specialties)}</p>
                    </div>
                </div>
                <p class="artist-card-price">${expYears} yrs experience · ${artist.completed_orders ?? 0} completed pieces</p>
                ${worksStripMarkup}
                <div class="artist-card-actions">
                    <a href="${escapeHtml(profilePath)}" class="btn-card-secondary">View profile</a>
                    <a href="messages.html?to=${encodeURIComponent(artist.user_id || artist.id)}" class="btn-card-primary">Message artist</a>
                </div>
            </div>
        </article>
    `;
}

async function loadClientGallery() {
    const section = document.getElementById('client-gallery-section');
    const grid = document.getElementById('client-gallery-grid');
    if (!section || !grid) return;

    try {
        const res = await fetch(`${API_URL}/user-gallery?_t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (!data.success || !Array.isArray(data.items) || data.items.length === 0) return;

        allGalleryItems = data.items
            .map(item => ({ ...item, imageUrl: sanitizeSafeUrl(item.imageUrl, true) }))
            .filter(item => item.imageUrl);
        if (allGalleryItems.length === 0) return;

        galleryCategories = Array.isArray(data.categories) ? data.categories : [];
        section.style.display = 'block';
        renderClientGalleryFilters();
        renderClientGalleryGrid();
    } catch (error) {
        console.error('Error loading user gallery:', error);
    }
}

function renderClientGalleryFilters() {
    const filterBar = document.getElementById('client-gallery-filters');
    if (!filterBar) return;

    const categoryNames = [];
    const seen = new Set();
    galleryCategories.forEach(c => {
        const name = String(c.name || '').trim();
        if (name && !seen.has(name.toLowerCase())) {
            seen.add(name.toLowerCase());
            categoryNames.push(name);
        }
    });
    allGalleryItems.forEach(item => {
        const name = String(item.category || '').trim();
        if (name && !seen.has(name.toLowerCase())) {
            seen.add(name.toLowerCase());
            categoryNames.push(name);
        }
    });

    if (categoryNames.length <= 1) {
        filterBar.style.display = 'none';
        return;
    }

    filterBar.style.display = 'flex';
    const buttons = [{ key: 'all', label: 'All works' }, ...categoryNames.map(n => ({ key: n.toLowerCase(), label: n }))];
    filterBar.innerHTML = buttons.map(b => `
        <button type="button" class="tab-btn ${activeGalleryCategory === b.key ? 'active' : ''}" data-gallery-cat="${escapeHtml(b.key)}">
            ${escapeHtml(b.label)}
        </button>
    `).join('');

    filterBar.querySelectorAll('[data-gallery-cat]').forEach(btn => {
        btn.addEventListener('click', () => {
            activeGalleryCategory = btn.getAttribute('data-gallery-cat') || 'all';
            renderClientGalleryFilters();
            renderClientGalleryGrid();
        });
    });
}

function renderClientGalleryGrid() {
    const grid = document.getElementById('client-gallery-grid');
    if (!grid) return;

    galleryLightboxItems = activeGalleryCategory === 'all'
        ? allGalleryItems.slice()
        : allGalleryItems.filter(i => String(i.category || '').trim().toLowerCase() === activeGalleryCategory);

    if (galleryLightboxItems.length === 0) {
        grid.innerHTML = '<div class="portfolio-empty-card" style="grid-column: 1 / -1;">No gallery artworks in this category yet.</div>';
        return;
    }

    grid.innerHTML = galleryLightboxItems.map((item, idx) => `
        <button type="button" class="gallery-showcase-tile" data-index="${idx}">
            <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Gallery image')}" loading="lazy" decoding="async" referrerpolicy="no-referrer">
            <span class="gallery-showcase-caption">${escapeHtml(item.title || 'Artwork')}${item.category ? ` · ${escapeHtml(item.category)}` : ''}</span>
        </button>
    `).join('');

    grid.querySelectorAll('.gallery-showcase-tile').forEach(btn => {
        btn.addEventListener('click', () => {
            const idx = parseInt(btn.getAttribute('data-index'), 10) || 0;
            openGalleryLightbox(idx);
        });
    });
}

let activeLightboxItems = [];

function initGalleryLightbox() {
    const lightbox = document.getElementById('gallery-lightbox');
    const closeBtn = document.getElementById('lightbox-close-btn');
    const prevBtn = document.getElementById('lightbox-prev-btn');
    const nextBtn = document.getElementById('lightbox-next-btn');
    if (!lightbox) return;

    if (closeBtn) closeBtn.addEventListener('click', closeGalleryLightbox);
    if (prevBtn) prevBtn.addEventListener('click', () => stepLightbox(-1));
    if (nextBtn) nextBtn.addEventListener('click', () => stepLightbox(1));

    lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox) closeGalleryLightbox();
    });

    document.addEventListener('keydown', (e) => {
        if (lightbox.style.display !== 'flex') return;
        if (e.key === 'Escape') closeGalleryLightbox();
        if (e.key === 'ArrowLeft') stepLightbox(-1);
        if (e.key === 'ArrowRight') stepLightbox(1);
    });
}

function openGalleryLightbox(index) {
    openCustomLightbox(galleryLightboxItems, index);
}

function openCustomLightbox(items, index) {
    if (!Array.isArray(items) || !items.length) return;
    activeLightboxItems = items;
    lightboxIndex = (index + activeLightboxItems.length) % activeLightboxItems.length;
    const item = activeLightboxItems[lightboxIndex];
    const lightbox = document.getElementById('gallery-lightbox');
    const stage = document.getElementById('lightbox-stage');
    const caption = document.getElementById('lightbox-caption');
    const counter = document.getElementById('lightbox-counter');
    if (!lightbox || !stage) return;

    if (item.fileType === 'video') {
        stage.innerHTML = `<video src="${escapeHtml(item.imageUrl)}" controls autoplay style="max-width:92vw;max-height:78vh;border-radius:12px;"></video>`;
    } else {
        stage.innerHTML = `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Artwork')}">`;
    }
    if (caption) caption.textContent = item.caption || item.title || 'Artreva Gallery';
    if (counter) counter.textContent = `${lightboxIndex + 1} / ${activeLightboxItems.length}`;
    lightbox.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function stepLightbox(delta) {
    if (!activeLightboxItems.length) return;
    openCustomLightbox(activeLightboxItems, lightboxIndex + delta);
}

function closeGalleryLightbox() {
    const lightbox = document.getElementById('gallery-lightbox');
    const stage = document.getElementById('lightbox-stage');
    if (stage) stage.innerHTML = '';
    if (lightbox) lightbox.style.display = 'none';
    document.body.style.overflow = '';
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
