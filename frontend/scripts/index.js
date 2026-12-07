// Landing Page JavaScript
document.addEventListener('DOMContentLoaded', () => {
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
            const sectionHeight = section.clientHeight;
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
    const clickableImages = document.querySelectorAll('.clickable-image');

    // Explore More Modal
    const exploreModal = document.getElementById('exploreModal');
    const signUpBtn = document.getElementById('signUpBtn');
    const cancelExploreBtn = document.getElementById('cancelExploreBtn');
    const modalCloseExplore = document.querySelector('.modal-close-explore');

    // Open lightbox or show explore modal based on image index
    clickableImages.forEach((card, index) => {
        card.addEventListener('click', function() {
            if (index === 0) {
                // First image - open lightbox
                const imgSrc = this.getAttribute('data-image');
                const imgAlt = this.querySelector('img')?.alt || 'Portfolio image';
                
                lightbox.style.display = 'block';
                lightboxImg.src = imgSrc;
                lightboxCaption.textContent = imgAlt;
                document.body.classList.add('lightbox-open');
            } else {
                // Other images (2, 3, 4) - show explore modal
                exploreModal.style.display = 'block';
                document.body.style.overflow = 'hidden';
            }
        });
    });

    // Close lightbox when clicking the X button
    closeBtn.addEventListener('click', () => {
        closeLightbox();
    });

    // Close lightbox when clicking outside the image
    lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox) {
            closeLightbox();
        }
    });

    // Close lightbox with Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && lightbox.style.display === 'block') {
            closeLightbox();
        }
    });

    function closeLightbox() {
        lightbox.style.display = 'none';
        document.body.classList.remove('lightbox-open');
    }

    // Explore Modal handlers
    modalCloseExplore.addEventListener('click', () => {
        closeExploreModal();
    });

    cancelExploreBtn.addEventListener('click', () => {
        closeExploreModal();
    });

    signUpBtn.addEventListener('click', () => {
        window.location.href = 'signup.html';
    });

    exploreModal.addEventListener('click', (e) => {
        if (e.target === exploreModal) {
            closeExploreModal();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && exploreModal.style.display === 'block') {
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
        // Check if it's the "Request a commission" button
        if (btn.textContent.trim().toLowerCase().includes('request')) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                
                // Show custom modal popup
                registrationModal.style.display = 'block';
                document.body.style.overflow = 'hidden';
            });
        }
    });

    // Close modal when clicking X
    modalClose.addEventListener('click', () => {
        closeRegistrationModal();
    });

    // Cancel button closes modal
    cancelBtn.addEventListener('click', () => {
        closeRegistrationModal();
    });

    // Register button redirects to signup page
    registerBtn.addEventListener('click', () => {
        window.location.href = 'signup.html';
    });

    // Close modal when clicking outside
    registrationModal.addEventListener('click', (e) => {
        if (e.target === registrationModal) {
            closeRegistrationModal();
        }
    });

    // Close modal with Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && registrationModal.style.display === 'block') {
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
