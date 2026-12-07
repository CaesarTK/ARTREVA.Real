// Admin Authentication JavaScript
const API_URL = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
    ? 'http://localhost:5000/api'
    : '/api';

document.addEventListener('DOMContentLoaded', () => {
    console.log('Admin auth page loaded');

    const adminForm = document.getElementById('admin-signin-form');
    const togglePassword = document.querySelector('.toggle-password');
    const passwordInput = document.getElementById('admin-password');

    // Toggle password visibility
    if (togglePassword) {
        togglePassword.addEventListener('click', () => {
            const type = passwordInput.getAttribute('type') === 'password' ? 'text' : 'password';
            passwordInput.setAttribute('type', type);
        });
    }

    // Admin sign in form submission
    if (adminForm) {
        adminForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const email = document.getElementById('work-email').value;
            const password = passwordInput.value;
            const remember = document.getElementById('remember').checked;
            const submitBtn = adminForm.querySelector('button[type="submit"]');

            // Validate admin email domain
            if (!email.includes('@artreva.com')) {
                alert('Please use a valid Artreva administrator email');
                return;
            }

            // Disable button and show loading
            submitBtn.disabled = true;
            submitBtn.textContent = 'Signing in...';

            try {
                const response = await fetch(`${API_URL}/admin/auth/signin`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ email, password })
                });

                const data = await response.json();

                if (data.success) {
                    // Store admin token and info
                    localStorage.setItem('adminToken', data.token);
                    localStorage.setItem('admin', JSON.stringify(data.admin));
                    localStorage.setItem('adminLoggedIn', 'true');
                    localStorage.setItem('adminEmail', email);
                    
                    if (remember) {
                        localStorage.setItem('adminRememberDevice', 'true');
                    }
                    
                    console.log('Admin sign in successful:', data.admin);
                    
                    // Redirect to admin dashboard
                    window.location.href = 'admin-dashboard.html';
                } else {
                    alert(data.message || 'Invalid email or password. Please try again.');
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Sign In';
                }
            } catch (error) {
                console.error('Admin sign in error:', error);
                alert('Unable to connect to server. Please make sure the backend is running on port 5000.');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign In';
            }
        });
    }

    // Handle "Remember this device" persistence
    const rememberCheckbox = document.getElementById('remember');
    if (rememberCheckbox) {
        // Load saved preference
        const savedRemember = localStorage.getItem('adminRememberDevice');
        if (savedRemember === 'true') {
            rememberCheckbox.checked = true;
        }

        // Save preference on change
        rememberCheckbox.addEventListener('change', () => {
            localStorage.setItem('adminRememberDevice', rememberCheckbox.checked);
        });
    }
});

// Admin logout function
function adminLogout() {
    localStorage.removeItem('adminToken');
    localStorage.removeItem('admin');
    localStorage.removeItem('adminLoggedIn');
    localStorage.removeItem('adminEmail');
    window.location.href = 'admin-signin.html';
}
