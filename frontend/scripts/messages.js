// Messages Page JavaScript
document.addEventListener('DOMContentLoaded', () => {
    const token = localStorage.getItem('token');
    if (!token) {
        window.location.href = 'signin.html';
        return;
    }

    loadMessages();
});

async function loadMessages() {
    const token = localStorage.getItem('token');
    const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
    const messagesContainer = document.getElementById('messages-container');
    const emptyState = document.getElementById('empty-messages');

    try {
        const res = await fetch('/api/messages', {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await res.json();
        const messages = data.success && Array.isArray(data.messages) ? data.messages : [];

        if (messages.length === 0) {
            messagesContainer.innerHTML = '';
            emptyState.style.display = 'flex';
            return;
        }

        emptyState.style.display = 'none';
        messagesContainer.innerHTML = messages.map(m => {
            const isSentByMe = m.sender_id === currentUser.id;
            const isApproval = m.type === 'artist_approval';
            const isPendingApproval = isApproval && m.action_status === 'pending';
            const canReply = !isApproval && m.sender_id && !isSentByMe;
            const timeStr = m.created_at ? new Date(m.created_at).toLocaleString() : '';

            return `
                <div class="message-card ${isApproval ? 'approval-card' : ''}">
                    <div class="message-card-header">
                        <span class="message-sender">${isSentByMe ? `To: ${escapeHtml(m.recipient_name || 'Artist')}` : escapeHtml(m.sender_name || 'Artreva')}</span>
                        <span class="message-time">${escapeHtml(timeStr)}</span>
                    </div>
                    <div class="message-title">${escapeHtml(m.title || 'Message')}</div>
                    <p class="message-body">${escapeHtml(m.body || '')}</p>
                    ${isPendingApproval ? `
                        <div style="display: flex; gap: 0.6rem; flex-wrap: wrap;">
                            <button type="button" class="btn-sm btn-green" onclick="acceptArtistUpdate(this)">Accept Update & Switch to Artist Page</button>
                        </div>
                    ` : isApproval && m.action_status === 'accepted' ? `
                        <div style="display: flex; gap: 0.6rem; align-items: center;">
                            <span class="status-badge accepted">Accepted · Artist Page Active</span>
                            <a href="artist-studio.html" class="btn-sm btn-navy" style="text-decoration: none;">Open Artist Page</a>
                        </div>
                    ` : ''}
                    ${canReply ? `
                        <form class="inline-reply-form" onsubmit="sendInlineReply(event, '${escapeHtml(m.sender_id)}', '${escapeHtml(m.title || '')}')">
                            <input type="text" placeholder="Write a reply..." required>
                            <button type="submit" class="btn-sm">Reply</button>
                        </form>
                    ` : ''}
                </div>
            `;
        }).join('');
    } catch (error) {
        console.error('Load messages error:', error);
        messagesContainer.innerHTML = '';
        emptyState.style.display = 'flex';
    }
}

async function acceptArtistUpdate(btn) {
    const token = localStorage.getItem('token');
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Activating Artist Page...';
    }

    try {
        const res = await fetch('/api/artists/accept-update', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            alert(data.message || 'Unable to activate artist profile.');
            if (btn) {
                btn.disabled = false;
                btn.textContent = 'Accept Update & Switch to Artist Page';
            }
            return;
        }

        if (data.user) {
            localStorage.setItem('user', JSON.stringify(data.user));
        }
        window.location.href = 'artist-studio.html';
    } catch (error) {
        console.error('Accept update error:', error);
        alert('Unable to connect to server.');
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Accept Update & Switch to Artist Page';
        }
    }
}

async function sendInlineReply(e, recipientId, prevTitle) {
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
    const data = await res.json();
    if (res.ok && data.success) {
        input.value = '';
        await loadMessages();
    } else {
        alert(data.message || 'Unable to send reply.');
    }
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
