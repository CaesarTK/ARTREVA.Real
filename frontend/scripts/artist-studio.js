// Artist Page / Studio JavaScript
let studioArtworks = [];
let studioPortfolioFiles = [];
let studioGalleryFilter = 'All';
let pendingDeleteWorkId = null;

function showStudioFeedback(message, isError = false) {
    const banner = document.getElementById('studio-feedback-banner');
    if (!banner) return;
    banner.className = `studio-inline-feedback ${isError ? 'error' : 'success'}`;
    banner.textContent = message;
    banner.style.display = 'block';
    banner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function hideStudioFeedback() {
    const banner = document.getElementById('studio-feedback-banner');
    if (banner) {
        banner.style.display = 'none';
        banner.textContent = '';
    }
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

function renderAvatarElement(el, imageUrl, name) {
    if (!el) return;
    const safeAvatar = sanitizeSafeUrl(imageUrl, true);
    if (safeAvatar) {
        el.innerHTML = `<img src="${escapeHtml(safeAvatar)}" alt="${escapeHtml(name || 'Artist profile')}">`;
    } else {
        const initial = String(name || 'Artist').trim().charAt(0).toUpperCase() || 'A';
        el.textContent = initial;
    }
}

function validateAvatarFile(file) {
    if (!file) return null;
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
        return 'Profile image must be JPEG, PNG, WEBP, or GIF.';
    }
    if (file.size > 2 * 1024 * 1024) {
        return 'Profile image must be under 2MB.';
    }
    return null;
}

function activateStudioTab(targetTab) {
    const tabBtns = document.querySelectorAll('[data-studio-tab]');
    const tabSections = {
        works: document.getElementById('studio-tab-works'),
        requests: document.getElementById('studio-tab-requests'),
        messages: document.getElementById('studio-tab-messages'),
        profile: document.getElementById('studio-tab-profile')
    };

    const resolved = tabSections[targetTab] ? targetTab : 'works';
    tabBtns.forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-studio-tab') === resolved);
    });
    Object.entries(tabSections).forEach(([key, el]) => {
        if (el) el.style.display = key === resolved ? 'flex' : 'none';
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    const rawToken = localStorage.getItem('token');
    const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';
    if (!token) {
        localStorage.removeItem('token');
        window.location.href = 'signin.html';
        return;
    }

    // Verify role & keep localStorage synced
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
                localStorage.setItem('user', JSON.stringify(meData.user));
                if (meData.user.role !== 'artist') {
                    window.location.replace('client-dashboard.html');
                    return;
                }
            }
        }
    } catch (_err) {}

    // Tab switching
    const tabBtns = document.querySelectorAll('[data-studio-tab]');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            activateStudioTab(btn.getAttribute('data-studio-tab'));
        });
    });

    // Bottom nav quick-tab switching
    document.querySelectorAll('.bottom-nav [data-nav-tab]').forEach(navLink => {
        navLink.addEventListener('click', (e) => {
            const navTab = navLink.getAttribute('data-nav-tab');
            if (navTab === 'overview') return;
            e.preventDefault();
            activateStudioTab(navTab);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    });

    // Support initial ?tab=... query parameter
    const urlTab = new URLSearchParams(window.location.search).get('tab');
    if (urlTab) {
        activateStudioTab(urlTab);
    }

    // Quick Edit Profile button on Profile Summary Card
    const quickEditBtn = document.getElementById('quick-edit-profile-btn');
    if (quickEditBtn) {
        quickEditBtn.addEventListener('click', () => {
            activateStudioTab('profile');
            document.getElementById('studio-tab-profile')?.scrollIntoView({ behavior: 'smooth' });
        });
    }

    // Notification banner Review Requests button
    const notifReviewBtn = document.getElementById('studio-notif-review-btn');
    if (notifReviewBtn) {
        notifReviewBtn.addEventListener('click', () => {
            activateStudioTab('requests');
            document.getElementById('studio-tab-requests')?.scrollIntoView({ behavior: 'smooth' });
        });
    }

    // Gallery category filter buttons
    document.querySelectorAll('[data-gallery-cat]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('[data-gallery-cat]').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            studioGalleryFilter = btn.getAttribute('data-gallery-cat') || 'All';
            renderArtistWorks();
        });
    });

    await Promise.all([loadStudioData(), loadPlatformGallery()]);

    // Post new artwork form
    const postWorkForm = document.getElementById('post-work-form');
    if (postWorkForm) {
        postWorkForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            hideStudioFeedback();
            const submitBtn = postWorkForm.querySelector('button[type="submit"]');
            const mediaInput = document.getElementById('work-media');
            const sizes = Array.from(document.querySelectorAll('input[name="work-sizes"]:checked')).map(cb => cb.value);

            if (!mediaInput.files[0]) {
                showStudioFeedback('Please select an image or video file.', true);
                return;
            }
            if (sizes.length === 0) {
                showStudioFeedback('Please select at least one available size.', true);
                return;
            }

            submitBtn.disabled = true;
            submitBtn.textContent = 'Publishing...';

            const formData = new FormData();
            formData.append('media', mediaInput.files[0]);
            formData.append('title', document.getElementById('work-title').value.trim());
            formData.append('category', document.getElementById('work-category').value);
            formData.append('sizes', JSON.stringify(sizes));
            formData.append('price', document.getElementById('work-price').value);
            formData.append('turnaround', document.getElementById('work-turnaround').value.trim());
            formData.append('description', document.getElementById('work-description').value.trim());

            try {
                const res = await fetch('/api/artists/works', {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${token}` },
                    body: formData
                });
                const data = await res.json();
                if (!res.ok || !data.success) {
                    showStudioFeedback(data.message || 'Unable to publish artwork.', true);
                } else {
                    postWorkForm.reset();
                    showStudioFeedback('Artwork published to your gallery!');
                    await loadStudioData();
                }
            } catch (err) {
                console.error('Upload artwork error:', err);
                showStudioFeedback('Unable to connect to server.', true);
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Publish Artwork';
            }
        });
    }

    // Quick profile image upload directly from Profile Overview card
    const quickAvatarInput = document.getElementById('quick-avatar-input');
    if (quickAvatarInput) {
        quickAvatarInput.addEventListener('change', async (e) => {
            hideStudioFeedback();
            const file = e.target.files?.[0];
            if (!file) return;
            const errMsg = validateAvatarFile(file);
            if (errMsg) {
                showStudioFeedback(errMsg, true);
                quickAvatarInput.value = '';
                return;
            }
            const formData = new FormData();
            formData.append('profileImage', file);
            try {
                const res = await fetch('/api/artists/profile', {
                    method: 'PUT',
                    headers: { 'Authorization': `Bearer ${token}` },
                    body: formData
                });
                const data = await res.json();
                if (res.ok && data.success) {
                    showStudioFeedback('Profile photo updated!');
                    await loadStudioData();
                } else {
                    showStudioFeedback(data.message || 'Unable to update profile photo.', true);
                }
            } catch (_err) {
                showStudioFeedback('Unable to connect to server.', true);
            } finally {
                quickAvatarInput.value = '';
            }
        });
    }

    // Live preview for Profile Settings image input
    const profAvatarInput = document.getElementById('prof-avatar-input');
    const profAvatarPreview = document.getElementById('prof-avatar-preview');
    if (profAvatarInput && profAvatarPreview) {
        profAvatarInput.addEventListener('change', (e) => {
            hideStudioFeedback();
            const file = e.target.files?.[0];
            if (!file) return;
            const errMsg = validateAvatarFile(file);
            if (errMsg) {
                showStudioFeedback(errMsg, true);
                profAvatarInput.value = '';
                return;
            }
            const objectUrl = URL.createObjectURL(file);
            profAvatarPreview.innerHTML = `<img src="${objectUrl}" alt="Profile preview">`;
        });
    }

    // Save artist profile form (multipart so profile image uploads seamlessly)
    const profileForm = document.getElementById('artist-profile-form');
    if (profileForm) {
        profileForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            hideStudioFeedback();
            const specsRaw = document.getElementById('prof-specialties').value;
            const specialties = specsRaw.split(',').map(s => s.trim()).filter(Boolean);
            const selectedFile = profAvatarInput?.files?.[0];
            const errMsg = validateAvatarFile(selectedFile);
            if (errMsg) {
                showStudioFeedback(errMsg, true);
                return;
            }

            const formData = new FormData();
            formData.append('artistName', document.getElementById('prof-name').value.trim());
            formData.append('state', document.getElementById('prof-state').value.trim());
            formData.append('specialties', JSON.stringify(specialties));
            formData.append('startingPrice', document.getElementById('prof-price').value);
            formData.append('turnaround', document.getElementById('prof-turnaround').value.trim());
            formData.append('bio', document.getElementById('prof-bio').value.trim());
            formData.append('isAvailable', String(document.getElementById('prof-available').checked));
            if (selectedFile) {
                formData.append('profileImage', selectedFile);
            }

            const submitBtn = profileForm.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Saving...';
            }

            try {
                const res = await fetch('/api/artists/profile', {
                    method: 'PUT',
                    headers: { 'Authorization': `Bearer ${token}` },
                    body: formData
                });
                const data = await res.json();
                if (res.ok && data.success) {
                    if (profAvatarInput) profAvatarInput.value = '';
                    showStudioFeedback('Artist profile updated!');
                    await loadStudioData();
                } else {
                    showStudioFeedback(data.message || 'Unable to update profile.', true);
                }
            } catch (_err) {
                showStudioFeedback('Unable to connect to server.', true);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Save Artist Profile';
                }
            }
        });
    }
});

async function loadPlatformGallery() {
    const container = document.getElementById('studio-platform-gallery');
    const emptyEl = document.getElementById('studio-platform-gallery-empty');
    if (!container) return;

    try {
        const res = await fetch(`/api/gallery?_t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        const rawItems = Array.isArray(data.items)
            ? data.items
            : (Array.isArray(data.images) ? data.images : []);
        const items = data.success
            ? rawItems.filter(item => (item.imageUrl || item.image_url) && (item.section === 'gallery' || item.section === 'user' || !item.slot || item.slot === 'community'))
            : [];
        if (items.length === 0) {
            container.innerHTML = '';
            if (emptyEl) emptyEl.style.display = 'block';
            return;
        }
        if (emptyEl) emptyEl.style.display = 'none';
        container.innerHTML = items.map(item => `
            <div class="user-gallery-card" style="cursor: default;">
                <img src="${escapeHtml(item.imageUrl || item.image_url)}" alt="${escapeHtml(item.title || 'Gallery piece')}" class="user-gallery-thumb">
                <div class="user-gallery-card-body">
                    <span class="user-gallery-cat">${escapeHtml(item.category || 'Artwork')}</span>
                    <h3 class="user-gallery-title">${escapeHtml(item.title || 'Featured Piece')}</h3>
                </div>
            </div>
        `).join('');
    } catch (_err) {
        container.innerHTML = '';
        if (emptyEl) emptyEl.style.display = 'block';
    }
}

function renderArtistWorks() {
    const worksContainer = document.getElementById('studio-works-container');
    const worksEmpty = document.getElementById('studio-works-empty');
    if (!worksContainer || !worksEmpty) return;

    let items = [...studioArtworks];
    if (studioGalleryFilter && studioGalleryFilter !== 'All') {
        const target = studioGalleryFilter.toLowerCase();
        items = items.filter(w => {
            const c = (w.category || '').toLowerCase();
            return c === target || c.includes(target) || target.includes(c);
        });
    }

    const portfolioFallback = (studioGalleryFilter === 'All' && items.length === 0) ? studioPortfolioFiles : [];

    if (items.length === 0 && portfolioFallback.length === 0) {
        worksContainer.innerHTML = '';
        worksEmpty.style.display = 'block';
        return;
    }

    worksEmpty.style.display = 'none';
    const workCards = items.map(w => {
        const isConfirming = pendingDeleteWorkId === w.id;
        const safeMedia = sanitizeSafeUrl(w.media_url, true);
        return `
            <div class="work-card">
                <div class="work-media">
                    ${safeMedia ? (w.media_type === 'video'
                        ? `<video src="${escapeHtml(safeMedia)}" controls></video>`
                        : `<img src="${escapeHtml(safeMedia)}" alt="${escapeHtml(w.title)}">`) : ''}
                </div>
                <div class="work-info">
                    <div class="work-title">${escapeHtml(w.title)}</div>
                    <div class="work-meta">${escapeHtml(w.category)} · Sizes: ${escapeHtml((w.sizes || []).join(', '))}</div>
                    <div class="work-price">₦${Number(w.price || 0).toLocaleString()} · ${escapeHtml(w.turnaround || '')}</div>
                    <p class="work-desc">${escapeHtml(w.description)}</p>
                    ${isConfirming ? `
                        <div style="display:flex;gap:0.45rem;align-items:center;margin-top:0.5rem;flex-wrap:wrap;">
                            <span style="font-size:0.82rem;color:#991B1B;font-weight:600;">Remove artwork?</span>
                            <button type="button" class="btn-sm" style="background:#DC2626;" data-work-action="confirm-delete" data-work-id="${escapeHtml(w.id)}">Yes, Remove</button>
                            <button type="button" class="btn-sm btn-outline" data-work-action="cancel-delete">Cancel</button>
                        </div>
                    ` : `
                        <button type="button" class="btn-sm btn-outline" style="margin-top: 0.4rem;" data-work-action="prompt-delete" data-work-id="${escapeHtml(w.id)}">Delete</button>
                    `}
                </div>
            </div>
        `;
    }).join('');

    const portfolioCards = portfolioFallback.map((f, idx) => {
        const safeFile = sanitizeSafeUrl(f.file_path, false);
        return `
        <div class="work-card">
            <div class="work-media">
                ${safeFile ? (f.file_type === 'video'
                    ? `<video src="${escapeHtml(safeFile)}" controls></video>`
                    : `<img src="${escapeHtml(safeFile)}" alt="Portfolio sample ${idx + 1}">`) : ''}
            </div>
            <div class="work-info">
                <div class="work-title">Submitted Portfolio Piece ${idx + 1}</div>
                <div class="work-meta">From Approved Application</div>
            </div>
        </div>
    `;
    }).join('');

    worksContainer.innerHTML = workCards + portfolioCards;
    worksContainer.querySelectorAll('[data-work-action]').forEach(btn => {
        btn.addEventListener('click', () => {
            const action = btn.getAttribute('data-work-action');
            const workId = btn.getAttribute('data-work-id');
            if (action === 'prompt-delete' && workId) {
                pendingDeleteWorkId = workId;
                renderArtistWorks();
            } else if (action === 'cancel-delete') {
                pendingDeleteWorkId = null;
                renderArtistWorks();
            } else if (action === 'confirm-delete' && workId) {
                confirmDeleteWork(workId);
            }
        });
    });
}

async function confirmDeleteWork(workId) {
    const token = localStorage.getItem('token');
    const res = await fetch(`/api/artists/works/${encodeURIComponent(workId)}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
    });
    pendingDeleteWorkId = null;
    if (res.ok) {
        showStudioFeedback('Artwork removed from your gallery.');
        await loadStudioData();
    } else {
        showStudioFeedback('Unable to remove artwork.', true);
    }
}

async function loadStudioData() {
    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/artists/studio/me', {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            return;
        }

        const { artist, artworks = [], commissions = [], messages = [] } = data;
        studioArtworks = artworks;
        studioPortfolioFiles = artist.portfolio_files || [];
        const currentUser = JSON.parse(localStorage.getItem('user') || '{}');

        const displayName = artist.artist_name || currentUser.fullName || artist.account_name || 'Artist Studio';
        const specsText = (artist.specialties && artist.specialties.length > 0)
            ? artist.specialties.join(', ')
            : 'Hand-drawn art';

        const titleEl = document.getElementById('studio-artist-name');
        if (titleEl) titleEl.textContent = displayName;
        const subtitleEl = document.getElementById('studio-artist-subtitle');
        if (subtitleEl) subtitleEl.textContent = `${artist.state || 'Nigeria'} · ${specsText}`;

        const previewLink = document.getElementById('preview-public-profile');
        if (previewLink && artist.id) {
            previewLink.href = `artist-profile.html?id=${encodeURIComponent(artist.id)}`;
        }

        // Fill Profile Overview Summary Card
        const sumName = document.getElementById('summary-artist-name');
        const sumMeta = document.getElementById('summary-artist-meta');
        const sumPrice = document.getElementById('summary-price');
        const sumTurnaround = document.getElementById('summary-turnaround');
        const sumCompleted = document.getElementById('summary-completed');
        const sumAvail = document.getElementById('summary-availability');
        const sumBio = document.getElementById('summary-bio');

        if (sumName) sumName.textContent = displayName;
        if (sumMeta) sumMeta.textContent = `${artist.state || 'Nigeria'} · ${specsText}`;
        if (sumPrice) sumPrice.textContent = `₦${Number(artist.starting_price || 25000).toLocaleString()}`;
        if (sumTurnaround) sumTurnaround.textContent = artist.turnaround || '1-2 weeks';
        if (sumCompleted) sumCompleted.textContent = String(artist.completed_orders || 0);
        if (sumAvail) sumAvail.textContent = artist.is_available === false ? 'Paused' : 'Available';
        if (sumBio) sumBio.textContent = artist.bio || 'Verified Artreva artist creating custom hand-drawn works.';

        const avatarUrl = artist.profile_image_url || artist.application_form?.profileImageUrl || '';
        renderAvatarElement(document.getElementById('summary-avatar'), avatarUrl, displayName);
        renderAvatarElement(document.getElementById('prof-avatar-preview'), avatarUrl, displayName);

        // Fill profile settings form
        document.getElementById('prof-name').value = artist.artist_name || '';
        document.getElementById('prof-state').value = artist.state || '';
        document.getElementById('prof-specialties').value = (artist.specialties || []).join(', ');
        document.getElementById('prof-price').value = artist.starting_price || 25000;
        document.getElementById('prof-turnaround').value = artist.turnaround || '1-2 weeks';
        document.getElementById('prof-bio').value = artist.bio || '';
        document.getElementById('prof-available').checked = artist.is_available !== false;

        renderArtistWorks();

        // Commission request notifications
        const pendingCommissions = commissions.filter(c => (c.status || 'pending') === 'pending');
        const notifBanner = document.getElementById('studio-commission-notif-banner');
        const notifTitle = document.getElementById('studio-notif-title');
        const notifBody = document.getElementById('studio-notif-body');
        const navBadge = document.getElementById('nav-requests-badge');

        if (pendingCommissions.length > 0) {
            if (notifBanner) notifBanner.style.display = 'flex';
            if (notifTitle) {
                notifTitle.textContent = `Commission Request Notification (${pendingCommissions.length} New)`;
            }
            if (notifBody) {
                const latest = pendingCommissions[0];
                notifBody.textContent = `${latest.client_name || 'A client'} requested ${latest.size || 'a custom piece'} (${latest.budget || 'budget shared'}).`;
            }
            if (navBadge) {
                navBadge.textContent = String(pendingCommissions.length);
                navBadge.style.display = 'flex';
            }
        } else {
            if (notifBanner) notifBanner.style.display = 'none';
            if (navBadge) navBadge.style.display = 'none';
        }

        // Render commission requests
        const reqCount = document.getElementById('requests-count');
        if (reqCount) reqCount.textContent = String(commissions.length);
        const reqContainer = document.getElementById('studio-requests-container');
        const reqEmpty = document.getElementById('studio-requests-empty');

        if (commissions.length === 0) {
            reqContainer.innerHTML = '';
            reqEmpty.style.display = 'block';
        } else {
            reqEmpty.style.display = 'none';
            reqContainer.innerHTML = commissions.map(c => {
                const safeRefImg = sanitizeSafeUrl(c.reference_photo_url, true);
                return `
                <div class="order-card">
                    <div class="order-card-header">
                        <strong>${escapeHtml(c.client_name || 'Client')} · ${escapeHtml(c.size)}</strong>
                        <span class="status-badge ${escapeHtml(c.status)}">${escapeHtml(c.status)}</span>
                    </div>
                    <p style="font-size: 0.92rem; color: var(--text-gray); margin-bottom: 0.5rem;">
                        Budget: ${escapeHtml(c.budget)} · Needed by: ${escapeHtml(c.deadline)}
                    </p>
                    ${c.notes ? `<p style="font-size: 0.88rem; color: #374151; margin-bottom: 0.45rem;">${escapeHtml(c.notes)}</p>` : ''}
                    ${safeRefImg ? `<img src="${escapeHtml(safeRefImg)}" alt="Reference" style="max-width: 150px; border-radius: 8px; margin-bottom: 0.6rem; display: block;">` : ''}
                    ${c.status === 'accepted' && c.payment_status === 'unpaid' ? `<p style="font-size:0.84rem;color:#B45309;margin-bottom:0.5rem;">Approved — waiting for client part payment (₦${Number(c.part_payment_amount || 0).toLocaleString()}) for work to commence.</p>` : ''}
                    ${c.status === 'accepted' && (c.payment_status === 'partial' || c.payment_status === 'paid') ? `<p style="font-size:0.84rem;color:#15803D;margin-bottom:0.5rem;">Part payment (₦${Number(c.part_payment_amount || 0).toLocaleString()}) completed. Work can commence.</p>` : ''}
                    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                        ${c.status === 'pending' ? `
                            <button type="button" class="btn-sm btn-green" data-commission-id="${escapeHtml(c.id)}" data-commission-status="accepted">Approve &amp; Request Part Payment</button>
                            <button type="button" class="btn-sm btn-outline" data-commission-id="${escapeHtml(c.id)}" data-commission-status="declined">Decline</button>
                        ` : (c.status === 'accepted' && (c.payment_status === 'partial' || c.payment_status === 'paid')) ? `
                            <button type="button" class="btn-sm btn-navy" data-commission-id="${escapeHtml(c.id)}" data-commission-status="in-progress">Mark In Progress</button>
                        ` : c.status === 'in-progress' ? `
                            <button type="button" class="btn-sm btn-green" data-commission-id="${escapeHtml(c.id)}" data-commission-status="completed">Mark Completed</button>
                        ` : ''}
                    </div>
                </div>
            `;
            }).join('');

            reqContainer.querySelectorAll('[data-commission-status]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const commId = btn.getAttribute('data-commission-id');
                    const nextStatus = btn.getAttribute('data-commission-status');
                    if (commId && nextStatus) updateCommissionStatus(commId, nextStatus);
                });
            });
        }

        // Render messages
        const msgCount = document.getElementById('messages-count');
        if (msgCount) msgCount.textContent = String(messages.length);
        const msgContainer = document.getElementById('studio-messages-container');
        const msgEmpty = document.getElementById('studio-messages-empty');

        if (messages.length === 0) {
            msgContainer.innerHTML = '';
            msgEmpty.style.display = 'block';
        } else {
            msgEmpty.style.display = 'none';
            msgContainer.innerHTML = messages.map(m => {
                const isSentByMe = m.sender_id === currentUser.id;
                const timeStr = m.created_at ? new Date(m.created_at).toLocaleString() : '';
                const canReply = m.sender_id && !isSentByMe && m.type !== 'artist_approval';
                return `
                    <div class="message-card">
                        <div class="message-card-header">
                            <span class="message-sender">${isSentByMe ? `To: ${escapeHtml(m.recipient_name || 'Client')}` : escapeHtml(m.sender_name || 'Client')}</span>
                            <span class="message-time">${escapeHtml(timeStr)}</span>
                        </div>
                        <div class="message-title">${escapeHtml(m.title || 'Message')}</div>
                        <p class="message-body">${escapeHtml(m.body || '')}</p>
                        ${canReply ? `
                            <form class="inline-reply-form" data-recipient-id="${escapeHtml(m.sender_id)}" data-prev-title="${escapeHtml(m.title || '')}">
                                <input type="text" placeholder="Reply to client..." required>
                                <button type="submit" class="btn-sm">Send Reply</button>
                            </form>
                        ` : ''}
                    </div>
                `;
            }).join('');

            msgContainer.querySelectorAll('.inline-reply-form').forEach(form => {
                form.addEventListener('submit', (e) => {
                    const recipientId = form.getAttribute('data-recipient-id') || '';
                    const prevTitle = form.getAttribute('data-prev-title') || '';
                    replyToClient(e, recipientId, prevTitle);
                });
            });
        }
    } catch (error) {
        console.error('Error loading studio:', error);
    }
}

async function updateCommissionStatus(id, status) {
    const token = localStorage.getItem('token');
    const res = await fetch(`/api/commissions/${encodeURIComponent(id)}/status`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success) {
        showStudioFeedback(data.message || `Commission request marked as ${status}.`);
        await loadStudioData();
    } else {
        showStudioFeedback(data.message || 'Unable to update commission status.', true);
    }
}

async function replyToClient(e, recipientId, prevTitle) {
    e.preventDefault();
    const input = e.target.querySelector('input');
    const body = input.value.trim();
    const token = localStorage.getItem('token');
    if (!body || !token) return;

    const res = await fetch('/api/messages', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
            recipientId,
            title: prevTitle.startsWith('Re:') ? prevTitle : `Re: ${prevTitle || 'Message'}`,
            body
        })
    });
    if (res.ok) {
        input.value = '';
        showStudioFeedback('Reply sent to client.');
        await loadStudioData();
    } else {
        showStudioFeedback('Unable to send reply.', true);
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
