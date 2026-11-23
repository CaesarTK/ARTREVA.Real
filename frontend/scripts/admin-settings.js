// Admin Settings Page JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Admin settings page loaded');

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

    // Settings tabs
    const tabs = document.querySelectorAll('.settings-tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
        });
    });

    // Settings form
    const settingsForm = document.querySelector('.settings-form');
    if (settingsForm) {
        settingsForm.addEventListener('submit', (e) => {
            e.preventDefault();
            alert('Settings saved successfully!');
        });
    }

    // Security buttons
    const manageBtn = document.querySelector('.btn-manage');
    if (manageBtn) {
        manageBtn.addEventListener('click', () => {
            alert('Two-factor authentication management coming soon!');
        });
    }

    const updatePasswordBtn = document.querySelector('.btn-update-password');
    if (updatePasswordBtn) {
        updatePasswordBtn.addEventListener('click', () => {
            alert('Password update feature coming soon!');
        });
    }
});
