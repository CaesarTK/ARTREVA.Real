// Account Page JavaScript
const API_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:5000/api'
    : '/api';

document.addEventListener('DOMContentLoaded', () => {
    console.log('Account page loaded');
    
    // Check authentication
    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    
    if (!token) {
        window.location.href = 'signin.html';
        return;
    }

    // Display user info
    document.getElementById('user-name').textContent = user.fullName || 'User';
    document.getElementById('user-email').textContent = user.email || 'user@example.com';
});

function editProfile() {
    alert('Edit Profile feature coming soon!');
    // TODO: Implement edit profile modal
}

function changePassword() {
    alert('Change Password feature coming soon!');
    // TODO: Implement change password modal
}

function becomeArtist() {
    // Redirect to artist application
    window.location.href = 'artist-application.html';
}

function helpCenter() {
    alert('Help Center coming soon!');
    // TODO: Create help center page
}

function contactSupport() {
    alert('Contact Support: support@artreva.com');
    // TODO: Create contact support page or form
}

function logout() {
    if (confirm('Are you sure you want to log out?')) {
        // Clear all stored data
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        localStorage.removeItem('adminToken');
        localStorage.removeItem('admin');
        
        // Redirect to landing page
        window.location.href = 'index.html';
    }
}
