// Admin Messages Page JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Admin messages page loaded');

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

    // Messages tabs
    const messagesTabs = document.querySelectorAll('.messages-tab');
    messagesTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            messagesTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            console.log('Tab switched:', tab.textContent);
        });
    });
});
