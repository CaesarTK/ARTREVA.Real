// Admin Artists Page JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Admin artists page loaded');

    // Check if admin is logged in
    const adminLoggedIn = localStorage.getItem('adminLoggedIn');
    if (!adminLoggedIn || adminLoggedIn !== 'true') {
        window.location.href = 'admin-signin.html';
        return;
    }

    // Search functionality
    const searchInput = document.getElementById('artistSearch');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const query = e.target.value.toLowerCase();
            console.log('Search query:', query);
            // TODO: Filter artists table
        });
    }

    // Filter dropdowns
    const statusFilter = document.getElementById('statusFilter');
    const specialtyFilter = document.getElementById('specialtyFilter');
    const sortFilter = document.getElementById('sortFilter');

    if (statusFilter) {
        statusFilter.addEventListener('change', (e) => {
            console.log('Status filter:', e.target.value);
            // TODO: Apply status filter
        });
    }

    if (specialtyFilter) {
        specialtyFilter.addEventListener('change', (e) => {
            console.log('Specialty filter:', e.target.value);
            // TODO: Apply specialty filter
        });
    }

    if (sortFilter) {
        sortFilter.addEventListener('change', (e) => {
            console.log('Sort by:', e.target.value);
            // TODO: Apply sorting
        });
    }

    // Invite artist button
    const inviteBtn = document.querySelector('.invite-artist-btn');
    if (inviteBtn) {
        inviteBtn.addEventListener('click', () => {
            alert('Invite artist feature coming soon!');
        });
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
});
