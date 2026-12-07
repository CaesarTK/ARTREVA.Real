// Admin Users Management JavaScript
const API_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:5000/api'
    : '/api';

let allUsers = [];
let currentFilter = 'all';

document.addEventListener('DOMContentLoaded', () => {
    console.log('Admin users page loaded');
    
    // Check admin authentication
    const adminToken = localStorage.getItem('adminToken');
    const admin = JSON.parse(localStorage.getItem('admin') || '{}');
    
    if (!adminToken) {
        window.location.href = 'admin-signin.html';
        return;
    }

    // Load users
    loadUsers();

    // Filter tabs
    const filterTabs = document.querySelectorAll('.filter-tab');
    filterTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            filterTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentFilter = tab.getAttribute('data-filter');
            filterUsers();
        });
    });

    // Search
    const searchInput = document.getElementById('user-search');
    searchInput.addEventListener('input', (e) => {
        filterUsers(e.target.value);
    });
});

async function loadUsers() {
    const adminToken = localStorage.getItem('adminToken');
    const loadingState = document.getElementById('loading-users');
    const emptyState = document.getElementById('empty-users');
    const tableBody = document.getElementById('users-table-body');

    // Show loading
    loadingState.style.display = 'flex';
    tableBody.innerHTML = '';

    try {
        const response = await fetch(`${API_URL}/admin/users`, {
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        const data = await response.json();

        // Hide loading
        loadingState.style.display = 'none';

        if (data.success && data.users && data.users.length > 0) {
            allUsers = data.users;
            displayUsers(allUsers);
            updateStats(allUsers);
        } else {
            emptyState.style.display = 'flex';
            updateStats([]);
        }
    } catch (error) {
        console.error('Load users error:', error);
        loadingState.style.display = 'none';
        emptyState.style.display = 'flex';
        alert('Error loading users. Please try again.');
    }
}

function displayUsers(users) {
    const tableBody = document.getElementById('users-table-body');
    const emptyState = document.getElementById('empty-users');

    if (users.length === 0) {
        tableBody.innerHTML = '';
        emptyState.style.display = 'flex';
        return;
    }

    emptyState.style.display = 'none';
    
    tableBody.innerHTML = users.map(user => `
        <tr>
            <td>
                <div class="user-cell">
                    <div class="user-avatar">${user.full_name ? user.full_name.charAt(0).toUpperCase() : 'U'}</div>
                    <div class="user-info">
                        <div class="user-name">${user.full_name || 'Unknown User'}</div>
                        <div class="user-id">ID: ${user.id.substring(0, 8)}...</div>
                    </div>
                </div>
            </td>
            <td>${user.email || 'N/A'}</td>
            <td>
                <span class="role-badge ${user.role || 'client'}">
                    ${(user.role || 'client').charAt(0).toUpperCase() + (user.role || 'client').slice(1)}
                </span>
            </td>
            <td>
                <span class="status-badge active">Active</span>
            </td>
            <td>${formatDate(user.created_at)}</td>
            <td>
                <div class="action-buttons">
                    <button class="btn-icon" onclick="viewUser('${user.id}')" title="View Details">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="currentColor" stroke-width="2"/>
                            <circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="2"/>
                        </svg>
                    </button>
                    <button class="btn-icon" onclick="toggleUserStatus('${user.id}')" title="Toggle Status">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                            <circle cx="12" cy="12" r="10" stroke="currentColor" stroke-width="2"/>
                            <path d="M12 6v6l4 2" stroke="currentColor" stroke-width="2"/>
                        </svg>
                    </button>
                </div>
            </td>
        </tr>
    `).join('');
}

function filterUsers(searchTerm = '') {
    let filtered = allUsers;

    // Filter by role
    if (currentFilter !== 'all') {
        filtered = filtered.filter(user => user.role === currentFilter);
    }

    // Filter by search term
    if (searchTerm) {
        const search = searchTerm.toLowerCase();
        filtered = filtered.filter(user => 
            (user.full_name && user.full_name.toLowerCase().includes(search)) ||
            (user.email && user.email.toLowerCase().includes(search))
        );
    }

    displayUsers(filtered);
}

function updateStats(users) {
    const totalUsers = users.length;
    const activeUsers = users.length; // All users are active for now
    const artistUsers = users.filter(u => u.role === 'artist').length;
    
    // Calculate new users this month
    const now = new Date();
    const thisMonth = now.getMonth();
    const thisYear = now.getFullYear();
    const newUsers = users.filter(u => {
        const userDate = new Date(u.created_at);
        return userDate.getMonth() === thisMonth && userDate.getFullYear() === thisYear;
    }).length;

    document.getElementById('total-users').textContent = totalUsers;
    document.getElementById('active-users').textContent = activeUsers;
    document.getElementById('artist-users').textContent = artistUsers;
    document.getElementById('new-users').textContent = newUsers;
}

function viewUser(userId) {
    // TODO: Implement view user details modal
    alert(`View user details: ${userId}\n\nComing soon!`);
}

async function toggleUserStatus(userId) {
    if (!confirm('Are you sure you want to toggle this user\'s status?')) {
        return;
    }

    const adminToken = localStorage.getItem('adminToken');

    try {
        const response = await fetch(`${API_URL}/admin/users/${userId}/toggle-status`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${adminToken}`
            }
        });

        const data = await response.json();

        if (data.success) {
            alert('User status updated successfully!');
            loadUsers(); // Reload the list
        } else {
            alert(data.message || 'Failed to update user status');
        }
    } catch (error) {
        console.error('Toggle status error:', error);
        alert('Error updating user status');
    }
}

function formatDate(dateString) {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'short', 
        day: 'numeric' 
    });
}

function adminLogout() {
    if (confirm('Are you sure you want to logout?')) {
        localStorage.removeItem('adminToken');
        localStorage.removeItem('admin');
        window.location.href = 'admin-signin.html';
    }
}
