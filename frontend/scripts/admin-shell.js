// Unified Admin Portal Shell: Deduplicated Grouped Navigation, Breadcrumbs, Quick Nav Search & Mobile Drawer
(function initAdminPortalShell() {
    const NAV_GROUPS = [
        {
            id: 'overview',
            label: 'Overview',
            icon: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>',
            items: [
                { label: 'Admin Dashboard', href: 'admin-dashboard.html', match: { page: 'admin-dashboard.html' } }
            ]
        },
        {
            id: 'users',
            label: 'User Management',
            icon: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path>',
            items: [
                { label: 'All User Accounts', href: 'admin-users.html', match: { page: 'admin-users.html', noFilter: true } },
                { label: 'Customers', href: 'admin-users.html?role=client', match: { page: 'admin-users.html', param: ['role', 'client'] } },
                { label: 'Approved Artists', href: 'admin-artists.html?status=active', match: { page: 'admin-artists.html', param: ['status', 'active'] } },
                { label: 'Pending Artist Applications', href: 'admin-artists.html?status=pending', match: { page: 'admin-artists.html', param: ['status', 'pending'] } },
                { label: 'All Artists Directory', href: 'admin-artists.html', match: { page: 'admin-artists.html', noFilter: true } }
            ]
        },
        {
            id: 'content',
            label: 'Content & Gallery',
            icon: '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline>',
            items: [
                { label: 'Landing Page Image Management', href: 'admin-landing-images.html', match: { page: 'admin-landing-images.html' } },
                { label: 'User Gallery Management', href: 'admin-user-gallery.html', match: { page: 'admin-user-gallery.html' } }
            ]
        },
        {
            id: 'finance',
            label: 'Finance & Settlements',
            icon: '<rect x="2" y="5" width="20" height="14" rx="2"></rect><line x1="2" y1="10" x2="22" y2="10"></line>',
            items: [
                { label: 'Revenue & Finance Overview', href: 'admin-finances.html', match: { page: 'admin-finances.html', noFilter: true } },
                { label: 'Order Settlements', href: 'admin-finances.html?tab=escrows', match: { page: 'admin-finances.html', param: ['tab', 'escrows'] } },
                { label: 'Commission Transactions', href: 'admin-finances.html?tab=commission-tx', match: { page: 'admin-finances.html', param: ['tab', 'commission-tx'] } },
                { label: 'Subscription Revenue', href: 'admin-finances.html?tab=subscription-tx', match: { page: 'admin-finances.html', param: ['tab', 'subscription-tx'] } },
                { label: 'Customer Payments', href: 'admin-finances.html?tab=payments', match: { page: 'admin-finances.html', param: ['tab', 'payments'] } },
                { label: 'Artist Wallets & Banks', href: 'admin-finances.html?tab=wallets', match: { page: 'admin-finances.html', param: ['tab', 'wallets'] } },
                { label: 'Artist Payouts & Withdrawals', href: 'admin-finances.html?tab=withdrawals', match: { page: 'admin-finances.html', param: ['tab', 'withdrawals'] } },
                { label: 'Refunds & Reversals', href: 'admin-finances.html?tab=refunds', match: { page: 'admin-finances.html', param: ['tab', 'refunds'] } }
            ]
        },
        {
            id: 'plans',
            label: 'Plans & Subscriptions',
            icon: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>',
            items: [
                { label: 'Plan Configuration', href: 'admin-subscriptions.html?tab=plans', match: { page: 'admin-subscriptions.html', defaultOrTab: 'plans' } },
                { label: 'Subscribed Artists & Trials', href: 'admin-subscriptions.html?tab=artists', match: { page: 'admin-subscriptions.html', param: ['tab', 'artists'] } },
                { label: 'Subscription Payments', href: 'admin-subscriptions.html?tab=payments', match: { page: 'admin-subscriptions.html', param: ['tab', 'payments'] } },
                { label: 'Trial & Plan Settings', href: 'admin-subscriptions.html?tab=settings', match: { page: 'admin-subscriptions.html', param: ['tab', 'settings'] } }
            ]
        },
        {
            id: 'communication',
            label: 'Communication',
            icon: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>',
            items: [
                { label: 'Announcements', href: 'admin-announcements.html', match: { page: 'admin-announcements.html' } },
                { label: 'Direct Artist Messages', href: 'admin-messages.html', match: { page: 'admin-messages.html' } },
                { label: 'Notifications', href: 'admin-notifications.html', match: { page: 'admin-notifications.html' } }
            ]
        },
        {
            id: 'safety',
            label: 'Safety & Compliance',
            icon: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>',
            items: [
                { label: 'Safety Reports & Policy', href: 'admin-finances.html?tab=safety', match: { page: 'admin-finances.html', param: ['tab', 'safety'] } },
                { label: 'Disputes', href: 'admin-finances.html?tab=disputes', match: { page: 'admin-finances.html', param: ['tab', 'disputes'] } },
                { label: 'Suspended Accounts', href: 'admin-users.html?status=suspended', match: { page: 'admin-users.html', param: ['status', 'suspended'] } },
                { label: 'Audit Log', href: 'admin-finances.html?tab=audit', match: { page: 'admin-finances.html', param: ['tab', 'audit'] } }
            ]
        },
        {
            id: 'settings',
            label: 'System Settings',
            icon: '<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>',
            items: [
                { label: 'Admin Profile & Security', href: 'admin-settings.html', match: { page: 'admin-settings.html' } }
            ]
        }
    ];

    function currentPageFile() {
        const parts = window.location.pathname.split('/');
        return (parts[parts.length - 1] || 'admin-dashboard.html').toLowerCase();
    }

    function matchesRoute(rule, pageFile, params) {
        if (!rule) return false;
        if (rule.page !== pageFile) return false;
        if (rule.param) {
            return params.get(rule.param[0]) === rule.param[1];
        }
        if (rule.defaultOrTab) {
            const t = params.get('tab');
            return !t || t === rule.defaultOrTab;
        }
        if (rule.noFilter) {
            return !params.get('tab') && !params.get('status') && !params.get('role');
        }
        return true;
    }

    function resolveFallbackGroupId(pageFile) {
        if (pageFile === 'admin-finances.html') return 'finance';
        if (pageFile === 'admin-artists.html' || pageFile === 'admin-users.html') return 'users';
        if (pageFile === 'admin-subscriptions.html') return 'plans';
        if (pageFile === 'admin-gallery.html') return 'content';
        return null;
    }

    function renderGroupedSidebar() {
        const sidebar = document.querySelector('.sidebar');
        if (!sidebar || sidebar.dataset.shellMounted === '1') return;

        const navEl = sidebar.querySelector('.sidebar-nav');
        if (!navEl) return;

        sidebar.dataset.shellMounted = '1';
        const pageFile = currentPageFile();
        const params = new URLSearchParams(window.location.search);

        // Update header pill if absent
        const header = sidebar.querySelector('.sidebar-header');
        if (header && !header.querySelector('.sidebar-role-tag')) {
            const tag = document.createElement('span');
            tag.className = 'sidebar-role-tag';
            tag.textContent = 'Admin';
            header.appendChild(tag);
        }

        // Add Quick Nav Search box above nav
        let searchWrap = sidebar.querySelector('.admin-nav-search');
        if (!searchWrap) {
            searchWrap = document.createElement('div');
            searchWrap.className = 'admin-nav-search';
            searchWrap.innerHTML = `
                <div class="admin-nav-search-box">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                        <circle cx="11" cy="11" r="8"></circle>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                    <input type="search" id="admin-sidebar-quick-search" placeholder="Filter admin sections..." aria-label="Filter admin navigation sections">
                </div>
            `;
            sidebar.insertBefore(searchWrap, navEl);
        }

        // Two-pass route resolution so exact query matches in Safety/Finance/Users take precedence over page-level fallbacks
        const evaluations = NAV_GROUPS.map(group => {
            const itemHits = group.items.map(item => ({
                item,
                active: matchesRoute(item.match, pageFile, params)
            }));
            return {
                group,
                itemHits,
                exactMatch: itemHits.some(x => x.active)
            };
        });

        const hasExactGroup = evaluations.some(entry => entry.exactMatch);
        const fallbackGroupId = hasExactGroup ? null : resolveFallbackGroupId(pageFile);

        let activeGroup = null;
        let activeItem = null;

        navEl.innerHTML = evaluations.map(({ group, itemHits, exactMatch }) => {
            const groupHasActive = exactMatch || (fallbackGroupId === group.id);
            if (groupHasActive && !activeGroup) {
                activeGroup = group;
                const matched = itemHits.find(x => x.active);
                if (matched) activeItem = matched.item;
            }

            return `
                <div class="admin-nav-group ${groupHasActive ? 'open has-active' : ''}" data-group-id="${group.id}">
                    <button type="button" class="admin-nav-group-btn" aria-expanded="${groupHasActive ? 'true' : 'false'}">
                        <span class="admin-nav-group-label">
                            <svg class="nav-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${group.icon}</svg>
                            <span>${group.label}</span>
                        </span>
                        <svg class="admin-nav-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                            <polyline points="9 18 15 12 9 6"></polyline>
                        </svg>
                    </button>
                    <div class="admin-nav-sublist">
                        ${itemHits.map(({ item, active }) => `
                            <a href="${item.href}" class="admin-nav-subitem ${active ? 'active' : ''}" data-nav-label="${item.label.toLowerCase()}">${item.label}</a>
                        `).join('')}
                    </div>
                </div>
            `;
        }).join('');

        // Expand/collapse handlers
        navEl.querySelectorAll('.admin-nav-group-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const groupEl = btn.closest('.admin-nav-group');
                if (!groupEl) return;
                const willOpen = !groupEl.classList.contains('open');
                groupEl.classList.toggle('open', willOpen);
                btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
            });
        });

        // Quick nav filter
        const quickInput = document.getElementById('admin-sidebar-quick-search');
        if (quickInput) {
            quickInput.addEventListener('input', () => {
                const q = quickInput.value.trim().toLowerCase();
                navEl.querySelectorAll('.admin-nav-group').forEach(groupEl => {
                    const groupTitle = (groupEl.querySelector('.admin-nav-group-label')?.textContent || '').toLowerCase();
                    const subItems = Array.from(groupEl.querySelectorAll('.admin-nav-subitem'));
                    let anyVisible = false;
                    subItems.forEach(a => {
                        const match = !q || groupTitle.includes(q) || a.textContent.toLowerCase().includes(q);
                        a.style.display = match ? 'block' : 'none';
                        if (match) anyVisible = true;
                    });
                    groupEl.style.display = anyVisible ? 'block' : 'none';
                    if (q && anyVisible) {
                        groupEl.classList.add('open');
                    }
                });
            });
        }

        // Top Bar Breadcrumbs & Mobile Drawer Trigger
        enhanceTopBarAndDrawer(sidebar, activeGroup, activeItem);
    }

    function enhanceTopBarAndDrawer(sidebar, activeGroup, activeItem) {
        const topBar = document.querySelector('.top-bar');
        if (!topBar) return;

        let backdrop = document.querySelector('.admin-sidebar-backdrop');
        if (!backdrop) {
            backdrop = document.createElement('div');
            backdrop.className = 'admin-sidebar-backdrop';
            document.body.appendChild(backdrop);
        }

        const closeDrawer = () => {
            sidebar.classList.remove('mobile-open');
            backdrop.classList.remove('open');
        };
        backdrop.addEventListener('click', closeDrawer);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sidebar.classList.contains('mobile-open')) {
                closeDrawer();
            }
        });

        // Wrap existing page title + breadcrumbs + mobile menu toggle inside .top-bar-left
        if (!topBar.querySelector('.top-bar-left')) {
            const left = document.createElement('div');
            left.className = 'top-bar-left';

            const menuBtn = document.createElement('button');
            menuBtn.type = 'button';
            menuBtn.className = 'mobile-menu-toggle';
            menuBtn.setAttribute('aria-label', 'Toggle admin navigation');
            menuBtn.innerHTML = `
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="3" y1="6" x2="21" y2="6"></line>
                    <line x1="3" y1="12" x2="21" y2="12"></line>
                    <line x1="3" y1="18" x2="21" y2="18"></line>
                </svg>
            `;
            menuBtn.addEventListener('click', () => {
                const open = !sidebar.classList.contains('mobile-open');
                sidebar.classList.toggle('mobile-open', open);
                backdrop.classList.toggle('open', open);
            });
            left.appendChild(menuBtn);

            const titleGroup = document.createElement('div');
            titleGroup.className = 'top-bar-title-group';

            const groupLabel = activeGroup ? activeGroup.label : 'Overview';
            const existingTitle = topBar.querySelector('.page-title');
            const currentLabel = activeItem ? activeItem.label : (existingTitle ? existingTitle.textContent.trim() : 'Workspace');

            const bc = document.createElement('nav');
            bc.className = 'admin-breadcrumbs';
            bc.setAttribute('aria-label', 'Breadcrumb');
            bc.innerHTML = `
                <a href="admin-dashboard.html">Admin</a>
                <span aria-hidden="true">/</span>
                <span>${groupLabel}</span>
                <span aria-hidden="true">/</span>
                <span class="bc-current">${currentLabel}</span>
            `;
            titleGroup.appendChild(bc);

            if (existingTitle) {
                titleGroup.appendChild(existingTitle);
            } else {
                const h2 = document.createElement('h2');
                h2.className = 'page-title';
                h2.textContent = currentLabel;
                titleGroup.appendChild(h2);
            }

            left.appendChild(titleGroup);
            topBar.insertBefore(left, topBar.firstChild);
        }
    }

    function mountShellIfReady() {
        const sidebar = document.querySelector('.sidebar');
        const topBar = document.querySelector('.top-bar');
        if (sidebar && topBar && sidebar.dataset.shellMounted !== '1') {
            renderGroupedSidebar();
            return true;
        }
        return false;
    }

    // Mount immediately if DOM nodes are already parsed (script sits after sidebar + top-bar) to eliminate nav flash
    if (!mountShellIfReady()) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', renderGroupedSidebar);
        } else {
            renderGroupedSidebar();
        }
    }
})();
