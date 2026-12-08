// Authentication JavaScript
const API_URL = '/api';

document.addEventListener('DOMContentLoaded', () => {
    console.log('Auth page loaded');

    const params = new URLSearchParams(window.location.search);
    const rawRedirect = params.get('redirect');
    const redirectTarget = rawRedirect && /^[a-z0-9\-]+\.html$/i.test(rawRedirect) ? rawRedirect : null;

    const authNoticeEl = document.getElementById('auth-notice');
    const showAuthNotice = (msg) => {
        if (authNoticeEl && msg) {
            authNoticeEl.textContent = msg;
            authNoticeEl.style.display = 'block';
        }
    };

    const storedNotice = sessionStorage.getItem('authNotice');
    if (storedNotice) {
        sessionStorage.removeItem('authNotice');
        showAuthNotice(storedNotice);
    }

    // Preserve redirect param between signin and signup links
    if (redirectTarget) {
        document.querySelectorAll('a[href="signin.html"], a[href="signup.html"]').forEach(link => {
            const base = link.getAttribute('href');
            link.setAttribute('href', `${base}?redirect=${encodeURIComponent(redirectTarget)}`);
        });
        if (redirectTarget === 'artist-application.html' && document.getElementById('signup-form')) {
            const subtitleEl = document.querySelector('.auth-subtitle');
            if (subtitleEl) {
                subtitleEl.textContent = 'Create an account first, then sign in to apply as an artist.';
            }
        }
    }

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
        const recentEmail = sessionStorage.getItem('recentSignupEmail');
        const emailField = document.getElementById('email');
        if (recentEmail && emailField && !emailField.value) {
            emailField.value = recentEmail;
            sessionStorage.removeItem('recentSignupEmail');
        }

        signInForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (authNoticeEl) authNoticeEl.style.display = 'none';

            const email = document.getElementById('email').value;
            const password = document.getElementById('password').value;
            const submitBtn = signInForm.querySelector('button[type="submit"]');

            submitBtn.disabled = true;
            submitBtn.textContent = 'Signing in...';

            try {
                const response = await fetch(`${API_URL}/auth/signin`, {
                    method: 'POST',
                    cache: 'no-store',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ email: email.trim(), password })
                });

                const data = await response.json();

                if (data.success && data.token && data.token !== 'undefined' && data.token !== 'null') {
                    sessionStorage.removeItem('authNotice');
                    localStorage.setItem('token', data.token);
                    localStorage.setItem('user', JSON.stringify(data.user || {}));

                    if (redirectTarget) {
                        window.location.replace(redirectTarget);
                        return;
                    }

                    if (data.user?.role === 'artist') {
                        window.location.replace('artist-studio.html');
                    } else {
                        window.location.replace('client-dashboard.html');
                    }
                } else {
                    showAuthNotice(data.message || 'Sign in failed. Please try again.');
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Sign in';
                }
            } catch (error) {
                console.error('Sign in error:', error);
                showAuthNotice('Unable to connect to server. Please try again.');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign in';
            }
        });
    }

    // Sign Up Form Handler
    const signUpForm = document.getElementById('signup-form');
    if (signUpForm) {
        signUpForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (authNoticeEl) authNoticeEl.style.display = 'none';

            const fullName = document.getElementById('fullname').value.trim();
            const email = document.getElementById('email').value.trim();
            const password = document.getElementById('password').value;
            const confirmPassword = document.getElementById('confirm-password')?.value || password;
            const terms = document.getElementById('terms').checked;
            const submitBtn = signUpForm.querySelector('button[type="submit"]');

            if (!terms) {
                showAuthNotice('Please agree to the Terms of Service and Privacy Policy');
                return;
            }

            if (password.length < 8) {
                showAuthNotice('Password must be at least 8 characters long');
                return;
            }

            submitBtn.disabled = true;
            submitBtn.textContent = 'Creating account...';

            try {
                const response = await fetch(`${API_URL}/auth/signup`, {
                    method: 'POST',
                    cache: 'no-store',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        fullName,
                        email,
                        password,
                        confirmPassword
                    })
                });

                const data = await response.json();

                if (data.success) {
                    sessionStorage.removeItem('authNotice');
                    sessionStorage.setItem('recentSignupEmail', email);
                    localStorage.removeItem('token');
                    localStorage.removeItem('user');
                    localStorage.setItem('showArtistApplyPrompt', 'true');

                    const successModal = document.getElementById('signup-success-modal');
                    const successSubtitle = document.getElementById('signup-success-subtitle');
                    const continueBtn = document.getElementById('continue-to-signin-btn');

                    const targetSignIn = redirectTarget
                        ? `signin.html?redirect=${encodeURIComponent(redirectTarget)}`
                        : 'signin.html';

                    if (successModal && continueBtn) {
                        if (successSubtitle) {
                            if (redirectTarget === 'artist-application.html') {
                                successSubtitle.textContent = data.requiresEmailVerification
                                    ? 'Please check your email inbox to confirm your account, then sign in to complete your artist application.'
                                    : 'Account created successfully! Continue to sign in to complete your artist application.';
                            } else {
                                successSubtitle.textContent = data.requiresEmailVerification
                                    ? 'Please check your email inbox to confirm your account, then continue to sign in.'
                                    : 'Your Artreva account is ready. Continue to sign in to access your dashboard.';
                            }
                        }
                        successModal.style.display = 'flex';
                        submitBtn.disabled = false;
                        submitBtn.textContent = 'Create account';
                        continueBtn.onclick = () => {
                            window.location.href = targetSignIn;
                        };
                    } else {
                        window.location.href = targetSignIn;
                    }
                } else {
                    showAuthNotice(data.message || 'Sign up failed. Please try again.');
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Create account';
                }
            } catch (error) {
                console.error('Sign up error:', error);
                showAuthNotice('Unable to connect to server. Please try again.');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Create account';
            }
        });
    }
});
