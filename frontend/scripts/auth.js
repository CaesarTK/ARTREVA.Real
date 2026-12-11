// Authentication JavaScript
const API_URL = '/api';

function showAuthNotice(message, isSuccess = false) {
    const notice = document.getElementById('auth-notice');
    if (!notice) return;
    notice.textContent = message;
    notice.style.display = 'block';
    if (isSuccess) {
        notice.style.background = '#D1FAE5';
        notice.style.color = '#065F46';
        notice.style.border = '1px solid #A7F3D0';
    } else {
        notice.style.background = '#FEE2E2';
        notice.style.color = '#991B1B';
        notice.style.border = '1px solid #FCA5A5';
    }
}

function clearAuthNotice() {
    const notice = document.getElementById('auth-notice');
    if (notice) {
        notice.textContent = '';
        notice.style.display = 'none';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // Toggle password visibility
    const toggleButtons = document.querySelectorAll('.toggle-password');
    toggleButtons.forEach(button => {
        button.addEventListener('click', () => {
            const input = button.previousElementSibling;
            const type = input.getAttribute('type') === 'password' ? 'text' : 'password';
            input.setAttribute('type', type);
        });
    });

    // Sign In Form Handler
    const signInForm = document.getElementById('signin-form');
    if (signInForm) {
        signInForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAuthNotice();

            const email = (document.getElementById('email')?.value || '').trim();
            const password = document.getElementById('password')?.value || '';
            const submitBtn = signInForm.querySelector('button[type="submit"]');
            const originalText = submitBtn ? submitBtn.textContent : 'Sign in';

            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Signing in...';
            }

            try {
                const response = await fetch(`${API_URL}/auth/signin`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ email, password })
                });

                const data = await response.json().catch(() => ({}));

                if (response.ok && data.success) {
                    if (typeof data.token === 'string' && data.token) {
                        localStorage.setItem('token', data.token);
                    } else {
                        localStorage.removeItem('token');
                    }
                    localStorage.setItem('user', JSON.stringify(data.user));

                    if (!data.user.isEmailVerified) {
                        window.location.href = 'verify-email.html';
                        return;
                    }

                    const redirectParam = new URLSearchParams(window.location.search).get('redirect') || '';
                    if (redirectParam && !redirectParam.startsWith('//') && !/^https?:/i.test(redirectParam)) {
                        window.location.href = redirectParam;
                        return;
                    }

                    if (data.user.role === 'artist') {
                        window.location.href = 'artist-profile.html';
                    } else {
                        window.location.href = 'client-dashboard.html';
                    }
                } else {
                    showAuthNotice(data.message || 'Invalid email or password');
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.textContent = originalText;
                    }
                }
            } catch (error) {
                console.error('Sign in error:', error);
                showAuthNotice('Unable to connect to server. Please try again.');
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = originalText;
                }
            }
        });
    }

    // Sign Up Form Handler
    const signUpForm = document.getElementById('signup-form');
    if (signUpForm) {
        const continueBtn = document.getElementById('continue-to-signin-btn');
        if (continueBtn) {
            continueBtn.addEventListener('click', () => {
                window.location.href = 'signin.html';
            });
        }

        signUpForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            clearAuthNotice();

            const fullName = (document.getElementById('fullname')?.value || '').trim();
            const email = (document.getElementById('email')?.value || '').trim();
            const password = document.getElementById('password')?.value || '';
            const confirmPassword = document.getElementById('confirm-password')?.value || password;
            const terms = document.getElementById('terms')?.checked;
            const safetyEl = document.getElementById('safety-policy');
            const safetyPolicyAccepted = safetyEl ? safetyEl.checked : true;
            const submitBtn = signUpForm.querySelector('button[type="submit"]');
            const originalText = submitBtn ? submitBtn.textContent : 'Create account';

            if (!terms) {
                showAuthNotice('Please agree to the Terms of Service and Privacy Policy');
                return;
            }

            if (safetyEl && !safetyPolicyAccepted) {
                showAuthNotice('Please acknowledge the Artreva Off-Platform Communication & Transaction Policy');
                return;
            }

            if (password.length < 8) {
                showAuthNotice('Password must be at least 8 characters long');
                return;
            }

            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Creating account...';
            }

            try {
                const response = await fetch(`${API_URL}/auth/signup`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        fullName,
                        email,
                        password,
                        confirmPassword,
                        safetyPolicyAccepted
                    })
                });

                const data = await response.json().catch(() => ({}));

                if (response.ok && data.success) {
                    const rawRedirect = new URLSearchParams(window.location.search).get('redirect') || '';
                    const safeRedirect = (rawRedirect && !rawRedirect.startsWith('//') && !/^https?:/i.test(rawRedirect)) ? rawRedirect : '';
                    if (typeof data.token === 'string' && data.token) {
                        localStorage.setItem('token', data.token);
                        localStorage.setItem('user', JSON.stringify(data.user));
                        window.location.href = safeRedirect || 'client-dashboard.html';
                    } else {
                        localStorage.removeItem('token');
                        localStorage.setItem('user', JSON.stringify(data.user || {}));
                        const modal = document.getElementById('signup-success-modal');
                        if (modal) {
                            modal.style.display = 'flex';
                        } else {
                            window.location.href = safeRedirect ? `signin.html?redirect=${encodeURIComponent(safeRedirect)}` : 'signin.html';
                        }
                    }
                } else {
                    showAuthNotice(data.message || 'Sign up failed. Please try again.');
                    if (submitBtn) {
                        submitBtn.disabled = false;
                        submitBtn.textContent = originalText;
                    }
                }
            } catch (error) {
                console.error('Sign up error:', error);
                showAuthNotice('Unable to connect to server. Please try again.');
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = originalText;
                }
            }
        });
    }
});
