// Admin Authentication JavaScript
const API_URL = '/api';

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

            let errorBox = document.getElementById('admin-login-error');
            const showError = (msg) => {
                if (!errorBox) {
                    errorBox = document.createElement('div');
                    errorBox.id = 'admin-login-error';
                    errorBox.style.cssText = 'margin-bottom:1rem;padding:0.75rem 1rem;border-radius:10px;background:#FEE2E2;color:#991B1B;border:1px solid #FCA5A5;font-size:0.9rem;';
                    adminForm.insertBefore(errorBox, adminForm.firstChild);
                }
                errorBox.textContent = msg;
                errorBox.style.display = 'block';
            };
            if (errorBox) errorBox.style.display = 'none';

            // Validate admin email format
            if (!email || !email.includes('@')) {
                showError('Please enter a valid administrator email');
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

                const data = await response.json().catch(() => ({}));

                if (response.ok && data.success) {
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
                    showError(data.message || 'Invalid email or password. Please try again.');
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Sign in securely';
                }
            } catch (error) {
                console.error('Admin sign in error:', error);
                showError('Unable to connect to server. Please try again.');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign in securely';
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
