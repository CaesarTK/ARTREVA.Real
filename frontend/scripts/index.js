// Landing Page JavaScript
document.addEventListener('DOMContentLoaded', async () => {
    console.log('Artreva landing page loaded');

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

    // Gallery & Lightbox functionality
    const heroGrid = document.getElementById('hero-portfolio-grid');
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lightboxCaption = document.getElementById('lightbox-caption');
    const galleryThumbs = document.getElementById('gallery-thumbs');
    const prevBtn = document.getElementById('gallery-prev-btn');
    const nextBtn = document.getElementById('gallery-next-btn');
    const closeBtn = document.querySelector('.lightbox-close');

    const registrationModal = document.getElementById('registrationModal');
    const registrationModalTitle = document.getElementById('registrationModalTitle');
    const registrationModalMessage = document.getElementById('registrationModalMessage');
    const registerBtn = document.getElementById('registerBtn');
    const cancelBtn = document.getElementById('cancelBtn');
    const modalClose = document.querySelector('.modal-close');

    const cardColors = ['card-yellow-light', 'card-orange', 'card-gray-light', 'card-yellow'];

    function isUserSignedIn() {
        const raw = localStorage.getItem('token');
        return Boolean(raw && raw !== 'undefined' && raw !== 'null' && raw.trim().length > 0);
    }

    function isGalleryIndexLocked(index) {
        return index >= 1;
    }

    let modalPrimaryAction = () => {
        window.location.href = 'signup.html';
    };
    let modalSecondaryAction = () => {
        closeRegistrationModal();
    };

    function openSignUpModal(titleText, messageText, options = {}) {
        if (!registrationModal) return;
        if (registrationModalTitle) {
            registrationModalTitle.textContent = titleText || 'Register to explore more';
        }
        if (registrationModalMessage) {
            registrationModalMessage.textContent = messageText || 'Register to explore more and get full view of all images on your account.';
        }
        if (registerBtn) {
            registerBtn.textContent = options.primaryLabel || 'Sign Up Now';
        }
        if (cancelBtn) {
            cancelBtn.textContent = options.secondaryLabel || 'Cancel';
        }
        modalPrimaryAction = typeof options.onPrimary === 'function'
            ? options.onPrimary
            : () => { window.location.href = 'signup.html'; };
        modalSecondaryAction = typeof options.onSecondary === 'function'
            ? options.onSecondary
            : closeRegistrationModal;

        registrationModal.style.display = 'block';
        document.body.style.overflow = 'hidden';
    }

    const LOCK_ICON_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';

    // Default fallback items matching initial HTML
    let galleryImages = [
        { id: 'gallery-1', title: 'Grace in Graphite', image_url: '/assets/landing-portfolio-1.jpeg' },
        { id: 'gallery-2', title: 'Tethered Hands', image_url: '/assets/landing-portfolio-2.png' },
        { id: 'gallery-3', title: 'Radiant Smile', image_url: '/assets/landing-portfolio-3.jpg' },
        { id: 'gallery-4', title: 'Soulful Gaze', image_url: '/assets/landing-portfolio-4.png' }
    ];
    let activeGalleryIndex = 0;

    async function loadGallery() {
        renderHeroCards();
        try {
            const res = await fetch('/api/gallery?section=landing', { cache: 'no-store' });
            const data = await res.json();
            if (res.ok && data.success && Array.isArray(data.images) && data.images.length > 0) {
                galleryImages = data.images;
                renderHeroCards();
            }
        } catch (_err) {}
    }

    function renderHeroCards() {
        if (!heroGrid) return;
        const previewItems = galleryImages.slice(0, 4);
        heroGrid.innerHTML = previewItems.map((item, idx) => {
            const locked = isGalleryIndexLocked(idx);
            return `
                <div class="portfolio-card ${cardColors[idx % cardColors.length]} ${locked ? 'is-locked-card' : 'clickable-image'}" data-index="${idx}" ${locked ? 'title="Register to explore more"' : ''}>
                    <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title || `Portfolio work ${idx + 1}`)}" class="portfolio-img">
                    ${locked ? `<span class="portfolio-lock-badge" aria-label="Register to explore more">${LOCK_ICON_SVG}</span>` : ''}
                </div>
            `;
        }).join('');

        heroGrid.querySelectorAll('.portfolio-card').forEach(card => {
            card.addEventListener('click', () => {
                const idx = parseInt(card.getAttribute('data-index') || '0', 10);
                if (isGalleryIndexLocked(idx)) {
                    openSignUpModal(
                        'Register to explore more',
                        'Register to explore more and enjoy full view of all artworks on your account.'
                    );
                    return;
                }
                openGalleryAt(idx);
            });
        });
    }

    function openGalleryAt(index) {
        if (!galleryImages.length) return;
        const normalizedIndex = (index + galleryImages.length) % galleryImages.length;
        if (isGalleryIndexLocked(normalizedIndex)) {
            closeLightbox();
            openSignUpModal(
                'Register to explore more',
                'Register to explore more and enjoy full view of all artworks on your account.'
            );
            return;
        }
        activeGalleryIndex = normalizedIndex;
        updateGalleryModal();
        lightbox.style.display = 'block';
        document.body.classList.add('lightbox-open');
    }

    function updateGalleryModal() {
        const item = galleryImages[activeGalleryIndex];
        if (!item) return;

        lightboxImg.src = item.image_url;
        lightboxImg.alt = item.title || 'Portfolio artwork';
        if (lightboxCaption) {
            lightboxCaption.textContent = item.title || 'Featured Artwork';
        }

        if (prevBtn) prevBtn.style.display = 'none';
        if (nextBtn) nextBtn.style.display = 'none';
        if (galleryThumbs) {
            galleryThumbs.style.display = 'none';
            galleryThumbs.innerHTML = '';
        }
    }

    function closeLightbox() {
        if (lightbox) lightbox.style.display = 'none';
        document.body.classList.remove('lightbox-open');
    }

    if (prevBtn) {
        prevBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openGalleryAt(activeGalleryIndex - 1);
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openGalleryAt(activeGalleryIndex + 1);
        });
    }

    if (closeBtn) {
        closeBtn.addEventListener('click', closeLightbox);
    }

    if (lightbox) {
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox) {
                closeLightbox();
            }
        });
    }

    document.addEventListener('keydown', (e) => {
        if (lightbox && lightbox.style.display === 'block') {
            if (e.key === 'Escape') closeLightbox();
        }
    });

    await loadGallery();

    // Handle "Request a commission" button with custom modal
    const requestCommissionBtns = document.querySelectorAll('.btn-primary');
    requestCommissionBtns.forEach(btn => {
        if (btn.textContent.trim().toLowerCase().includes('request')) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                openSignUpModal(
                    'Registration Required',
                    'Please register to continue the commission request process.'
                );
            });
        }
    });

    if (modalClose) modalClose.addEventListener('click', closeRegistrationModal);
    if (cancelBtn) {
        cancelBtn.addEventListener('click', () => {
            modalSecondaryAction();
        });
    }
    if (registerBtn) {
        registerBtn.addEventListener('click', () => {
            modalPrimaryAction();
        });
    }

    if (registrationModal) {
        registrationModal.addEventListener('click', (e) => {
            if (e.target === registrationModal) {
                closeRegistrationModal();
            }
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

    // Require sign up before artist application (prompting even if an older user session exists)
    document.querySelectorAll('a[href="artist-application.html"]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            if (!isUserSignedIn()) {
                openSignUpModal(
                    'Sign up first to apply',
                    'Please sign up for an account first, then sign in to apply as an artist.',
                    {
                        primaryLabel: 'Sign Up First',
                        secondaryLabel: 'Cancel',
                        onPrimary: () => {
                            window.location.href = 'signup.html?redirect=artist-application.html';
                        }
                    }
                );
                return;
            }
            let currentUser = {};
            try {
                currentUser = JSON.parse(localStorage.getItem('user') || '{}');
            } catch (_err) {}
            const accountLabel = currentUser.email ? ` (${currentUser.email})` : '';
            openSignUpModal(
                'Sign up first to apply as an artist',
                `You are currently signed in${accountLabel}. Sign up a new account first to apply as an artist, or continue with your current account.`,
                {
                    primaryLabel: 'Sign Up First',
                    secondaryLabel: 'Continue Current Account',
                    onPrimary: () => {
                        localStorage.removeItem('token');
                        localStorage.removeItem('user');
                        window.location.href = 'signup.html?redirect=artist-application.html';
                    },
                    onSecondary: () => {
                        window.location.href = 'artist-application.html';
                    }
                }
            );
        });
    });
});

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}
