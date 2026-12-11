// Landing Page JavaScript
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

    // Add active state to navigation on scroll
    const sections = document.querySelectorAll('section[id]');
    const navLinks = document.querySelectorAll('.nav-links a[href^="#"]');

    window.addEventListener('scroll', () => {
        let current = '';
        sections.forEach(section => {
            const sectionTop = section.offsetTop;
            if (pageYOffset >= sectionTop - 200) {
                current = section.getAttribute('id');
            }
        });

        navLinks.forEach(link => {
            link.classList.remove('active');
            if (link.getAttribute('href').slice(1) === current) {
                link.classList.add('active');
            }
        });
    });

    // Lightbox functionality
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lightboxCaption = document.querySelector('.lightbox-caption');
    const closeBtn = document.querySelector('.lightbox-close');
    const prevBtn = document.getElementById('lightbox-prev');
    const nextBtn = document.getElementById('lightbox-next');
    const clickableImages = document.querySelectorAll('.clickable-image');

    let currentLightboxList = [];
    let currentLightboxIdx = 0;

    function openLightboxList(list, idx) {
        if (!Array.isArray(list) || list.length === 0) return;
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

    // Explore More Modal
    const exploreModal = document.getElementById('exploreModal');
    const signUpBtn = document.getElementById('signUpBtn');
    const cancelExploreBtn = document.getElementById('cancelExploreBtn');
    const modalCloseExplore = document.querySelector('.modal-close-explore');

    clickableImages.forEach((card) => {
        card.addEventListener('click', function () {
            const slot = card.getAttribute('data-slot') || '';
            const visibleCards = Array.from(clickableImages).filter(c => c.style.display !== 'none');
            const visibleIndex = visibleCards.indexOf(card);
            const isFirstHero = slot ? slot === 'hero-1' : visibleIndex === 0;

            if (isFirstHero) {
                const heroOneItem = {
                    src: card.getAttribute('data-image') || card.querySelector('img')?.src || '',
                    caption: card.querySelector('img')?.alt || 'Portfolio artwork'
                };
                openLightboxList([heroOneItem], 0);
            } else {
                exploreModal.style.display = 'block';
                document.body.style.overflow = 'hidden';
            }
        });
    });

    // Load live gallery overrides & featured gallery from /api/gallery
    loadLandingGallery();

    async function loadLandingGallery() {
        try {
            const res = await fetch(`/api/gallery?_t=${Date.now()}`, { cache: 'no-store' });
            const data = await res.json();
            if (!data.success || !Array.isArray(data.items)) return;

            const extraGalleryItems = [];
            const activeSlots = new Set();

            data.items.forEach(item => {
                if (item.slot && (item.slot.startsWith('hero-') || item.slot.startsWith('cat-'))) {
                    activeSlots.add(item.slot);
                    const slotEl = document.querySelector(`[data-slot="${item.slot}"]`);
                    if (slotEl) {
                        slotEl.style.display = '';
                        const imgEl = slotEl.querySelector('img');
                        const isCategorySlot = item.slot.startsWith('cat-');
                        const hasCustomImage = Boolean(item.imageUrl && (!item.defaultImageUrl || item.imageUrl !== item.defaultImageUrl));

                        const safeImgUrl = sanitizeSafeUrl(item.imageUrl, true);
                        if (isCategorySlot) {
                            if (hasCustomImage && safeImgUrl) {
                                const imageBox = slotEl.querySelector('.category-image');
                                if (imgEl) {
                                    imgEl.src = safeImgUrl;
                                    if (item.title) imgEl.alt = item.title;
                                } else if (imageBox) {
                                    imageBox.innerHTML = `<img src="${escapeHtml(safeImgUrl)}" alt="${escapeHtml(item.title || 'Category artwork')}" class="category-img">`;
                                }
                            }
                            const h3 = slotEl.querySelector('h3');
                            const p = slotEl.querySelector('p');
                            if (h3 && item.title) h3.textContent = item.title;
                            if (p && item.caption) p.textContent = item.caption;
                        } else {
                            if (imgEl && safeImgUrl) {
                                imgEl.src = safeImgUrl;
                                if (item.title) imgEl.alt = item.title;
                            }
                            if (slotEl.hasAttribute('data-image') && safeImgUrl) {
                                slotEl.setAttribute('data-image', safeImgUrl);
                            }
                        }
                    }
                } else if (sanitizeSafeUrl(item.imageUrl, true)) {
                    extraGalleryItems.push({ ...item, imageUrl: sanitizeSafeUrl(item.imageUrl, true) });
                }
            });

            // Hide any hero slot that has been deleted by admin
            document.querySelectorAll('[data-slot^="hero-"]').forEach(el => {
                const slotName = el.getAttribute('data-slot');
                if (slotName && !activeSlots.has(slotName)) {
                    el.style.display = 'none';
                }
            });

            const gallerySection = document.getElementById('landing-gallery-section');
            const galleryGrid = document.getElementById('landing-gallery-grid');
            if (gallerySection && galleryGrid) {
                if (extraGalleryItems.length > 0) {
                    gallerySection.style.display = 'block';
                    const lightboxPayload = extraGalleryItems.map(g => ({
                        src: g.imageUrl,
                        caption: g.caption || g.title || 'Artreva Gallery'
                    }));
                    galleryGrid.innerHTML = extraGalleryItems.map((item, idx) => `
                        <div class="landing-gallery-card clickable-gallery-card" data-idx="${idx}">
                            <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Gallery artwork')}" loading="lazy">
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
            console.error('Error loading landing gallery:', err);
        }
    }

    if (closeBtn) {
        closeBtn.addEventListener('click', closeLightbox);
    }

    if (lightbox) {
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox) closeLightbox();
        });
    }

    document.addEventListener('keydown', (e) => {
        if (lightbox && lightbox.style.display === 'block') {
            if (e.key === 'Escape') closeLightbox();
            if (e.key === 'ArrowLeft' && currentLightboxList.length > 1) {
                openLightboxList(currentLightboxList, currentLightboxIdx - 1);
            }
            if (e.key === 'ArrowRight' && currentLightboxList.length > 1) {
                openLightboxList(currentLightboxList, currentLightboxIdx + 1);
            }
        }
    });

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

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && exploreModal && exploreModal.style.display === 'block') {
            closeExploreModal();
        }
    });

    function closeExploreModal() {
        exploreModal.style.display = 'none';
        document.body.style.overflow = 'auto';
    }

    // Handle "Request a commission" button with custom modal
    const registrationModal = document.getElementById('registrationModal');
    const registerBtn = document.getElementById('registerBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    const modalClose = document.querySelector('.modal-close');

    const requestCommissionBtns = document.querySelectorAll('.btn-primary');
    requestCommissionBtns.forEach(btn => {
        if (btn.textContent.trim().toLowerCase().includes('request')) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                registrationModal.style.display = 'block';
                document.body.style.overflow = 'hidden';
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

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && registrationModal && registrationModal.style.display === 'block') {
            closeRegistrationModal();
        }
    });

    function closeRegistrationModal() {
        registrationModal.style.display = 'none';
        document.body.style.overflow = 'auto';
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

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && artistApplyModal && artistApplyModal.style.display === 'block') {
            closeArtistApplyModal();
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
