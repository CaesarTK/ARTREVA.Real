// Admin Individual Artist Messaging JavaScript
const API_URL = '/api';

let adminId = '';
let artistsList = [];
let conversations = [];
let activePartnerId = null;
let activePartnerInfo = null;
let activeTab = 'inbox';
let isSending = false;
let pollTimer = null;

function getAdminToken() {
    const raw = localStorage.getItem('adminToken');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function redirectToAdminSignin() {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminLoggedIn');
    window.location.href = 'admin-signin.html';
}

document.addEventListener('DOMContentLoaded', async () => {
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminToken = getAdminToken();
    if (!adminLoggedIn || adminLoggedIn !== 'true' || !adminToken) {
        redirectToAdminSignin();
        return;
    }

    initLogoutModal();
    initPickArtistModal();
    initTabsAndSearch();
    initComposer();

    await Promise.all([loadArtists(), loadConversations()]);

    const params = new URLSearchParams(window.location.search);
    const toId = (params.get('to') || '').trim();
    if (toId) {
        await openThread(toId, true);
    } else if (conversations.length > 0) {
        await openThread(conversations[0].partnerId, false);
    }

    pollTimer = setInterval(async () => {
        if (document.visibilityState !== 'visible' || isSending) return;
        await loadConversations();
        if (activePartnerId) {
            await refreshThread(false);
        }
    }, 5000);
});

function initLogoutModal() {
    let storedAdmin = {};
    try { storedAdmin = JSON.parse(localStorage.getItem('admin') || '{}'); } catch (_e) {}
    adminId = storedAdmin.id || '';

    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        const avatar = adminProfile.querySelector('.admin-avatar');
        const label = adminProfile.querySelector('span');
        const name = storedAdmin.fullName || 'Admin';
        if (avatar) avatar.textContent = name.charAt(0).toUpperCase();
        if (label) label.textContent = name;
        adminProfile.addEventListener('click', () => {
            const modal = document.getElementById('adminLogoutModal');
            if (modal) modal.style.display = 'flex';
        });
    }

    const cancelBtn = document.getElementById('cancel-admin-logout');
    const confirmBtn = document.getElementById('confirm-admin-logout');
    const modal = document.getElementById('adminLogoutModal');

    if (cancelBtn && modal) cancelBtn.addEventListener('click', () => { modal.style.display = 'none'; });
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
    if (confirmBtn) {
        confirmBtn.addEventListener('click', () => {
            localStorage.removeItem('adminToken');
            localStorage.removeItem('admin');
            localStorage.removeItem('adminLoggedIn');
            localStorage.removeItem('adminEmail');
            window.location.href = 'admin-signin.html';
        });
    }
}

function initTabsAndSearch() {
    const tabs = document.querySelectorAll('.messages-tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            activeTab = tab.getAttribute('data-tab') || 'inbox';
            renderSidebarList();
        });
    });

    const searchInput = document.getElementById('admin-msg-search');
    if (searchInput) {
        searchInput.addEventListener('input', renderSidebarList);
    }
}

function initPickArtistModal() {
    const openBtn = document.getElementById('open-pick-artist-btn');
    const modal = document.getElementById('adminPickArtistModal');
    const closeBtn = document.getElementById('close-pick-artist-modal');
    const searchInput = document.getElementById('pick-artist-search');

    if (openBtn && modal) {
        openBtn.addEventListener('click', async () => {
            await loadArtists();
            renderArtistPicker(searchInput?.value || '');
            modal.style.display = 'flex';
            if (searchInput) searchInput.focus();
        });
    }
    if (closeBtn && modal) closeBtn.addEventListener('click', () => { modal.style.display = 'none'; });
    if (modal) modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
    if (searchInput) searchInput.addEventListener('input', () => renderArtistPicker(searchInput.value));
}

function renderArtistPicker(query) {
    const listEl = document.getElementById('pick-artist-list');
    if (!listEl) return;

    const q = (query || '').trim().toLowerCase();
    const filtered = artistsList.filter(a => {
        const name = (a.fullName || '').toLowerCase();
        const email = (a.email || '').toLowerCase();
        const state = (a.state || '').toLowerCase();
        const specs = Array.isArray(a.specialties) ? a.specialties.join(' ').toLowerCase() : '';
        return !q || name.includes(q) || email.includes(q) || state.includes(q) || specs.includes(q);
    });

    if (filtered.length === 0) {
        listEl.innerHTML = '<p style="color:#6B6B7B; text-align:center; padding:1rem;">No artists found.</p>';
        return;
    }

    listEl.innerHTML = filtered.map(a => `
        <button type="button" class="pick-artist-row" data-user-id="${escapeHtml(a.id)}" style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;padding:0.75rem;border:1px solid #E5E7EB;border-radius:10px;background:#fff;cursor:pointer;text-align:left;width:100%;">
            <div style="display:flex;align-items:center;gap:0.75rem;min-width:0;">
                <div class="artist-avatar-placeholder" style="width:40px;height:40px;overflow:hidden;flex-shrink:0;">
                    ${a.avatarUrl ? `<img src="${escapeHtml(a.avatarUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;">` : escapeHtml((a.fullName || 'A').charAt(0).toUpperCase())}
                </div>
                <div style="min-width:0;">
                    <div style="font-weight:600;color:#2B2D42;">${escapeHtml(a.fullName)}</div>
                    <div style="font-size:0.8rem;color:#6B6B7B;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(a.email || a.state || 'Artist')} · ${escapeHtml(a.applicationStatus)}</div>
                </div>
            </div>
            <span class="btn-primary" style="padding:0.4rem 0.85rem;font-size:0.82rem;">Message</span>
        </button>
    `).join('');

    listEl.querySelectorAll('.pick-artist-row').forEach(btn => {
        btn.addEventListener('click', async () => {
            const uid = btn.getAttribute('data-user-id');
            const modal = document.getElementById('adminPickArtistModal');
            if (modal) modal.style.display = 'none';
            if (uid) await openThread(uid, true);
        });
    });
}

function initComposer() {
    const form = document.getElementById('admin-chat-form');
    const input = document.getElementById('admin-chat-input');
    const sendBtn = document.getElementById('admin-chat-send-btn');

    if (!form) return;
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activePartnerId || !input || isSending) return;

        const content = input.value.trim();
        if (!content) return;

        const adminToken = getAdminToken();
        if (!adminToken) {
            redirectToAdminSignin();
            return;
        }

        isSending = true;
        if (sendBtn) {
            sendBtn.disabled = true;
            sendBtn.textContent = 'Sending...';
        }

        try {
            const res = await fetch(`${API_URL}/admin/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({ recipientId: activePartnerId, content })
            });

            if (res.status === 401 || res.status === 403) {
                redirectToAdminSignin();
                return;
            }

            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showBanner(data.message || 'Unable to send message.', true);
                return;
            }

            input.value = '';
            await Promise.all([refreshThread(true), loadConversations()]);
            renderSidebarList();
            input.focus();
        } catch (_err) {
            showBanner('Error sending message.', true);
        } finally {
            isSending = false;
            if (sendBtn) {
                sendBtn.disabled = false;
                sendBtn.textContent = 'Send';
            }
        }
    });
}

async function loadArtists() {
    const adminToken = getAdminToken();
    if (!adminToken) return;
    try {
        const res = await fetch(`${API_URL}/admin/messages/artists?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${adminToken}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) return;
        const data = await res.json().catch(() => ({}));
        artistsList = (data.success && Array.isArray(data.artists)) ? data.artists : [];
    } catch (err) {
        console.error('Error loading artists for messaging:', err);
    }
}

async function loadConversations() {
    const adminToken = getAdminToken();
    if (!adminToken) return;
    try {
        const res = await fetch(`${API_URL}/admin/messages/conversations?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${adminToken}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (data.adminId) adminId = data.adminId;
        conversations = (data.success && Array.isArray(data.conversations)) ? data.conversations : [];
        const inboxTab = document.getElementById('tab-inbox-btn');
        if (inboxTab) inboxTab.textContent = `Inbox (${conversations.length})`;
        renderSidebarList();
    } catch (err) {
        console.error('Error loading conversations:', err);
    }
}

function renderSidebarList() {
    const listEl = document.getElementById('admin-conversations-list');
    const query = (document.getElementById('admin-msg-search')?.value || '').trim().toLowerCase();
    if (!listEl) return;

    if (activeTab === 'artists') {
        const filteredArtists = artistsList.filter(a => {
            const n = (a.fullName || '').toLowerCase();
            const em = (a.email || '').toLowerCase();
            return !query || n.includes(query) || em.includes(query);
        });
        if (filteredArtists.length === 0) {
            listEl.innerHTML = `<div class="empty-state"><p>No artists found</p></div>`;
            return;
        }
        listEl.innerHTML = filteredArtists.map(a => {
            const isActive = a.id === activePartnerId;
            return `
                <div class="conversation-item ${isActive ? 'active' : ''}" data-partner-id="${escapeHtml(a.id)}">
                    <div class="artist-avatar-placeholder" style="width:44px;height:44px;overflow:hidden;flex-shrink:0;">
                        ${a.avatarUrl ? `<img src="${escapeHtml(a.avatarUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;">` : escapeHtml((a.fullName || 'A').charAt(0).toUpperCase())}
                    </div>
                    <div class="conversation-info">
                        <div class="conversation-header">
                            <span class="conversation-name">${escapeHtml(a.fullName)}</span>
                            <span class="conversation-time">${escapeHtml(a.applicationStatus)}</span>
                        </div>
                        <div class="conversation-preview">${escapeHtml(a.email || a.state || 'Click to message')}</div>
                    </div>
                </div>
            `;
        }).join('');

        listEl.querySelectorAll('.conversation-item').forEach(el => {
            el.addEventListener('click', () => {
                const pid = el.getAttribute('data-partner-id');
                if (pid) openThread(pid, true);
            });
        });
        return;
    }

    let items = [...conversations];
    if (activePartnerId && activePartnerInfo && !items.some(c => c.partnerId === activePartnerId)) {
        items.unshift({
            partnerId: activePartnerId,
            partner: activePartnerInfo,
            lastMessage: 'New direct message',
            unreadCount: 0,
            updatedAt: null
        });
    }

    if (activeTab === 'unread') {
        items = items.filter(c => (c.unreadCount || 0) > 0);
    }

    if (query) {
        items = items.filter(c => (c.partner?.fullName || '').toLowerCase().includes(query) || (c.lastMessage || '').toLowerCase().includes(query));
    }

    if (items.length === 0) {
        listEl.innerHTML = `
            <div class="empty-state">
                <p>No messages yet</p>
                <p class="empty-state-hint">Click "+ Message Artist" to contact an artist directly</p>
            </div>
        `;
        return;
    }

    listEl.innerHTML = items.map(c => {
        const p = c.partner || {};
        const name = p.fullName || 'Artist';
        const isActive = c.partnerId === activePartnerId;
        const timeStr = c.updatedAt ? new Date(c.updatedAt).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
        return `
            <div class="conversation-item ${isActive ? 'active' : ''}" data-partner-id="${escapeHtml(c.partnerId)}">
                <div class="artist-avatar-placeholder" style="width:44px;height:44px;overflow:hidden;flex-shrink:0;">
                    ${p.avatarUrl ? `<img src="${escapeHtml(p.avatarUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;">` : escapeHtml(name.charAt(0).toUpperCase())}
                </div>
                <div class="conversation-info">
                    <div class="conversation-header">
                        <span class="conversation-name">${escapeHtml(name)}</span>
                        <span class="conversation-time">${escapeHtml(timeStr)}</span>
                    </div>
                    <div class="conversation-preview">${escapeHtml(c.lastMessage || '')}</div>
                </div>
                ${c.unreadCount > 0 ? `<span class="status-badge pending" style="padding:0.15rem 0.5rem;font-size:0.75rem;">${c.unreadCount}</span>` : ''}
            </div>
        `;
    }).join('');

    listEl.querySelectorAll('.conversation-item').forEach(el => {
        el.addEventListener('click', () => {
            const pid = el.getAttribute('data-partner-id');
            if (pid) openThread(pid, true);
        });
    });
}

async function openThread(partnerUserId, focusComposer) {
    activePartnerId = partnerUserId;
    await refreshThread(true);
    renderSidebarList();
    if (focusComposer) {
        const input = document.getElementById('admin-chat-input');
        if (input) input.focus();
    }
}

async function refreshThread(scrollToBottom) {
    if (!activePartnerId) return;
    const adminToken = getAdminToken();
    if (!adminToken) return;

    try {
        const res = await fetch(`${API_URL}/admin/messages/thread/${encodeURIComponent(activePartnerId)}?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${adminToken}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToAdminSignin();
            return;
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to load conversation.', true);
            return;
        }
        if (data.adminId) adminId = data.adminId;
        activePartnerInfo = data.partner || {};
        if (activePartnerInfo.id) activePartnerId = activePartnerInfo.id;

        renderChatHeaderAndSidebar(activePartnerInfo);
        renderMessages(data.messages || [], scrollToBottom);

        const form = document.getElementById('admin-chat-form');
        if (form) form.style.display = 'block';
    } catch (err) {
        console.error('Error refreshing admin thread:', err);
    }
}

function renderChatHeaderAndSidebar(partner) {
    const header = document.getElementById('admin-chat-header');
    const avatarEl = document.getElementById('admin-chat-avatar');
    const nameEl = document.getElementById('admin-chat-partner-name');
    const subEl = document.getElementById('admin-chat-partner-sub');
    const sidebar = document.getElementById('admin-partner-sidebar');

    const name = partner.fullName || 'Artist';
    if (header) header.style.display = 'flex';
    if (avatarEl) {
        avatarEl.innerHTML = partner.avatarUrl
            ? `<img src="${escapeHtml(partner.avatarUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;">`
            : escapeHtml(name.charAt(0).toUpperCase());
    }
    if (nameEl) nameEl.textContent = name;
    if (subEl) {
        const specs = Array.isArray(partner.specialties) && partner.specialties.length > 0 ? ` · ${partner.specialties.join(', ')}` : '';
        subEl.textContent = `${partner.role === 'artist' ? 'Verified Artist' : 'Applicant / User'}${specs}`;
    }

    if (sidebar) {
        const artistMeta = artistsList.find(a => a.id === partner.id);
        sidebar.innerHTML = `
            <div class="profile-header">
                <div class="artist-avatar-placeholder profile-avatar-large" style="width:76px;height:76px;font-size:1.75rem;overflow:hidden;">
                    ${partner.avatarUrl ? `<img src="${escapeHtml(partner.avatarUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;">` : escapeHtml(name.charAt(0).toUpperCase())}
                </div>
                <div class="profile-name">${escapeHtml(name)}</div>
                <div class="profile-role">${escapeHtml(partner.role === 'artist' ? 'Verified Artist' : 'Artist Applicant / User')}</div>
                <a href="admin-artists.html" class="profile-action-btn" style="display:inline-block;text-align:center;text-decoration:none;">View in Artists</a>
            </div>
            <div class="profile-info-section">
                ${artistMeta?.email ? `<div class="profile-info-item"><div class="profile-info-label">Email</div><div class="profile-info-value">${escapeHtml(artistMeta.email)}</div></div>` : ''}
                ${partner.state ? `<div class="profile-info-item"><div class="profile-info-label">Location</div><div class="profile-info-value">${escapeHtml(partner.state)}</div></div>` : ''}
                ${Array.isArray(partner.specialties) && partner.specialties.length > 0 ? `<div class="profile-info-item"><div class="profile-info-label">Specialties</div><div class="profile-info-value">${escapeHtml(partner.specialties.join(', '))}</div></div>` : ''}
            </div>
        `;
    }
}

function renderMessages(messages, scrollToBottom) {
    const container = document.getElementById('admin-chat-messages');
    if (!container) return;

    if (!Array.isArray(messages) || messages.length === 0) {
        const name = activePartnerInfo?.fullName || 'this artist';
        container.innerHTML = `
            <div class="empty-state" style="flex:1;display:flex;align-items:center;justify-content:center;">
                <p>No messages with ${escapeHtml(name)} yet. Send a direct message below.</p>
            </div>
        `;
        return;
    }

    container.innerHTML = messages.map(m => {
        const isSentByAdmin = m.senderId === adminId;
        const timeStr = m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        return `
            <div class="message ${isSentByAdmin ? 'sent' : ''}">
                <div class="message-content">
                    <div class="message-text">${escapeHtml(m.content)}</div>
                    <div class="message-time">${escapeHtml(timeStr)}</div>
                </div>
            </div>
        `;
    }).join('');

    if (scrollToBottom) {
        container.scrollTop = container.scrollHeight;
    }
}

function showBanner(msg, isError) {
    const banner = document.getElementById('admin-msg-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.style.display = 'block';
    banner.style.background = isError ? '#FEE2E2' : '#D1FAE5';
    banner.style.color = isError ? '#991B1B' : '#065F46';
    banner.style.border = isError ? '1px solid #FCA5A5' : '1px solid #A7F3D0';
    setTimeout(() => { banner.style.display = 'none'; }, 5000);
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
