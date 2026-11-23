// Messages Page JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Messages page loaded');
    
    // Check authentication
    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    
    if (!token) {
        window.location.href = 'signin.html';
        return;
    }

    // Load messages (placeholder for now)
    loadMessages();
});

async function loadMessages() {
    // TODO: Fetch messages from backend
    // For now, show empty state
    const messagesContainer = document.getElementById('messages-container');
    const emptyState = document.getElementById('empty-messages');
    
    // Show empty state
    emptyState.style.display = 'flex';
}
