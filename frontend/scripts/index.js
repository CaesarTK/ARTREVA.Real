// Landing Page JavaScript (Consumes strictly /api/landing-images)
document.addEventListener('DOMContentLoaded', () => {
    // Smooth scrolling for anchor links
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function (e) {
            e.preventDefault();
            const href = this.getAttribute('href');
            if (!href || href.length <= 1) return;
            const target = document.querySelector(href);
            if (target) {
                target.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
        });
    });

    // Throttled active state to navigation on scroll
    const sections = Array.from(document.querySelectorAll('section[id]'));
    const navLinks = Array.from(document.querySelectorAll('.nav-links a[href^="#"]'));
    let scrollTicking = false;

    window.addEventListener('scroll', () => {
        if (scrollTicking || !sections.length) return;
        scrollTicking = true;
        window.requestAnimationFrame(() => {
            let current = '';
            const y = window.pageYOffset || window.scrollY || 0;
            sections.forEach(section => {
                if (y >= section.offsetTop - 200) {
                    current = section.getAttribute('id') || '';
                }
            });
            navLinks.forEach(link => {
                const targetId = (link.getAttribute('href') || '').slice(1);
                link.classList.toggle('active', Boolean(current && targetId === current));
            });
            scrollTicking = false;
        });
    }, { passive: true });

    // Lightbox functionality
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lightboxCaption = document.querySelector('.lightbox-caption');
    const closeBtn = document.querySelector('.lightbox-close');
    const prevBtn = document.getElementById('lightbox-prev');
    const nextBtn = document.getElementById('lightbox-next');

    let currentLightboxList = [];
    let currentLightboxIdx = 0;

    function openLightboxList(list, idx) {
        if (!Array.isArray(list) || list.length === 0 || !lightbox || !lightboxImg) return;
        currentLightboxList = list;
        currentLightboxIdx = (idx + list.length) % list.length;
        const item = currentLightboxList[currentLightboxIdx];

        lightboxImg.src = item.src;
        lightboxImg.alt = item.caption || 'Gallery artwork';
        if (lightboxCaption) {
            lightboxCaption.textContent = item.caption || '';
            lightboxCaption.style.display = item.caption ? 'block' : 'none';
        }
        if (prevBtn) prevBtn.style.display = list.length > 1 ? 'flex' : 'none';
        if (nextBtn) nextBtn.style.display = list.length > 1 ? 'flex' : 'none';
        lightbox.style.display = 'block';
        document.body.classList.add('lightbox-open');
    }

    function closeLightbox() {
        if (!lightbox) return;
        lightbox.style.display = 'none';
        document.body.classList.remove('lightbox-open');
    }

    if (prevBtn) {
        prevBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (currentLightboxList.length > 1) {
                openLightboxList(currentLightboxList, currentLightboxIdx - 1);
            }
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (currentLightboxList.length > 1) {
                openLightboxList(currentLightboxList, currentLightboxIdx + 1);
            }
        });
    }

    // Explore More Modal & Hero Portfolio Grid Delegation
    const exploreModal = document.getElementById('exploreModal');
    const signUpBtn = document.getElementById('signUpBtn');
    const cancelExploreBtn = document.getElementById('cancelExploreBtn');
    const modalCloseExplore = document.querySelector('.modal-close-explore');
    const portfolioGrid = document.querySelector('.portfolio-grid');

    function closeExploreModal() {
        if (exploreModal) exploreModal.style.display = 'none';
        document.body.style.overflow = 'auto';
    }

    if (portfolioGrid) {
        portfolioGrid.addEventListener('click', (e) => {
            const card = e.target.closest('.clickable-image');
            if (!card) return;

            const visibleCards = Array.from(portfolioGrid.querySelectorAll('.clickable-image'))
                .filter(c => c.style.display !== 'none');
            const visibleIndex = visibleCards.indexOf(card);

            if (visibleIndex === 0) {
                const heroOneItem = {
                    src: card.getAttribute('data-image') || card.querySelector('img')?.src || '',
                    caption: card.querySelector('img')?.alt || 'Portfolio artwork'
                };
                openLightboxList([heroOneItem], 0);
            } else if (exploreModal) {
                exploreModal.style.display = 'block';
                document.body.style.overflow = 'hidden';
            }
        });
    }

    // Load landing images strictly from /api/landing-images (completely separated from User Gallery)
    loadLandingImages();

    async function loadLandingImages() {
        try {
            const res = await fetch(`/api/landing-images?_t=${Date.now()}`, { cache: 'no-store' });
            const data = await res.json();
            if (!data.success || !Array.isArray(data.items)) return;

            const heroItems = [];
            const categoryItems = [];
            const showcaseItems = [];

            data.items.forEach(item => {
                if (item.enabled === false) return;
                const safeImgUrl = sanitizeSafeUrl(item.imageUrl, true);
                if (!safeImgUrl) return;
                const normalized = { ...item, imageUrl: safeImgUrl };

                if (item.section === 'hero' || (item.slot && item.slot.startsWith('hero-'))) {
                    heroItems.push(normalized);
                } else if (item.section === 'category' || (item.slot && item.slot.startsWith('cat-'))) {
                    categoryItems.push(normalized);
                } else {
                    showcaseItems.push(normalized);
                }
            });

            // 1. Update & reorder Hero Showcase Grid cleanly
            if (portfolioGrid) {
                const cardColorCycle = ['card-yellow-light', 'card-orange', 'card-gray-light', 'card-yellow'];
                const existingHeroMap = new Map();
                portfolioGrid.querySelectorAll('[data-slot^="hero-"]').forEach(el => {
                    existingHeroMap.set(el.getAttribute('data-slot'), el);
                    el.style.display = 'none';
                });

                heroItems.forEach((item, idx) => {
                    const slotKey = item.slot || `hero-custom-${item.id}`;
                    let card = existingHeroMap.get(slotKey);
                    if (!card) {
                        card = document.createElement('div');
                        card.className = `portfolio-card ${cardColorCycle[idx % cardColorCycle.length]} clickable-image`;
                        card.setAttribute('data-slot', slotKey);
                        card.innerHTML = `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Portfolio artwork')}" class="portfolio-img" width="260" height="260" decoding="async">`;
                    }
                    card.style.display = '';
                    card.setAttribute('data-image', item.imageUrl);
                    const imgEl = card.querySelector('img');
                    if (imgEl) {
                        imgEl.src = item.imageUrl;
                        if (item.title) imgEl.alt = item.title;
                    }
                    portfolioGrid.appendChild(card);
                });
            }

            // 2. Update & reorder Category Feature Cards cleanly
            const categoriesGrid = document.querySelector('.categories-grid');
            if (categoriesGrid && categoryItems.length > 0) {
                const catBgCycle = ['category-yellow-light', 'category-yellow', 'category-purple'];
                const existingCatMap = new Map();
                categoriesGrid.querySelectorAll('[data-slot^="cat-"]').forEach(el => {
                    existingCatMap.set(el.getAttribute('data-slot'), el);
                    el.style.display = 'none';
                });

                categoryItems.forEach((item, idx) => {
                    const slotKey = item.slot || `cat-custom-${item.id}`;
                    let card = existingCatMap.get(slotKey);
                    if (!card) {
                        card = document.createElement('div');
                        card.className = 'category-card';
                        card.setAttribute('data-slot', slotKey);
                        card.innerHTML = `
                            <div class="category-image ${catBgCycle[idx % catBgCycle.length]}">
                                <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Category artwork')}" class="category-img" width="150" height="150" decoding="async">
                            </div>
                            <h3>${escapeHtml(item.title || 'Artwork')}</h3>
                            <p>${escapeHtml(item.caption || '')}</p>
                        `;
                    }
                    card.style.display = '';

                    const imgEl = card.querySelector('img');
                    const imageBox = card.querySelector('.category-image');
                    if (item.imageUrl) {
                        if (imgEl) {
                            if (imgEl.getAttribute('src') !== item.imageUrl) {
                                imgEl.src = item.imageUrl;
                            }
                            if (item.title) imgEl.alt = item.title;
                        } else if (imageBox) {
                            imageBox.innerHTML = `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Category artwork')}" class="category-img" width="150" height="150" decoding="async">`;
                        }
                    }

                    const h3 = card.querySelector('h3');
                    const p = card.querySelector('p');
                    if (h3 && item.title) h3.textContent = item.title;
                    if (p && item.caption) p.textContent = item.caption;
                    categoriesGrid.appendChild(card);
                });
            }

            // 3. Render Featured Landing Showcase Section
            const gallerySection = document.getElementById('landing-gallery-section');
            const galleryGrid = document.getElementById('landing-gallery-grid');
            if (gallerySection && galleryGrid) {
                if (showcaseItems.length > 0) {
                    gallerySection.style.display = 'block';
                    const lightboxPayload = showcaseItems.map(g => ({
                        src: g.imageUrl,
                        caption: g.caption || g.title || 'Artreva Showcase'
                    }));
                    galleryGrid.innerHTML = showcaseItems.map((item, idx) => `
                        <div class="landing-gallery-card clickable-gallery-card" data-idx="${idx}">
                            <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Landing artwork')}" width="300" height="300" loading="lazy" decoding="async">
                            <div class="landing-gallery-overlay">
                                <span>${escapeHtml(item.title || 'Artwork')}</span>
                            </div>
                        </div>
                    `).join('');

                    galleryGrid.querySelectorAll('.clickable-gallery-card').forEach(card => {
                        card.addEventListener('click', () => {
                            const idx = parseInt(card.getAttribute('data-idx'), 10) || 0;
                            openLightboxList(lightboxPayload, idx);
                        });
                    });
                } else {
                    gallerySection.style.display = 'none';
                    galleryGrid.innerHTML = '';
                }
            }
        } catch (err) {
            console.error('Error loading landing images:', err);
        }
    }

    if (closeBtn) closeBtn.addEventListener('click', closeLightbox);
    if (lightbox) {
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox) closeLightbox();
        });
    }

    if (modalCloseExplore) modalCloseExplore.addEventListener('click', closeExploreModal);
    if (cancelExploreBtn) cancelExploreBtn.addEventListener('click', closeExploreModal);
    if (signUpBtn) {
        signUpBtn.addEventListener('click', () => {
            window.location.href = 'signup.html';
        });
    }
    if (exploreModal) {
        exploreModal.addEventListener('click', (e) => {
            if (e.target === exploreModal) closeExploreModal();
        });
    }

    // Handle "Request a commission" button with custom modal
    const registrationModal = document.getElementById('registrationModal');
    const registerBtn = document.getElementById('registerBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    const modalClose = document.querySelector('.modal-close');

    function closeRegistrationModal() {
        if (registrationModal) registrationModal.style.display = 'none';
        document.body.style.overflow = 'auto';
    }

    document.querySelectorAll('.btn-primary').forEach(btn => {
        if (btn.textContent.trim().toLowerCase().includes('request')) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                if (registrationModal) {
                    registrationModal.style.display = 'block';
                    document.body.style.overflow = 'hidden';
                }
            });
        }
    });

    if (modalClose) modalClose.addEventListener('click', closeRegistrationModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeRegistrationModal);
    if (registerBtn) {
        registerBtn.addEventListener('click', () => {
            window.location.href = 'signup.html';
        });
    }
    if (registrationModal) {
        registrationModal.addEventListener('click', (e) => {
            if (e.target === registrationModal) closeRegistrationModal();
        });
    }

    // Handle "Apply as an artist" button — prompt user to sign up account first if not signed in
    const artistApplyModal = document.getElementById('artistApplyModal');
    const artistApplySignUpBtn = document.getElementById('artistApplySignUpBtn');
    const cancelArtistApplyBtn = document.getElementById('cancelArtistApplyBtn');
    const modalCloseArtistApply = document.querySelector('.modal-close-artist-apply');

    function closeArtistApplyModal() {
        if (artistApplyModal) artistApplyModal.style.display = 'none';
        document.body.style.overflow = 'auto';
    }

    document.querySelectorAll('a[href="artist-application.html"]').forEach(link => {
        link.addEventListener('click', (e) => {
            const rawToken = localStorage.getItem('token');
            const isSignedIn = Boolean(rawToken && rawToken !== 'undefined' && rawToken !== 'null');
            if (!isSignedIn && artistApplyModal) {
                e.preventDefault();
                artistApplyModal.style.display = 'block';
                document.body.style.overflow = 'hidden';
            }
        });
    });

    if (modalCloseArtistApply) modalCloseArtistApply.addEventListener('click', closeArtistApplyModal);
    if (cancelArtistApplyBtn) cancelArtistApplyBtn.addEventListener('click', closeArtistApplyModal);
    if (artistApplySignUpBtn) {
        artistApplySignUpBtn.addEventListener('click', () => {
            window.location.href = 'signup.html';
        });
    }
    if (artistApplyModal) {
        artistApplyModal.addEventListener('click', (e) => {
            if (e.target === artistApplyModal) closeArtistApplyModal();
        });
    }

    // Consolidated keyboard navigation & modal Escape listener
    document.addEventListener('keydown', (e) => {
        if (lightbox && lightbox.style.display === 'block') {
            if (e.key === 'Escape') closeLightbox();
            if (e.key === 'ArrowLeft' && currentLightboxList.length > 1) {
                openLightboxList(currentLightboxList, currentLightboxIdx - 1);
            }
            if (e.key === 'ArrowRight' && currentLightboxList.length > 1) {
                openLightboxList(currentLightboxList, currentLightboxIdx + 1);
            }
            return;
        }
        if (e.key === 'Escape') {
            if (exploreModal && exploreModal.style.display === 'block') closeExploreModal();
            if (registrationModal && registrationModal.style.display === 'block') closeRegistrationModal();
            if (artistApplyModal && artistApplyModal.style.display === 'block') closeArtistApplyModal();
        }
    });

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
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
});
