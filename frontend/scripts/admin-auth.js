// Admin Authentication JavaScript
const API_URL = '/api';

document.addEventListener('DOMContentLoaded', async () => {
    const adminSigninSection = document.getElementById('admin-signin-section');
    const adminSetupSection = document.getElementById('admin-setup-section');
    const adminForm = document.getElementById('admin-signin-form');
    const setupForm = document.getElementById('admin-setup-form');
    const togglePassword = document.querySelector('.toggle-password');
    const passwordInput = document.getElementById('admin-password');

    try {
        const statusRes = await fetch(`${API_URL}/admin/auth/setup-status?_t=${Date.now()}`, { cache: 'no-store' });
        if (statusRes.ok) {
            const statusData = await statusRes.json().catch(() => ({}));
            if (statusData.setupRequired && adminSetupSection && adminSigninSection) {
                adminSigninSection.style.display = 'none';
                adminSetupSection.style.display = 'block';
            }
        }
    } catch (_err) {}

    // Toggle password visibility
    if (togglePassword && passwordInput) {
        togglePassword.addEventListener('click', () => {
            const type = passwordInput.getAttribute('type') === 'password' ? 'text' : 'password';
            passwordInput.setAttribute('type', type);
        });
    }

    // First-time Admin Setup form submission
    if (setupForm) {
        setupForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fullName = (document.getElementById('setup-full-name')?.value || '').trim();
            const email = (document.getElementById('setup-email')?.value || '').trim();
            const password = document.getElementById('setup-password')?.value || '';
            const confirmPassword = document.getElementById('setup-confirm-password')?.value || '';
            const errorBox = document.getElementById('admin-setup-error');
            const submitBtn = setupForm.querySelector('button[type="submit"]');

            const showSetupError = (msg) => {
                if (!errorBox) return;
                errorBox.textContent = msg;
                errorBox.style.display = 'block';
            };
            if (errorBox) errorBox.style.display = 'none';

            if (!fullName || !email || !email.includes('@')) {
                showSetupError('Please provide your name and a valid work email.');
                return;
            }
            if (password.length < 8) {
                showSetupError('Password must be at least 8 characters long.');
                return;
            }
            if (password !== confirmPassword) {
                showSetupError('Passwords do not match.');
                return;
            }

            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Setting up...';
            }

            try {
                const res = await fetch(`${API_URL}/admin/auth/setup`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ fullName, email, password, confirmPassword })
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok && data.success && data.token) {
                    localStorage.setItem('adminToken', data.token);
                    localStorage.setItem('admin', JSON.stringify(data.admin));
                    localStorage.setItem('adminLoggedIn', 'true');
                    localStorage.setItem('adminEmail', email);
                    window.location.href = 'admin-dashboard.html';
                    return;
                }
                showSetupError(data.message || 'Unable to complete administrator setup.');
            } catch (_err) {
                showSetupError('Unable to connect to server. Please try again.');
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Claim Administrator Access';
                }
            }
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

                    // Redirect to admin dashboard
                    window.location.href = 'admin-dashboard.html';
                } else {
                    showError(data.message || 'Invalid email or password. Please try again.');
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Sign in';
                }
            } catch (error) {
                console.error('Admin sign in error:', error);
                showError('Unable to connect to server. Please try again.');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign in';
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
