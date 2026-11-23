// Orders Page JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Orders page loaded');
    
    // Check authentication
    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    
    if (!token) {
        window.location.href = 'signin.html';
        return;
    }

    // Tab filtering
    const tabButtons = document.querySelectorAll('.tab-btn');
    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            tabButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const status = btn.getAttribute('data-status');
            loadOrders(status);
        });
    });

    // Load orders
    loadOrders('all');
});

async function loadOrders(status = 'all') {
    // TODO: Fetch orders from backend
    // For now, show empty state
    const ordersContainer = document.getElementById('orders-container');
    const emptyState = document.getElementById('empty-orders');
    
    // Show empty state
    emptyState.style.display = 'flex';
}
