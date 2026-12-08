// Artist Studio JavaScript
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
                    window.location.href = 'client-dashboard.html';
                    return;
                }
            }
        }
    } catch (_err) {}

    // Tab switching
    const tabBtns = document.querySelectorAll('[data-studio-tab]');
    const tabSections = {
        works: document.getElementById('studio-tab-works'),
        requests: document.getElementById('studio-tab-requests'),
        messages: document.getElementById('studio-tab-messages'),
        profile: document.getElementById('studio-tab-profile')
    };

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const target = btn.getAttribute('data-studio-tab');
            Object.entries(tabSections).forEach(([key, el]) => {
                if (el) el.style.display = key === target ? 'flex' : 'none';
            });
        });
    });

    await loadStudioData();

    // Post new artwork form
    const postWorkForm = document.getElementById('post-work-form');
    if (postWorkForm) {
        postWorkForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = postWorkForm.querySelector('button[type="submit"]');
            const mediaInput = document.getElementById('work-media');
            const sizes = Array.from(document.querySelectorAll('input[name="work-sizes"]:checked')).map(cb => cb.value);

            if (!mediaInput.files[0]) {
                alert('Please select an image or video file.');
                return;
            }
            if (sizes.length === 0) {
                alert('Please select at least one available size.');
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
                    alert(data.message || 'Unable to publish artwork.');
                } else {
                    postWorkForm.reset();
                    await loadStudioData();
                }
            } catch (err) {
                console.error('Upload artwork error:', err);
                alert('Unable to connect to server.');
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Publish Artwork';
            }
        });
    }

    // Save artist profile form
    const profileForm = document.getElementById('artist-profile-form');
    if (profileForm) {
        profileForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const specsRaw = document.getElementById('prof-specialties').value;
            const specialties = specsRaw.split(',').map(s => s.trim()).filter(Boolean);

            const res = await fetch('/api/artists/profile', {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({
                    artistName: document.getElementById('prof-name').value.trim(),
                    state: document.getElementById('prof-state').value.trim(),
                    specialties,
                    startingPrice: document.getElementById('prof-price').value,
                    turnaround: document.getElementById('prof-turnaround').value.trim(),
                    bio: document.getElementById('prof-bio').value.trim(),
                    isAvailable: document.getElementById('prof-available').checked
                })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                alert('Artist profile updated!');
                await loadStudioData();
            } else {
                alert(data.message || 'Unable to update profile.');
            }
        });
    }
});

async function loadStudioData() {
    const token = localStorage.getItem('token');
    try {
        const res = await fetch('/api/artists/studio/me', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            return;
        }

        const { artist, artworks = [], commissions = [], messages = [] } = data;
        const currentUser = JSON.parse(localStorage.getItem('user') || '{}');

        const titleEl = document.getElementById('studio-artist-name');
        if (titleEl) {
            titleEl.textContent = artist.artist_name || currentUser.fullName || 'Artist Studio';
        }
        const previewLink = document.getElementById('preview-public-profile');
        if (previewLink && artist.id) {
            previewLink.href = `artist-profile.html?id=${encodeURIComponent(artist.id)}`;
        }

        // Fill profile form
        document.getElementById('prof-name').value = artist.artist_name || '';
        document.getElementById('prof-state').value = artist.state || '';
        document.getElementById('prof-specialties').value = (artist.specialties || []).join(', ');
        document.getElementById('prof-price').value = artist.starting_price || 25000;
        document.getElementById('prof-turnaround').value = artist.turnaround || '1-2 weeks';
        document.getElementById('prof-bio').value = artist.bio || '';
        document.getElementById('prof-available').checked = artist.is_available !== false;

        // Render works
        const worksContainer = document.getElementById('studio-works-container');
        const worksEmpty = document.getElementById('studio-works-empty');
        if (artworks.length === 0) {
            worksContainer.innerHTML = '';
            worksEmpty.style.display = 'block';
        } else {
            worksEmpty.style.display = 'none';
            worksContainer.innerHTML = artworks.map(w => `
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
                        <button type="button" class="btn-sm btn-outline" style="margin-top: 0.4rem;" onclick="deleteWork('${escapeHtml(w.id)}')">Delete</button>
                    </div>
                </div>
            `).join('');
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
            reqContainer.innerHTML = commissions.map(c => `
                <div class="order-card">
                    <div class="order-card-header">
                        <strong>${escapeHtml(c.client_name || 'Client')} · ${escapeHtml(c.size)}</strong>
                        <span class="status-badge ${escapeHtml(c.status)}">${escapeHtml(c.status)}</span>
                    </div>
                    <p style="font-size: 0.92rem; color: var(--text-gray); margin-bottom: 0.5rem;">
                        Budget: ${escapeHtml(c.budget)} · Needed by: ${escapeHtml(c.deadline)}
                    </p>
                    ${c.reference_photo_url ? `<img src="${escapeHtml(c.reference_photo_url)}" alt="Reference" style="max-width: 150px; border-radius: 8px; margin-bottom: 0.6rem; display: block;">` : ''}
                    <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
                        ${c.status === 'pending' ? `
                            <button type="button" class="btn-sm btn-green" onclick="updateCommissionStatus('${escapeHtml(c.id)}', 'accepted')">Accept</button>
                            <button type="button" class="btn-sm btn-outline" onclick="updateCommissionStatus('${escapeHtml(c.id)}', 'declined')">Decline</button>
                        ` : c.status === 'accepted' ? `
                            <button type="button" class="btn-sm btn-navy" onclick="updateCommissionStatus('${escapeHtml(c.id)}', 'in-progress')">Mark In Progress</button>
                        ` : c.status === 'in-progress' ? `
                            <button type="button" class="btn-sm btn-green" onclick="updateCommissionStatus('${escapeHtml(c.id)}', 'completed')">Mark Completed</button>
                        ` : ''}
                    </div>
                </div>
            `).join('');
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
                            <form class="inline-reply-form" onsubmit="replyToClient(event, '${escapeHtml(m.sender_id)}', '${escapeHtml(m.title || '')}')">
                                <input type="text" placeholder="Reply to client..." required>
                                <button type="submit" class="btn-sm">Send Reply</button>
                            </form>
                        ` : ''}
                    </div>
                `;
            }).join('');
        }
    } catch (error) {
        console.error('Error loading studio:', error);
    }
}

async function deleteWork(workId) {
    if (!confirm('Remove this artwork from your page?')) return;
    const token = localStorage.getItem('token');
    const res = await fetch(`/api/artists/works/${encodeURIComponent(workId)}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
    });
    if (res.ok) {
        await loadStudioData();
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
    if (res.ok) {
        await loadStudioData();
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
        await loadStudioData();
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
