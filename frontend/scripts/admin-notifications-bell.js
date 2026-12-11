// Shared Admin Top-Bar Notification Bell Dropdown & Live Unread Counter
(() => {
    const API_URL = '/api';
    const READ_IDS_KEY = 'adminReadNotificationIds';
    const ARCHIVED_IDS_KEY = 'adminArchivedNotificationIds';

    function getStoredSet(key) {
        try {
            const raw = JSON.parse(localStorage.getItem(key) || '[]');
            return new Set(Array.isArray(raw) ? raw : []);
        } catch (_e) {
            return new Set();
        }
    }

    function saveStoredSet(key, set) {
        localStorage.setItem(key, JSON.stringify(Array.from(set)));
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function formatRelativeTime(iso) {
        if (!iso) return 'Recently';
        const diffMs = Date.now() - new Date(iso).getTime();
        const mins = Math.floor(diffMs / 60000);
        if (mins < 1) return 'Just now';
        if (mins < 60) return `${mins}m ago`;
        const hrs = Math.floor(mins / 60);
        if (hrs < 24) return `${hrs}h ago`;
        const days = Math.floor(hrs / 24);
        return `${days}d ago`;
    }

    const CACHE_TTL_MS = 15000;
    let cachedItemsSnapshot = null;
    let lastFetchedAt = 0;
    let inflightFetch = null;

    async function fetchAdminNotifications(options = {}) {
        const force = Boolean(options && options.force);
        const token = localStorage.getItem('adminToken');
        if (!token) return [];

        const readIds = getStoredSet(READ_IDS_KEY);
        const archivedIds = getStoredSet(ARCHIVED_IDS_KEY);

        if (!force && cachedItemsSnapshot && (Date.now() - lastFetchedAt) < CACHE_TTL_MS) {
            return cachedItemsSnapshot.map(item => ({
                ...item,
                unread: !readIds.has(item.id) && !archivedIds.has(item.id),
                archived: archivedIds.has(item.id)
            }));
        }

        if (inflightFetch) {
            const baseItems = await inflightFetch;
            return baseItems.map(item => ({
                ...item,
                unread: !readIds.has(item.id) && !archivedIds.has(item.id),
                archived: archivedIds.has(item.id)
            }));
        }

        inflightFetch = (async () => {
            try {
                const [appsRes, usersRes] = await Promise.all([
                    fetch(`${API_URL}/admin/artists/applications?status=all&limit=20`, {
                        headers: { 'Authorization': `Bearer ${token}` }
                    }).then(r => (r.ok ? r.json() : { applications: [] })).catch(() => ({ applications: [] })),
                    fetch(`${API_URL}/admin/users?limit=20`, {
                        headers: { 'Authorization': `Bearer ${token}` }
                    }).then(r => (r.ok ? r.json() : { users: [] })).catch(() => ({ users: [] }))
                ]);

                const items = [];

                (appsRes.applications || []).forEach(app => {
                    const id = `artist-app-${app.id}`;
                    const name = app.user_profiles?.full_name || app.account_name || 'An artist';
                    const status = (app.application_status || 'pending').toLowerCase();
                    items.push({
                        id,
                        type: 'artist',
                        title: status === 'pending'
                            ? `New artist application from ${name}`
                            : `Artist application (${status}): ${name}`,
                        subtitle: `${app.state || 'Nigeria'} · ${app.years_of_experience ?? 0} yrs exp`,
                        createdAt: app.created_at,
                        href: 'admin-artists.html'
                    });
                });

                (usersRes.users || []).forEach(user => {
                    const id = `user-signup-${user.id}`;
                    const name = user.full_name || user.email || 'New user';
                    items.push({
                        id,
                        type: 'user',
                        title: `New user account: ${name}`,
                        subtitle: `${user.email || ''} · ${user.role || 'client'}`,
                        createdAt: user.created_at,
                        href: 'admin-users.html'
                    });
                });

                items.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
                cachedItemsSnapshot = items;
                lastFetchedAt = Date.now();
                return items;
            } catch (err) {
                console.error('Notification fetch error:', err);
                return [];
            } finally {
                inflightFetch = null;
            }
        })();

        const resolved = await inflightFetch;
        return resolved.map(item => ({
            ...item,
            unread: !readIds.has(item.id) && !archivedIds.has(item.id),
            archived: archivedIds.has(item.id)
        }));
    }

    function updateBadgeCounts(items) {
        const unreadCount = items.filter(i => i.unread && !i.archived).length;
        document.querySelectorAll('.notification-badge').forEach(badge => {
            badge.textContent = String(unreadCount);
            badge.style.display = unreadCount > 0 ? 'inline-block' : 'none';
        });
    }

    function buildDropdownElement() {
        const el = document.createElement('div');
        el.id = 'admin-notification-dropdown';
        el.style.cssText = [
            'display:none',
            'position:absolute',
            'top:calc(100% + 10px)',
            'right:0',
            'width:360px',
            'max-width:calc(100vw - 24px)',
            'background:#FFFFFF',
            'border:1px solid #E5E7EB',
            'border-radius:14px',
            'box-shadow:0 16px 40px rgba(43,45,66,0.16)',
            'z-index:500',
            'overflow:hidden'
        ].join(';');
        return el;
    }

    function renderDropdown(dropdown, items) {
        const activeItems = items.filter(i => !i.archived).slice(0, 6);
        const unreadCount = items.filter(i => i.unread && !i.archived).length;

        const listHtml = activeItems.length === 0
            ? '<div style="padding:1.5rem;text-align:center;color:#6B6B7B;font-size:0.9rem;">No notifications yet</div>'
            : activeItems.map(item => {
                const safeHref = /^[a-z0-9-]+\.html$/i.test(item.href || '') ? item.href : 'admin-notifications.html';
                return `
                <a href="${escapeHtml(safeHref)}" data-notif-id="${escapeHtml(item.id)}" style="display:flex;gap:0.75rem;align-items:flex-start;padding:0.85rem 1rem;text-decoration:none;color:#2B2D42;border-bottom:1px solid #F3F4F6;background:${item.unread ? '#FFF7ED' : '#FFFFFF'};">
                    <span style="width:9px;height:9px;margin-top:6px;border-radius:50%;flex-shrink:0;background:${item.unread ? '#D94F30' : '#D1D5DB'};"></span>
                    <div style="flex:1;min-width:0;">
                        <div style="font-size:0.88rem;font-weight:${item.unread ? '600' : '500'};line-height:1.35;">${escapeHtml(item.title)}</div>
                        <div style="font-size:0.78rem;color:#6B6B7B;margin-top:0.2rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(item.subtitle)} · ${formatRelativeTime(item.createdAt)}</div>
                    </div>
                </a>
            `;
            }).join('');

        dropdown.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:0.9rem 1rem;border-bottom:1px solid #E5E7EB;background:#FAFAF9;">
                <strong style="font-size:0.95rem;color:#2B2D42;">Notifications${unreadCount > 0 ? ` (${unreadCount})` : ''}</strong>
                <button type="button" id="bell-mark-all-read" style="background:none;border:none;color:#D94F30;font-size:0.82rem;font-weight:600;cursor:pointer;">Mark all read</button>
            </div>
            <div style="max-height:320px;overflow-y:auto;">${listHtml}</div>
            <div style="padding:0.75rem 1rem;text-align:center;background:#FAFAF9;border-top:1px solid #E5E7EB;">
                <a href="admin-notifications.html" style="color:#D94F30;font-size:0.86rem;font-weight:600;text-decoration:none;">View all notifications →</a>
            </div>
        `;

        const markBtn = dropdown.querySelector('#bell-mark-all-read');
        if (markBtn) {
            markBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const readIds = getStoredSet(READ_IDS_KEY);
                items.forEach(i => readIds.add(i.id));
                saveStoredSet(READ_IDS_KEY, readIds);
                items.forEach(i => { i.unread = false; });
                updateBadgeCounts(items);
                renderDropdown(dropdown, items);
                window.dispatchEvent(new CustomEvent('adminNotificationsUpdated'));
            });
        }

        dropdown.querySelectorAll('a[data-notif-id]').forEach(link => {
            link.addEventListener('click', () => {
                const nid = link.getAttribute('data-notif-id');
                if (nid) {
                    const readIds = getStoredSet(READ_IDS_KEY);
                    readIds.add(nid);
                    saveStoredSet(READ_IDS_KEY, readIds);
                }
            });
        });
    }

    window.AdminNotificationsHelper = {
        fetchAdminNotifications,
        updateBadgeCounts,
        markRead(id) {
            const set = getStoredSet(READ_IDS_KEY);
            set.add(id);
            saveStoredSet(READ_IDS_KEY, set);
        },
        markAllRead(items) {
            const set = getStoredSet(READ_IDS_KEY);
            items.forEach(i => set.add(i.id));
            saveStoredSet(READ_IDS_KEY, set);
        },
        archiveItem(id) {
            const set = getStoredSet(ARCHIVED_IDS_KEY);
            set.add(id);
            saveStoredSet(ARCHIVED_IDS_KEY, set);
        }
    };

    document.addEventListener('DOMContentLoaded', async () => {
        const bellBtn = document.querySelector('.notification-btn');
        if (!bellBtn) return;

        // Wrap bell button in relative container so dropdown anchors cleanly
        let wrapper = bellBtn.parentElement;
        if (wrapper && !wrapper.classList.contains('notification-wrapper')) {
            const newWrapper = document.createElement('div');
            newWrapper.className = 'notification-wrapper';
            newWrapper.style.position = 'relative';
            wrapper.insertBefore(newWrapper, bellBtn);
            newWrapper.appendChild(bellBtn);
            wrapper = newWrapper;
        }

        const dropdown = buildDropdownElement();
        wrapper.appendChild(dropdown);

        let cachedItems = await fetchAdminNotifications();
        updateBadgeCounts(cachedItems);

        bellBtn.setAttribute('type', 'button');
        bellBtn.setAttribute('aria-label', 'Notifications');
        bellBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const isOpen = dropdown.style.display === 'block';
            if (isOpen) {
                dropdown.style.display = 'none';
                return;
            }
            cachedItems = await fetchAdminNotifications();
            updateBadgeCounts(cachedItems);
            renderDropdown(dropdown, cachedItems);
            dropdown.style.display = 'block';
        });

        document.addEventListener('click', (e) => {
            if (!wrapper.contains(e.target)) {
                dropdown.style.display = 'none';
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && dropdown.style.display === 'block') {
                dropdown.style.display = 'none';
            }
        });

        window.addEventListener('adminNotificationsUpdated', async () => {
            cachedItems = await fetchAdminNotifications({ force: false });
            updateBadgeCounts(cachedItems);
        });
    });
})();
