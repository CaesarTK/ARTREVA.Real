// Artist Profile JavaScript
document.addEventListener('DOMContentLoaded', async () => {
    const urlParams = new URLSearchParams(window.location.search);
    const artistId = urlParams.get('id');

    const nameEl = document.getElementById('artist-name');
    const locationEl = document.getElementById('artist-location');
    const priceEl = document.getElementById('artist-price');
    const turnaroundEl = document.getElementById('artist-turnaround');
    const completedEl = document.getElementById('artist-completed');
    const bioEl = document.getElementById('artist-bio-text');
    const gridEl = document.getElementById('artist-portfolio-grid');
    const reqLink = document.getElementById('request-commission-link');
    const msgBtn = document.getElementById('open-message-modal-btn');
    const modal = document.getElementById('message-artist-modal');
    const closeModalBtn = document.getElementById('close-message-modal');
    const modalArtistName = document.getElementById('modal-artist-name');
    const msgForm = document.getElementById('message-artist-form');

    if (!artistId) {
        if (gridEl) gridEl.innerHTML = '<div class="portfolio-item">Select an artist from Explore.</div>';
        return;
    }

    try {
        const res = await fetch(`/api/artists/${encodeURIComponent(artistId)}`);
        const data = await res.json();

        if (!res.ok || !data.success || !data.artist) {
            if (nameEl) nameEl.textContent = 'Artist not found';
            if (gridEl) gridEl.innerHTML = '<div class="portfolio-item">Artist profile unavailable.</div>';
            return;
        }

        const artist = data.artist;
        const displayName = artist.artist_name || artist.user_profiles?.full_name || artist.account_name || 'Verified Artist';
        const specs = (artist.specialties && artist.specialties.length > 0) ? artist.specialties.join(', ') : 'Hand-drawn art';

        if (nameEl) nameEl.textContent = displayName;
        if (modalArtistName) modalArtistName.textContent = displayName;
        if (locationEl) locationEl.textContent = `${artist.state || 'Nigeria'} · ${specs}`;
        if (priceEl) priceEl.textContent = `₦${Number(artist.starting_price || 25000).toLocaleString()}`;
        if (turnaroundEl) turnaroundEl.textContent = artist.turnaround || '1-2 weeks';
        if (completedEl) completedEl.textContent = String(artist.completed_orders || 0);
        if (bioEl) bioEl.textContent = artist.bio || 'Verified Artreva artist creating custom hand-drawn pieces.';

        if (reqLink) {
            reqLink.href = `request-commission.html?artistId=${encodeURIComponent(artist.id)}`;
        }
        if (msgBtn) {
            msgBtn.style.display = 'inline-flex';
        }

        const works = artist.artworks || [];
        const files = artist.portfolio_files || [];

        if (works.length > 0) {
            gridEl.innerHTML = works.map(w => `
                <div class="work-card">
                    <div class="work-media">
                        ${w.media_type === 'video'
                            ? `<video src="${escapeHtml(w.media_url)}" controls></video>`
                            : `<img src="${escapeHtml(w.media_url)}" alt="${escapeHtml(w.title)}">`}
                    </div>
                    <div class="work-info">
                        <div class="work-title">${escapeHtml(w.title)}</div>
                        <div class="work-meta">${escapeHtml(w.category)} · Sizes: ${escapeHtml((w.sizes || []).join(', '))}</div>
                        <div class="work-price">₦${Number(w.price || 0).toLocaleString()} · ${escapeHtml(w.turnaround || '')}</div>
                        <p class="work-desc">${escapeHtml(w.description)}</p>
                    </div>
                </div>
            `).join('');
        } else if (files.length > 0) {
            gridEl.innerHTML = files.map(f => `
                <div class="work-card">
                    <div class="work-media">
                        ${f.file_type === 'video'
                            ? `<video src="${escapeHtml(f.file_path)}" controls></video>`
                            : `<img src="${escapeHtml(f.file_path)}" alt="Portfolio work">`}
                    </div>
                </div>
            `).join('');
        } else {
            gridEl.innerHTML = '<div class="portfolio-item">No works posted yet.</div>';
        }

        if (msgBtn && modal) {
            msgBtn.addEventListener('click', () => {
                if (!localStorage.getItem('token')) {
                    window.location.href = `signin.html?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
                    return;
                }
                modal.style.display = 'flex';
            });
        }

        if (closeModalBtn && modal) {
            closeModalBtn.addEventListener('click', () => {
                modal.style.display = 'none';
            });
        }

        if (msgForm) {
            msgForm.addEventListener('submit', async (e) => {
                e.preventDefault();
                const token = localStorage.getItem('token');
                const body = document.getElementById('client-message-text').value.trim();
                if (!token || !body) return;

                const sendRes = await fetch('/api/messages', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({
                        artistId: artist.id,
                        title: `Inquiry for ${displayName}`,
                        body
                    })
                });
                const sendData = await sendRes.json();
                if (sendRes.ok && sendData.success) {
                    modal.style.display = 'none';
                    msgForm.reset();
                    alert('Message sent! View replies in your Messages tab.');
                } else {
                    alert(sendData.message || 'Could not send message.');
                }
            });
        }
    } catch (error) {
        console.error('Error loading artist profile:', error);
    }
});

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
