// Admin Dashboard JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Admin dashboard loaded');

    // Check if admin is logged in
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    const adminEmail = localStorage.getItem('adminEmail');

    if (!adminLoggedIn || adminLoggedIn !== 'true') {
        // Redirect to admin sign-in if not logged in
        window.location.href = 'admin-signin.html';
        return;
    }

    // Set admin name in greeting (extract from email)
    const adminName = adminEmail ? adminEmail.split('@')[0] : 'Admin';
    const greetingTitle = document.querySelector('.greeting-title');
    if (greetingTitle) {
        const hour = new Date().getHours();
        let greeting = 'Good evening';
        if (hour < 12) greeting = 'Good morning';
        else if (hour < 18) greeting = 'Good afternoon';
        
        greetingTitle.textContent = `${greeting}, ${adminName.charAt(0).toUpperCase() + adminName.slice(1)}`;
    }

    // Navigation handling
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            
            // Remove active class from all items
            navItems.forEach(nav => nav.classList.remove('active'));
            
            // Add active class to clicked item
            item.classList.add('active');
            
            // Handle navigation based on href
            const href = item.getAttribute('href');
            console.log('Navigate to:', href);
            
            // Navigate to page
            if (href === '#artists') {
                window.location.href = 'admin-artists.html';
            } else if (href === '#messages') {
                window.location.href = 'admin-messages.html';
            } else if (href === '#announcements') {
                window.location.href = 'admin-announcements.html';
            } else if (href === '#notifications') {
                window.location.href = 'admin-notifications.html';
            } else if (href === '#settings') {
                window.location.href = 'admin-settings.html';
            } else if (href === '#overview') {
                window.location.href = 'admin-dashboard.html';
            }
        });
    });

    // Admin profile dropdown
    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        adminProfile.addEventListener('click', () => {
            // TODO: Show dropdown menu with logout option
            const confirmLogout = confirm('Do you want to sign out?');
            if (confirmLogout) {
                localStorage.removeItem('adminLoggedIn');
                localStorage.removeItem('adminEmail');
                window.location.href = 'admin-signin.html';
            }
        });
    }

    // Notification button
    const notificationBtn = document.querySelector('.notification-btn');
    if (notificationBtn) {
        notificationBtn.addEventListener('click', () => {
            alert('Notifications feature coming soon!');
        });
    }

    // Search functionality
    const searchInput = document.querySelector('.search-box input');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const query = e.target.value.toLowerCase();
            console.log('Search query:', query);
            // TODO: Implement search filtering
        });
    }

    // Attention items click handlers
    const attentionItems = document.querySelectorAll('.attention-item');
    attentionItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            console.log('Attention item clicked');
            // TODO: Navigate to specific section
        });
    });

    // Review queue button
    const reviewQueueBtn = document.querySelector('.review-queue-btn');
    if (reviewQueueBtn) {
        reviewQueueBtn.addEventListener('click', () => {
            console.log('Review queue clicked');
            // TODO: Navigate to review queue page
            alert('Review queue feature coming soon!');
        });
    }

    // View all link
    const viewAllLink = document.querySelector('.view-all-link');
    if (viewAllLink) {
        viewAllLink.addEventListener('click', (e) => {
            e.preventDefault();
            console.log('View all activities clicked');
            // TODO: Show all activities
            alert('Full activity log feature coming soon!');
        });
    }
});
