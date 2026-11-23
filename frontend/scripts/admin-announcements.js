// Admin Announcements Page JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Admin announcements page loaded');

    // Check if admin is logged in
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    if (!adminLoggedIn || adminLoggedIn !== 'true') {
        window.location.href = 'admin-signin.html';
        return;
    }

    // Admin profile dropdown (logout)
    const adminProfile = document.querySelector('.admin-profile');
    if (adminProfile) {
        adminProfile.addEventListener('click', () => {
            const confirmLogout = confirm('Do you want to sign out?');
            if (confirmLogout) {
                localStorage.removeItem('adminLoggedIn');
                localStorage.removeItem('adminEmail');
                window.location.href = 'admin-signin.html';
            }
        });
    }

    // Announcement form submission
    const announcementForm = document.getElementById('createAnnouncementForm');
    if (announcementForm) {
        announcementForm.addEventListener('submit', (e) => {
            e.preventDefault();
            alert('Announcement created successfully!');
            announcementForm.reset();
        });
    }

    // Tabs
    const tabs = document.querySelectorAll('.announcement-tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
        });
    });
});
