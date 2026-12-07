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

    // Gallery & Lightbox functionality (accessible to all users without signup)
    const heroGrid = document.getElementById('hero-portfolio-grid');
    const openFullGalleryBtn = document.getElementById('open-full-gallery-btn');
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');
    const lightboxCaption = document.getElementById('lightbox-caption');
    const galleryThumbs = document.getElementById('gallery-thumbs');
    const prevBtn = document.getElementById('gallery-prev-btn');
    const nextBtn = document.getElementById('gallery-next-btn');
    const closeBtn = document.querySelector('.lightbox-close');

    const cardColors = ['card-yellow-light', 'card-orange', 'card-gray-light', 'card-yellow'];

    // Default fallback items matching initial HTML
    let galleryImages = [
        { id: 'gallery-1', title: 'Hyper-realistic Portrait 1', image_url: '/assets/landing-portfolio-1.jpeg' },
        { id: 'gallery-2', title: 'Hyper-realistic Portrait 2', image_url: '/assets/landing-portfolio-2.png' },
        { id: 'gallery-3', title: 'Hyper-realistic Portrait 3', image_url: '/assets/landing-portfolio-3.jpg' },
        { id: 'gallery-4', title: 'Hyper-realistic Portrait 4', image_url: '/assets/landing-portfolio-4.png' }
    ];
    let activeGalleryIndex = 0;

    async function loadGallery() {
        try {
            const res = await fetch('/api/gallery?section=landing');
            const data = await res.json();
            if (res.ok && data.success && Array.isArray(data.images) && data.images.length > 0) {
                galleryImages = data.images;
            }
        } catch (_err) {}

        renderHeroCards();
    }

    function renderHeroCards() {
        if (!heroGrid) return;
        const previewItems = galleryImages.slice(0, 4);
        heroGrid.innerHTML = previewItems.map((item, idx) => `
            <div class="portfolio-card ${cardColors[idx % cardColors.length]} clickable-image" data-index="${idx}">
                <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title || `Portfolio work ${idx + 1}`)}" class="portfolio-img">
            </div>
        `).join('');

        heroGrid.querySelectorAll('.clickable-image').forEach(card => {
            card.addEventListener('click', () => {
                const idx = parseInt(card.getAttribute('data-index') || '0', 10);
                openGalleryAt(idx);
            });
        });

        if (openFullGalleryBtn) {
            openFullGalleryBtn.textContent = `View Full Gallery (${galleryImages.length})`;
        }
    }

    function openGalleryAt(index) {
        if (!galleryImages.length) return;
        activeGalleryIndex = (index + galleryImages.length) % galleryImages.length;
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
            lightboxCaption.textContent = `${item.title || 'Featured Artwork'} (${activeGalleryIndex + 1} / ${galleryImages.length})`;
        }

        if (galleryThumbs) {
            galleryThumbs.innerHTML = galleryImages.map((img, idx) => `
                <div class="gallery-thumb ${idx === activeGalleryIndex ? 'active' : ''}" data-thumb-index="${idx}">
                    <img src="${escapeHtml(img.image_url)}" alt="${escapeHtml(img.title || 'Artwork')}">
                </div>
            `).join('');

            galleryThumbs.querySelectorAll('.gallery-thumb').forEach(el => {
                el.addEventListener('click', () => {
                    const idx = parseInt(el.getAttribute('data-thumb-index') || '0', 10);
                    openGalleryAt(idx);
                });
            });
        }
    }

    function closeLightbox() {
        lightbox.style.display = 'none';
        document.body.classList.remove('lightbox-open');
    }

    if (openFullGalleryBtn) {
        openFullGalleryBtn.addEventListener('click', () => openGalleryAt(0));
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
            else if (e.key === 'ArrowLeft') openGalleryAt(activeGalleryIndex - 1);
            else if (e.key === 'ArrowRight') openGalleryAt(activeGalleryIndex + 1);
        }
    });

    await loadGallery();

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

    // Require sign up before artist application if not signed in
    document.querySelectorAll('a[href="artist-application.html"]').forEach(link => {
        link.addEventListener('click', (e) => {
            const token = localStorage.getItem('token');
            if (!token) {
                e.preventDefault();
                window.location.href = 'signup.html?redirect=artist-application.html';
            }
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
