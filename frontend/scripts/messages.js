// Two-Way User <-> Artist Messaging JavaScript
const API_URL = '/api';

let currentUser = {};
let activePartnerId = null;
let activePartnerInfo = null;
let conversations = [];
let contacts = [];
let pollInterval = null;
let isSending = false;
let pendingImageFile = null;
let pendingImageObjectUrl = '';
let lastRenderedThreadSig = '';

function getCleanToken() {
    const raw = localStorage.getItem('token');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function getStoredUser() {
    try {
        const raw = localStorage.getItem('user');
        if (!raw || raw === 'undefined' || raw === 'null') return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_e) {
        return {};
    }
}

function redirectToSignin() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    const target = `${window.location.pathname}${window.location.search}`;
    window.location.href = `signin.html?redirect=${encodeURIComponent(target)}`;
}

async function safeParseJson(res) {
    const text = await res.text();
    if (!text) return {};
    try {
        return JSON.parse(text);
    } catch (_e) {
        return { success: false, message: text };
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const token = getCleanToken();
    currentUser = getStoredUser();

    if (!token) {
        redirectToSignin();
        return;
    }

    const noticeEl = document.getElementById('messages-safety-notice');
    if (noticeEl && window.ArtrevaSafety) {
        noticeEl.innerHTML = window.ArtrevaSafety.renderSafetyNoticeMarkup(true);
    }

    initModals();
    initComposer();

    const authOk = await syncUserRole();
    if (!authOk) return;

    const params = new URLSearchParams(window.location.search);
    const targetUserId = (params.get('to') || '').trim();

    await Promise.all([loadContacts(), loadConversations(), loadAnnouncements()]);

    if (targetUserId) {
        if (targetUserId === currentUser.id) {
            showBanner('You cannot send a message to yourself.', true);
            renderEmptyPrompt();
        } else {
            await openThread(targetUserId, { focusComposer: true });
        }
    } else if (conversations.length > 0) {
        await openThread(conversations[0].partnerId);
    } else {
        renderEmptyPrompt();
    }

    pollInterval = setInterval(async () => {
        if (document.visibilityState !== 'visible' || isSending) return;
        await Promise.all([loadConversations(), loadAnnouncements()]);
        if (activePartnerId) {
            await refreshActiveThread(false);
        }
    }, 4500);
});

async function syncUserRole() {
    const token = getCleanToken();
    if (!token) {
        redirectToSignin();
        return false;
    }

    try {
        const res = await fetch(`${API_URL}/auth/me?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        if (res.status === 401 || res.status === 403) {
            redirectToSignin();
            return false;
        }
        const data = await safeParseJson(res);
        if (data.success && data.user) {
            currentUser = { ...currentUser, ...data.user };
            localStorage.setItem('user', JSON.stringify(currentUser));
        }
    } catch (_err) {}

    const subtitle = document.getElementById('messages-role-subtitle');
    const studioBtn = document.getElementById('studio-shortcut-btn');
    if (currentUser.role === 'artist') {
        if (subtitle) subtitle.textContent = 'Reply to client inquiries and manage commission chats';
        if (studioBtn) studioBtn.style.display = 'inline-flex';
    } else {
        if (subtitle) subtitle.textContent = 'Message verified artists directly about your commission';
    }
    return true;
}

function initModals() {
    const modal = document.getElementById('newMessageModal');
    const openBtn = document.getElementById('open-new-message-btn');
    const emptyStartBtn = document.getElementById('empty-start-chat-btn');
    const closeBtn = document.getElementById('close-new-msg-modal');
    const searchInput = document.getElementById('contact-search-input');

    const openPicker = async () => {
        await loadContacts();
        renderContactsPicker(searchInput?.value || '');
        if (modal) modal.style.display = 'flex';
        if (searchInput) searchInput.focus();
    };

    window.openNewMessagePicker = openPicker;

    if (openBtn) openBtn.addEventListener('click', openPicker);
    if (emptyStartBtn) emptyStartBtn.addEventListener('click', openPicker);
    if (closeBtn) closeBtn.addEventListener('click', () => {
        if (modal) modal.style.display = 'none';
    });
    if (modal) {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.style.display = 'none';
        });
    }
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            renderContactsPicker(searchInput.value);
        });
    }
    const reportBtn = document.getElementById('chat-report-btn');
    if (reportBtn) {
        reportBtn.addEventListener('click', () => {
            if (!activePartnerId || !window.ArtrevaSafety) return;
            window.ArtrevaSafety.openReportModal({
                reportedUserId: activePartnerId,
                reportedArtistId: activePartnerInfo?.artistId || '',
                reportedName: activePartnerInfo?.fullName || 'Account',
                token: getCleanToken(),
                onSubmitted: () => showBanner('Safety report submitted to Artreva Admin for review.', false)
            });
        });
    }

    const imgModal = document.getElementById('chatImageLightboxModal');
    const closeImgModalBtn = document.getElementById('close-chat-image-modal');
    if (closeImgModalBtn) {
        closeImgModalBtn.addEventListener('click', () => {
            if (imgModal) imgModal.style.display = 'none';
        });
    }
    if (imgModal) {
        imgModal.addEventListener('click', (e) => {
            if (e.target === imgModal) imgModal.style.display = 'none';
        });
    }
}

function showChatOffPlatformAlert(message) {
    const alertEl = document.getElementById('chat-offplatform-warning');
    if (!alertEl) return;
    if (!message) {
        alertEl.style.display = 'none';
        alertEl.textContent = '';
        return;
    }
    alertEl.textContent = message;
    alertEl.style.display = 'block';
}

function isAllowedChatImageFile(file) {
    if (!file) return false;
    const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp']);
    const mime = String(file.type || '').toLowerCase().split(';')[0].trim();
    const extOk = /\.(jpe?g|png|gif|webp|jfif)$/i.test(file.name || '');
    return allowedMimes.has(mime) && (extOk || !file.name);
}

function clearPendingChatImage() {
    pendingImageFile = null;
    if (pendingImageObjectUrl) {
        URL.revokeObjectURL(pendingImageObjectUrl);
        pendingImageObjectUrl = '';
    }
    const fileInput = document.getElementById('chat-image-input');
    const bar = document.getElementById('chat-image-preview-bar');
    const thumb = document.getElementById('chat-image-preview-thumb');
    const nameEl = document.getElementById('chat-image-preview-name');
    if (fileInput) fileInput.value = '';
    if (thumb) thumb.removeAttribute('src');
    if (nameEl) nameEl.textContent = 'Selected image';
    if (bar) bar.style.display = 'none';
}

function setPendingChatImage(file) {
    if (!file) {
        clearPendingChatImage();
        return false;
    }
    if (!isAllowedChatImageFile(file)) {
        clearPendingChatImage();
        showBanner('Only JPEG, PNG, GIF, or WEBP image files can be sent.', true);
        return false;
    }
    if (file.size > 10 * 1024 * 1024) {
        clearPendingChatImage();
        showBanner('Image attachment must be under 10MB.', true);
        return false;
    }

    if (pendingImageObjectUrl) {
        URL.revokeObjectURL(pendingImageObjectUrl);
    }
    pendingImageFile = file;
    pendingImageObjectUrl = URL.createObjectURL(file);

    const bar = document.getElementById('chat-image-preview-bar');
    const thumb = document.getElementById('chat-image-preview-thumb');
    const nameEl = document.getElementById('chat-image-preview-name');
    if (thumb) thumb.src = pendingImageObjectUrl;
    if (nameEl) nameEl.textContent = file.name || 'Confirmation image';
    if (bar) bar.style.display = 'flex';
    return true;
}

function initComposer() {
    const form = document.getElementById('chat-composer');
    const input = document.getElementById('chat-message-input');
    const sendBtn = document.getElementById('chat-send-btn');
    const attachBtn = document.getElementById('chat-attach-image-btn');
    const fileInput = document.getElementById('chat-image-input');
    const removeBtn = document.getElementById('chat-remove-image-btn');

    if (attachBtn && fileInput) {
        attachBtn.addEventListener('click', () => {
            if (!isSending) fileInput.click();
        });
    }

    if (fileInput) {
        fileInput.addEventListener('change', () => {
            const file = fileInput.files && fileInput.files[0];
            if (file) {
                setPendingChatImage(file);
            } else {
                clearPendingChatImage();
            }
        });
    }

    if (removeBtn) {
        removeBtn.addEventListener('click', clearPendingChatImage);
    }

    if (input) {
        if (window.ArtrevaSafety) {
            input.addEventListener('input', () => {
                const check = window.ArtrevaSafety.detectOffPlatformSolicitation(input.value);
                showChatOffPlatformAlert(check.flagged ? check.reminder : '');
            });
        }
        input.addEventListener('paste', (e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            for (const item of items) {
                if (item.kind === 'file' && item.type.startsWith('image/')) {
                    const pastedFile = item.getAsFile();
                    if (pastedFile && setPendingChatImage(pastedFile)) {
                        e.preventDefault();
                        break;
                    }
                }
            }
        });
    }

    if (!form) return;
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!activePartnerId || !input || isSending) return;

        const content = input.value.trim();
        if (!content && !pendingImageFile) {
            showBanner('Write a message or attach an image to send.', true);
            return;
        }

        const token = getCleanToken();
        if (!token) {
            redirectToSignin();
            return;
        }

        if (!currentUser.safetyAcknowledged && window.ArtrevaSafety) {
            const ackOk = await window.ArtrevaSafety.ensurePolicyAcknowledged(token);
            if (!ackOk) {
                showBanner('Please acknowledge Artreva\'s safety policy before sending messages.', true);
                return;
            }
            currentUser.safetyAcknowledged = true;
        }

        isSending = true;
        if (sendBtn) {
            sendBtn.disabled = true;
            sendBtn.textContent = pendingImageFile ? 'Uploading...' : 'Sending...';
        }

        try {
            let fetchOptions;
            if (pendingImageFile) {
                const formData = new FormData();
                formData.append('recipientId', activePartnerId);
                if (content) formData.append('content', content);
                formData.append('image', pendingImageFile);
                fetchOptions = {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`
                    },
                    body: formData
                };
            } else {
                fetchOptions = {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`
                    },
                    body: JSON.stringify({
                        recipientId: activePartnerId,
                        content
                    })
                };
            }

            const res = await fetch(`${API_URL}/messages`, fetchOptions);

            if (res.status === 401) {
                redirectToSignin();
                return;
            }

            const data = await safeParseJson(res);
            if (res.status === 403 && data.code === 'SAFETY_POLICY_ACK_REQUIRED' && window.ArtrevaSafety) {
                const ackOk = await window.ArtrevaSafety.ensurePolicyAcknowledged(token);
                if (ackOk) {
                    currentUser.safetyAcknowledged = true;
                    showBanner('Policy acknowledged. Click Send again to deliver your message.', false);
                }
                return;
            }

            if (!res.ok || !data.success) {
                showBanner(data.message || 'Could not send message.', true);
                return;
            }

            if (data.safetyWarning) {
                showChatOffPlatformAlert(data.safetyWarning);
            } else {
                showChatOffPlatformAlert('');
            }

            input.value = '';
            clearPendingChatImage();
            await Promise.all([refreshActiveThread(true), loadConversations()]);
            renderConversationsList();
            input.focus();
        } catch (err) {
            console.error('Send message error:', err);
            showBanner('Unable to send message right now.', true);
        } finally {
            isSending = false;
            if (sendBtn) {
                sendBtn.disabled = false;
                sendBtn.textContent = 'Send';
            }
        }
    });
}

async function loadContacts() {
    const token = getCleanToken();
    if (!token) return;
    try {
        const res = await fetch(`${API_URL}/messages/contacts?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        if (res.status === 401) {
            redirectToSignin();
            return;
        }
        const data = await safeParseJson(res);
        if (data.success && Array.isArray(data.contacts)) {
            contacts = data.contacts;
        }
    } catch (err) {
        console.error('Error loading contacts:', err);
    }
}

async function loadAnnouncements() {
    const token = getCleanToken();
    const strip = document.getElementById('user-announcements-strip');
    if (!token || !strip) return;

    try {
        const [msgRes, commRes] = await Promise.all([
            fetch(`${API_URL}/messages?_t=${Date.now()}`, {
                headers: { 'Authorization': `Bearer ${token}` },
                cache: 'no-store'
            }),
            currentUser.role !== 'artist'
                ? fetch(`${API_URL}/commissions/my?_t=${Date.now()}`, {
                    headers: { 'Authorization': `Bearer ${token}` },
                    cache: 'no-store'
                }).catch(() => null)
                : Promise.resolve(null)
        ]);
        if (!msgRes.ok) return;
        const data = await safeParseJson(msgRes);
        const announcements = (data.success && Array.isArray(data.announcements)) ? data.announcements : [];

        let actionCommissions = [];
        if (commRes && commRes.ok) {
            const cData = await safeParseJson(commRes);
            if (cData.success && Array.isArray(cData.commissions)) {
                actionCommissions = cData.commissions.filter(c => {
                    const fin = c.financial || {};
                    const hasPendingQuote = fin.quotation && fin.paymentStatus !== 'confirmed';
                    const needsDeliveryConfirm = fin.paymentStatus === 'confirmed' && fin.delivery?.deliveredAt && !fin.customerConfirmedAt && fin.disputeStatus !== 'open';
                    return hasPendingQuote || needsDeliveryConfirm;
                });
            }
        }

        if (announcements.length === 0 && actionCommissions.length === 0) {
            strip.style.display = 'none';
            strip.innerHTML = '';
            return;
        }

        const commCardsHtml = actionCommissions.map(c => {
            const fin = c.financial || {};
            const totalAmt = Number(fin.agreedPriceNgn || fin.quotation?.amountNgn || c.agreed_price || c.total_amount || 0);
            const isDeliveryConfirm = fin.paymentStatus === 'confirmed' && fin.delivery?.deliveredAt && !fin.customerConfirmedAt;
            if (isDeliveryConfirm) {
                return `
                    <div class="user-announcement-card commission-approved-notice">
                        <div class="user-announcement-head">
                            <span class="user-announcement-badge commission-notice">Artwork Delivered</span>
                            <span class="user-announcement-date">${escapeHtml(c.artist_name || 'Artist')} · ${escapeHtml(c.size)}</span>
                        </div>
                        <strong class="user-announcement-title">Your artwork is marked Completed &amp; Delivered</strong>
                        <p class="user-announcement-body">Inspect the delivery and confirm satisfaction on Orders to complete the order and unlock artist payout.</p>
                        <div style="margin-top:0.35rem;">
                            <a href="orders.html?order=${encodeURIComponent(c.id)}" class="btn-card-primary" style="display:inline-flex;text-decoration:none;font-size:0.84rem;padding:0.45rem 0.9rem;">Review &amp; Confirm Satisfaction</a>
                        </div>
                    </div>
                `;
            }
            const quoteAccepted = fin.quotation?.status === 'accepted';
            return `
                <div class="user-announcement-card commission-approved-notice">
                    <div class="user-announcement-head">
                        <span class="user-announcement-badge commission-notice">${quoteAccepted ? 'Awaiting Paystack Payment' : 'Official Quotation Received'}</span>
                        <span class="user-announcement-date">${escapeHtml(c.artist_name || 'Artist')} · ${escapeHtml(c.size)}</span>
                    </div>
                    <strong class="user-announcement-title">${quoteAccepted ? 'Quotation Accepted — Pay Full Agreed Price' : 'You received an official artist quotation'}</strong>
                    <p class="user-announcement-body">Agreed total: <strong>₦${totalAmt.toLocaleString()}</strong>. Full upfront payment via Paystack Checkout is required before work begins (no partial payments).</p>
                    <div style="margin-top:0.35rem;">
                        <a href="orders.html?order=${encodeURIComponent(c.id)}" class="btn-card-primary" style="display:inline-flex;text-decoration:none;font-size:0.84rem;padding:0.45rem 0.9rem;">${quoteAccepted ? `Pay ₦${totalAmt.toLocaleString()} via Paystack` : 'Review & Accept Quotation'}</a>
                    </div>
                </div>
            `;
        }).join('');

        const annCardsHtml = announcements.map(a => {
            const aud = a.audience === 'artists' ? 'Artists Notice' : 'General Announcement';
            const badgeCls = a.audience === 'artists' ? 'artist-notice' : 'general-notice';
            const dateStr = a.createdAt ? new Date(a.createdAt).toLocaleDateString() : '';
            return `
                <div class="user-announcement-card ${badgeCls}">
                    <div class="user-announcement-head">
                        <span class="user-announcement-badge ${badgeCls}">${escapeHtml(aud)}</span>
                        <span class="user-announcement-date">${escapeHtml(dateStr)}</span>
                        <button type="button" class="user-announcement-dismiss" data-ann-id="${escapeHtml(a.id)}" aria-label="Dismiss announcement">&times;</button>
                    </div>
                    <strong class="user-announcement-title">${escapeHtml(a.title)}</strong>
                    <p class="user-announcement-body">${escapeHtml(a.message)}</p>
                </div>
            `;
        }).join('');

        strip.style.display = 'flex';
        strip.innerHTML = commCardsHtml + annCardsHtml;

        strip.querySelectorAll('.user-announcement-dismiss').forEach(btn => {
            btn.addEventListener('click', async () => {
                const annId = btn.getAttribute('data-ann-id');
                if (!annId) return;
                await fetch(`${API_URL}/messages/announcements/${encodeURIComponent(annId)}/dismiss`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${token}` }
                }).catch(() => {});
                await loadAnnouncements();
            });
        });
    } catch (_err) {}
}

async function loadConversations() {
    const token = getCleanToken();
    if (!token) return;
    try {
        const res = await fetch(`${API_URL}/messages/conversations?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        if (res.status === 401) {
            redirectToSignin();
            return;
        }
        const data = await safeParseJson(res);
        conversations = data.success && Array.isArray(data.conversations) ? data.conversations : [];
        renderConversationsList();
    } catch (err) {
        console.error('Error loading conversations:', err);
    }
}

function renderEmptyPrompt() {
    const container = document.getElementById('chat-thread-messages');
    if (!container) return;

    const artistContacts = contacts.filter(c => c.role === 'artist' || c.isApprovedArtist);
    const listToShow = artistContacts.length > 0 ? artistContacts : contacts;

    const quickButtons = listToShow.slice(0, 6).map(c => {
        const roleLabel = c.role === 'admin' || c.isAdmin ? 'Admin' : c.role === 'artist' ? 'Verified Artist' : 'Client';
        const specs = Array.isArray(c.specialties) && c.specialties.length > 0 ? ` · ${c.specialties.join(', ')}` : '';
        return `
            <button type="button" class="contact-picker-item quick-empty-contact" data-user-id="${escapeHtml(c.id)}">
                <div style="display:flex; align-items:center; gap:0.75rem; min-width:0;">
                    <div class="convo-avatar">${renderAvatarMarkup(c.avatarUrl, c.fullName)}</div>
                    <div style="min-width:0;">
                        <div style="font-weight:600; color:var(--navy);">${escapeHtml(c.fullName)}</div>
                        <div style="font-size:0.82rem; color:var(--text-gray);">${escapeHtml(roleLabel + specs)}</div>
                    </div>
                </div>
                <span class="btn-card-primary" style="font-size:0.8rem; padding:0.4rem 0.75rem;">Message</span>
            </button>
        `;
    }).join('');

    container.innerHTML = `
        <div class="empty-state" id="chat-empty-prompt" style="min-height: 300px; width: 100%;">
            <h3 style="color: #2B2D42;">Start a conversation</h3>
            <p>${listToShow.length > 0
                ? 'Choose an artist below to open a chat and send your message right away.'
                : 'Choose an existing thread on the left or click "+ New message" to reach an artist or client.'}</p>
            ${listToShow.length > 0 ? `<div style="width:100%; max-width:440px; display:flex; flex-direction:column; gap:0.55rem; margin-bottom:1rem;">${quickButtons}</div>` : ''}
            <button type="button" id="empty-start-chat-btn" class="btn-new-message">Browse all contacts</button>
        </div>
    `;

    const browseBtn = document.getElementById('empty-start-chat-btn');
    if (browseBtn && typeof window.openNewMessagePicker === 'function') {
        browseBtn.addEventListener('click', window.openNewMessagePicker);
    }

    container.querySelectorAll('.quick-empty-contact').forEach(btn => {
        btn.addEventListener('click', async () => {
            const uid = btn.getAttribute('data-user-id');
            if (uid) await openThread(uid, { focusComposer: true });
        });
    });
}

function renderConversationsList() {
    const listEl = document.getElementById('conversations-list');
    const countEl = document.getElementById('conversations-count');
    if (!listEl) return;

    // Ensure activePartnerInfo appears at top even if starting a brand-new thread with 0 messages
    const displayList = [...conversations];
    if (activePartnerId && activePartnerInfo && !displayList.some(c => c.partnerId === activePartnerId)) {
        displayList.unshift({
            partnerId: activePartnerId,
            partner: activePartnerInfo,
            lastMessage: 'New conversation',
            unreadCount: 0,
            updatedAt: null
        });
    }

    if (countEl) countEl.textContent = String(displayList.length);

    if (displayList.length === 0) {
        listEl.innerHTML = `
            <div class="empty-state" style="min-height: 220px; padding: 1.5rem;">
                <p style="margin-bottom: 0.65rem;">No conversations yet.</p>
                <span style="font-size: 0.85rem; color: var(--text-gray);">Click "+ New message" to reach an artist or client.</span>
            </div>
        `;
        return;
    }

    listEl.innerHTML = displayList.map(convo => {
        const partner = convo.partner || {};
        const isPartnerAdmin = partner.role === 'admin' || partner.isAdmin;
        const name = partner.fullName || (isPartnerAdmin ? 'Artreva Admin' : 'Artreva User');
        const role = isPartnerAdmin ? 'Admin' : partner.role === 'artist' ? 'Artist' : 'Client';
        const roleCls = isPartnerAdmin ? 'admin' : '';
        const isActive = convo.partnerId === activePartnerId;
        const avatarHtml = renderAvatarMarkup(partner.avatarUrl, name);
        const unreadHtml = convo.unreadCount > 0
            ? `<span class="convo-unread-dot">${convo.unreadCount}</span>`
            : '';

        return `
            <button type="button" class="convo-row ${isActive ? 'active' : ''}" data-partner-id="${escapeHtml(convo.partnerId)}">
                <div class="convo-avatar">${avatarHtml}</div>
                <div class="convo-meta">
                    <div class="convo-top">
                        <span class="convo-name">${escapeHtml(name)}</span>
                        <span class="convo-role-tag ${roleCls}">${escapeHtml(role)}</span>
                    </div>
                    <div class="convo-preview">${escapeHtml(convo.lastMessage || 'Start chatting')}</div>
                </div>
                ${unreadHtml}
            </button>
        `;
    }).join('');

    listEl.querySelectorAll('.convo-row').forEach(btn => {
        btn.addEventListener('click', () => {
            const partnerId = btn.getAttribute('data-partner-id');
            if (partnerId) openThread(partnerId, { focusComposer: true });
        });
    });
}

function renderContactsPicker(filterQuery) {
    const listEl = document.getElementById('contact-picker-list');
    if (!listEl) return;

    const q = (filterQuery || '').trim().toLowerCase();
    const filtered = contacts.filter(c => {
        const name = (c.fullName || '').toLowerCase();
        const specs = Array.isArray(c.specialties) ? c.specialties.join(' ').toLowerCase() : '';
        const role = (c.role || '').toLowerCase();
        return !q || name.includes(q) || specs.includes(q) || role.includes(q);
    });

    if (filtered.length === 0) {
        listEl.innerHTML = `<p style="color: var(--text-gray); text-align: center; padding: 1.25rem;">No matching contacts found.</p>`;
        return;
    }

    listEl.innerHTML = filtered.map(c => {
        const roleLabel = c.role === 'admin' || c.isAdmin ? 'Admin' : c.role === 'artist' ? 'Verified Artist' : 'Client';
        const specs = Array.isArray(c.specialties) && c.specialties.length > 0 ? ` · ${c.specialties.join(', ')}` : '';
        return `
            <button type="button" class="contact-picker-item" data-user-id="${escapeHtml(c.id)}">
                <div style="display:flex; align-items:center; gap:0.75rem; min-width:0;">
                    <div class="convo-avatar">${renderAvatarMarkup(c.avatarUrl, c.fullName)}</div>
                    <div style="min-width:0;">
                        <div style="font-weight:600; color:var(--navy);">${escapeHtml(c.fullName)}</div>
                        <div style="font-size:0.82rem; color:var(--text-gray);">${escapeHtml(roleLabel + specs)}</div>
                    </div>
                </div>
                <span class="btn-card-primary" style="font-size:0.8rem; padding:0.4rem 0.75rem;">Message</span>
            </button>
        `;
    }).join('');

    listEl.querySelectorAll('.contact-picker-item').forEach(btn => {
        btn.addEventListener('click', async () => {
            const uid = btn.getAttribute('data-user-id');
            const modal = document.getElementById('newMessageModal');
            if (modal) modal.style.display = 'none';
            if (uid) await openThread(uid, { focusComposer: true });
        });
    });
}

async function openThread(partnerUserId, options = {}) {
    if (activePartnerId !== partnerUserId) {
        clearPendingChatImage();
        lastRenderedThreadSig = '';
    }
    activePartnerId = partnerUserId;
    const loaded = await refreshActiveThread(true);
    renderConversationsList();
    if (loaded && options.focusComposer) {
        const input = document.getElementById('chat-message-input');
        if (input) {
            input.focus();
            if (window.innerWidth <= 780) {
                input.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    }
}

async function refreshActiveThread(scrollToBottom) {
    if (!activePartnerId) return false;
    const token = getCleanToken();
    if (!token) {
        redirectToSignin();
        return false;
    }

    try {
        const res = await fetch(`${API_URL}/messages/thread/${encodeURIComponent(activePartnerId)}?_t=${Date.now()}`, {
            headers: { 'Authorization': `Bearer ${token}` },
            cache: 'no-store'
        });
        if (res.status === 401) {
            redirectToSignin();
            return false;
        }
        const data = await safeParseJson(res);

        if (!res.ok || !data.success) {
            showBanner(data.message || 'Unable to load conversation.', true);
            return false;
        }

        activePartnerInfo = data.partner || {};
        if (activePartnerInfo.id) {
            activePartnerId = activePartnerInfo.id;
        }
        renderChatHeader(activePartnerInfo);
        renderMessages(data.messages || [], scrollToBottom);

        const composer = document.getElementById('chat-composer');
        if (composer) composer.style.display = 'flex';
        return true;
    } catch (err) {
        console.error('Error loading thread:', err);
        return false;
    }
}

function renderChatHeader(partner) {
    const header = document.getElementById('chat-pane-header');
    const avatarEl = document.getElementById('chat-partner-avatar');
    const nameEl = document.getElementById('chat-partner-name');
    const subEl = document.getElementById('chat-partner-sub');
    const profileLink = document.getElementById('chat-partner-profile-link');

    if (header) header.style.display = 'flex';
    if (avatarEl) avatarEl.innerHTML = renderAvatarMarkup(partner.avatarUrl, partner.fullName);
    if (nameEl) nameEl.textContent = partner.fullName || 'Artreva User';
    if (subEl) {
        const roleTxt = (partner.role === 'admin' || partner.isAdmin)
            ? 'Artreva Admin'
            : partner.role === 'artist'
                ? 'Artist'
                : 'Client';
        const loc = partner.state ? ` · ${partner.state}` : '';
        subEl.textContent = `${roleTxt}${loc}`;
    }

    if (profileLink) {
        if (partner.artistId && partner.isApprovedArtist) {
            profileLink.href = `artist-profile.html?id=${encodeURIComponent(partner.artistId)}`;
            profileLink.style.display = 'inline-flex';
        } else {
            profileLink.style.display = 'none';
        }
    }
}

function renderMessages(messages, scrollToBottom) {
    const container = document.getElementById('chat-thread-messages');
    if (!container) return;

    if (!Array.isArray(messages) || messages.length === 0) {
        const name = activePartnerInfo?.fullName || 'this user';
        lastRenderedThreadSig = `empty:${activePartnerId || ''}`;
        container.innerHTML = `
            <div class="empty-state" style="min-height: 240px;">
                <p style="margin-bottom: 0;">No messages with ${escapeHtml(name)} yet. Say hello or share a confirmation image below!</p>
            </div>
        `;
        return;
    }

    const nextSig = `${activePartnerId || ''}:${messages.length}:${messages[messages.length - 1]?.id || ''}`;
    if (!scrollToBottom && nextSig === lastRenderedThreadSig) {
        return;
    }
    lastRenderedThreadSig = nextSig;

    container.innerHTML = messages.map(msg => {
        const isMine = msg.senderId === currentUser.id;
        const timeStr = msg.createdAt
            ? new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : '';
        const meta = msg.meta || null;
        const attachedImgUrl = sanitizeSafeUrl(meta?.imageUrl, true);
        const deliveryProofUrl = sanitizeSafeUrl(meta?.proofUrl, true);
        const refPhotoUrl = sanitizeSafeUrl(meta?.referencePhotoUrl, true);

        let imageAttachmentHtml = '';
        if (attachedImgUrl) {
            const imgLabel = meta?.imageName ? `Confirmation image: ${meta.imageName}` : 'Confirmation image';
            imageAttachmentHtml = `
                <button type="button" class="chat-msg-image-btn" data-img-url="${escapeHtml(attachedImgUrl)}" data-img-title="${escapeHtml(imgLabel)}">
                    <img src="${escapeHtml(attachedImgUrl)}" alt="${escapeHtml(imgLabel)}" class="chat-msg-image">
                </button>
            `;
        }

        let extraHtml = '';
        if (meta?.type === 'commission_request' && refPhotoUrl) {
            extraHtml = `
                <div class="chat-comm-card">
                    <button type="button" class="chat-msg-image-btn" data-img-url="${escapeHtml(refPhotoUrl)}" data-img-title="Commission reference photo">
                        <img src="${escapeHtml(refPhotoUrl)}" alt="Commission reference photo" class="chat-comm-ref-img">
                    </button>
                    <div style="font-size:0.8rem;opacity:0.9;">Size: ${escapeHtml(meta.size || '')} · Budget: ${escapeHtml(meta.budget || '')}</div>
                </div>
            `;
        } else if (meta?.type === 'commission_quote' || meta?.type === 'commission_approved') {
            const totalAmt = Number(meta.amountNgn || meta.totalAmount || 0);
            const payCta = (!isMine && meta.commissionId)
                ? `<div style="margin-top:0.55rem;"><a href="orders.html?order=${encodeURIComponent(meta.commissionId)}" class="btn-card-primary" style="display:inline-flex;text-decoration:none;font-size:0.82rem;padding:0.4rem 0.85rem;">Accept &amp; Pay Full Price (₦${totalAmt.toLocaleString()})</a></div>`
                : '';
            extraHtml = `
                <div class="chat-comm-card approved">
                    <div style="font-weight:700;margin-bottom:0.2rem;">Official Artreva Quotation</div>
                    <div style="font-size:0.86rem;">Full agreed price: <strong>₦${totalAmt.toLocaleString()}</strong> (paid via Paystack Checkout; partial payments not allowed).</div>
                    ${payCta}
                </div>
            `;
        } else if (meta?.type === 'commission_delivery') {
            const confirmCta = (!isMine && meta.commissionId)
                ? `<div style="margin-top:0.55rem;"><a href="orders.html?order=${encodeURIComponent(meta.commissionId)}" class="btn-card-primary" style="display:inline-flex;text-decoration:none;font-size:0.82rem;padding:0.4rem 0.85rem;">Confirm Receipt &amp; Satisfaction</a></div>`
                : '';
            const proofImgMarkup = deliveryProofUrl
                ? `<button type="button" class="chat-msg-image-btn" style="margin:0.45rem 0;" data-img-url="${escapeHtml(deliveryProofUrl)}" data-img-title="Delivered item confirmation image">
                        <img src="${escapeHtml(deliveryProofUrl)}" alt="Delivered item image" class="chat-comm-ref-img">
                   </button>`
                : '';
            extraHtml = `
                <div class="chat-comm-card approved">
                    <div style="font-weight:700;margin-bottom:0.2rem;">Artwork Completed &amp; Delivered</div>
                    ${proofImgMarkup}
                    <div style="font-size:0.86rem;">Confirm receipt and satisfaction on your Orders page to complete the order and credit artist earnings.</div>
                    ${confirmCta}
                </div>
            `;
        }

        const textHtml = String(msg.content || '').trim()
            ? `<div style="white-space:pre-wrap;">${escapeHtml(msg.content)}</div>`
            : '';

        return `
            <div class="msg-bubble ${isMine ? 'mine' : 'theirs'}">
                ${textHtml}
                ${imageAttachmentHtml}
                ${extraHtml}
                <span class="msg-time">${escapeHtml(timeStr)}</span>
            </div>
        `;
    }).join('');

    container.querySelectorAll('.chat-msg-image-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            openChatImageLightbox(
                btn.getAttribute('data-img-url'),
                btn.getAttribute('data-img-title') || 'Image Confirmation'
            );
        });
    });

    if (scrollToBottom) {
        container.scrollTop = container.scrollHeight;
    }
}

function openChatImageLightbox(url, title = 'Image Confirmation') {
    const safeUrl = sanitizeSafeUrl(url, true);
    const modal = document.getElementById('chatImageLightboxModal');
    const imgEl = document.getElementById('chat-lightbox-img');
    const titleEl = document.getElementById('chat-lightbox-title');
    if (!safeUrl || !modal || !imgEl) return;
    imgEl.src = safeUrl;
    if (titleEl) titleEl.textContent = title || 'Image Confirmation';
    modal.style.display = 'flex';
}

function renderAvatarMarkup(url, name) {
    const safeAvatar = sanitizeSafeUrl(url, true);
    if (safeAvatar) {
        return `<img src="${escapeHtml(safeAvatar)}" alt="${escapeHtml(name || 'User')}">`;
    }
    const initial = String(name || 'A').charAt(0).toUpperCase();
    return `<span>${escapeHtml(initial)}</span>`;
}

function sanitizeSafeUrl(raw, allowDataImage = false) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (allowDataImage && /^data:image\/(jpeg|jpg|png|gif|webp);base64,[a-z0-9+/=]+$/i.test(val)) {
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

function showBanner(msg, isError) {
    const banner = document.getElementById('messages-banner');
    if (!banner) return;
    banner.textContent = msg;
    banner.className = `inline-banner ${isError ? 'error' : 'success'}`;
    banner.style.display = 'block';
    setTimeout(() => {
        banner.style.display = 'none';
    }, 4500);
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
