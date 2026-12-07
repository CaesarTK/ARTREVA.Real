// Client Dashboard JavaScript
document.addEventListener('DOMContentLoaded', async () => {
    console.log('Client dashboard loaded');

    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user') || '{}');

    const filterTabs = document.querySelectorAll('.tab-btn');
    const searchInput = document.querySelector('.search-input');
    const artistsContainer = document.getElementById('artists-container');
    const emptyState = document.getElementById('artists-empty-state');

    let currentCategory = 'All';
    let currentSearch = '';
    let allArtists = [];

    // Show small top popup after sign up ("Apply for an artist account" or "Cancel")
    const artistApplyPop = document.getElementById('artist-apply-pop');
    const popApplyBtn = document.getElementById('top-pop-apply-btn');
    const popCancelBtn = document.getElementById('top-pop-cancel-btn');

    if (artistApplyPop && localStorage.getItem('showArtistApplyPrompt') === 'true' && user.role !== 'artist') {
        artistApplyPop.style.display = 'flex';
    }

    if (popApplyBtn) {
        popApplyBtn.addEventListener('click', () => {
            localStorage.removeItem('showArtistApplyPrompt');
        });
    }

    if (popCancelBtn) {
        popCancelBtn.addEventListener('click', () => {
            localStorage.removeItem('showArtistApplyPrompt');
            if (artistApplyPop) artistApplyPop.style.display = 'none';
        });
    }

    // Check for pending approval message & unread notifications
    if (token) {
        try {
            const msgRes = await fetch('/api/messages', {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (msgRes.ok) {
                const msgData = await msgRes.json();
                const hasPendingApproval = (msgData.messages || []).some(
                    m => m.type === 'artist_approval' && m.action_status === 'pending'
                );
                const approvedBanner = document.getElementById('artist-approved-banner');
                if (hasPendingApproval && approvedBanner) {
                    approvedBanner.style.display = 'flex';
                    if (artistApplyPop) artistApplyPop.style.display = 'none';
                }
            }
        } catch (_err) {}
    }

    // Filter tab functionality
    filterTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            filterTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentCategory = tab.textContent.trim();
            renderArtists();
        });
    });

    // Search functionality
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            currentSearch = e.target.value.trim().toLowerCase();
            renderArtists();
        });
    }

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

    loadArtists();
});

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
