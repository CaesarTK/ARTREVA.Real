// Client Dashboard JavaScript
const API_URL = '/api';

let allArtists = [];
let activeCategory = 'all';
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
    loadArtists();
    loadClientGallery();
});

async function loadArtists() {
    const container = document.getElementById('artists-container');
    const emptyState = document.getElementById('artists-empty-state');
    try {
        const res = await fetch(`${API_URL}/artists?limit=50&_t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        allArtists = data.success && Array.isArray(data.artists) ? data.artists : [];
        renderFilteredArtists();
    } catch (error) {
        console.error('Error fetching artists:', error);
        if (container) container.innerHTML = '';
        if (emptyState) emptyState.style.display = 'block';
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

        const matchesCategory = activeCategory === 'all' ||
            specs.includes(activeCategory) ||
            bio.includes(activeCategory) ||
            (activeCategory === 'portraits' && (specs.includes('charcoal') || specs.includes('pencil') || specs.includes('graphite')));

        const matchesQuery = !query || name.includes(query) || specs.includes(query) || bio.includes(query) || state.includes(query);
        return matchesCategory && matchesQuery;
    });

    if (filtered.length === 0) {
        container.innerHTML = '';
        if (emptyState) emptyState.style.display = 'block';
        return;
    }

    if (emptyState) emptyState.style.display = 'none';
    container.innerHTML = filtered.map(createArtistCard).join('');
}

function createArtistCard(artist) {
    const name = artist.user_profiles?.full_name || artist.account_name || 'Artreva Artist';
    const location = artist.state || 'Nigeria';
    const specialties = Array.isArray(artist.specialties) && artist.specialties.length > 0
        ? artist.specialties.join(', ')
        : 'Graphite & Charcoal';
    const avatarUrl = artist.avatar_url || artist.user_profiles?.avatar_url || '';
    const firstPortfolioImg = (artist.portfolio_files || []).find(f => f.file_type !== 'video')?.file_path || '';
    const initial = name.charAt(0).toUpperCase();
    const expYears = artist.years_of_experience ?? 0;

    const avatarMarkup = avatarUrl
        ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(name)}" class="artist-card-avatar-img">`
        : `<div class="artist-card-avatar-fallback">${escapeHtml(initial)}</div>`;

    const thumbMarkup = firstPortfolioImg
        ? `<img src="${escapeHtml(firstPortfolioImg)}" alt="${escapeHtml(name)} artwork" class="artist-thumb-img">`
        : avatarMarkup;

    return `
        <div class="artist-card">
            <div class="artist-thumbnail" onclick="window.location.href='artist-profile.html?id=${encodeURIComponent(artist.id)}'">
                ${thumbMarkup}
            </div>
            <div class="artist-details">
                <div class="artist-card-header" onclick="window.location.href='artist-profile.html?id=${encodeURIComponent(artist.id)}'">
                    <div class="artist-mini-avatar">${avatarMarkup}</div>
                    <div>
                        <h3 class="artist-card-name">${escapeHtml(name)}</h3>
                        <p class="artist-card-meta">${escapeHtml(location)} · ${escapeHtml(specialties)}</p>
                    </div>
                </div>
                <p class="artist-card-price">${expYears} yrs experience · ${artist.completed_orders ?? 0} completed pieces</p>
                <div class="artist-card-actions">
                    <a href="artist-profile.html?id=${encodeURIComponent(artist.id)}" class="btn-card-secondary">View profile</a>
                    <a href="messages.html?to=${encodeURIComponent(artist.user_id || artist.id)}" class="btn-card-primary">Message artist</a>
                </div>
            </div>
        </div>
    `;
}

async function loadClientGallery() {
    const section = document.getElementById('client-gallery-section');
    const grid = document.getElementById('client-gallery-grid');
    if (!section || !grid) return;

    try {
        const res = await fetch(`${API_URL}/gallery?_t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        if (!data.success || !Array.isArray(data.items) || data.items.length === 0) return;

        galleryLightboxItems = data.items.filter(item => item.imageUrl);
        if (galleryLightboxItems.length === 0) return;

        section.style.display = 'block';
        grid.innerHTML = galleryLightboxItems.map((item, idx) => `
            <button type="button" class="gallery-showcase-tile" data-index="${idx}">
                <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Gallery image')}" loading="lazy">
                <span class="gallery-showcase-caption">${escapeHtml(item.title || 'Artwork')}</span>
            </button>
        `).join('');

        grid.querySelectorAll('.gallery-showcase-tile').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.getAttribute('data-index'), 10) || 0;
                openGalleryLightbox(idx);
            });
        });
    } catch (error) {
        console.error('Error loading gallery:', error);
    }
}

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
    if (!galleryLightboxItems.length) return;
    lightboxIndex = (index + galleryLightboxItems.length) % galleryLightboxItems.length;
    const item = galleryLightboxItems[lightboxIndex];
    const lightbox = document.getElementById('gallery-lightbox');
    const stage = document.getElementById('lightbox-stage');
    const caption = document.getElementById('lightbox-caption');
    const counter = document.getElementById('lightbox-counter');
    if (!lightbox || !stage) return;

    stage.innerHTML = `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Artwork')}">`;
    if (caption) caption.textContent = item.caption || item.title || 'Artreva Gallery';
    if (counter) counter.textContent = `${lightboxIndex + 1} / ${galleryLightboxItems.length}`;
    lightbox.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function stepLightbox(delta) {
    if (!galleryLightboxItems.length) return;
    openGalleryLightbox(lightboxIndex + delta);
}

function closeGalleryLightbox() {
    const lightbox = document.getElementById('gallery-lightbox');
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
