// Authentication JavaScript
const API_URL = '/api';

document.addEventListener('DOMContentLoaded', () => {
    console.log('Auth page loaded');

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
            
            const email = document.getElementById('email').value;
            const password = document.getElementById('password').value;
            const submitBtn = signInForm.querySelector('button[type="submit"]');
            
            // Disable button and show loading
            submitBtn.disabled = true;
            submitBtn.textContent = 'Signing in...';

            try {
                const response = await fetch(`${API_URL}/auth/signin`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ email, password })
                });

                const data = await response.json();

                if (data.success) {
                    // Store token and user info
                    if (typeof data.token === 'string' && data.token) {
                        localStorage.setItem('token', data.token);
                    } else {
                        localStorage.removeItem('token');
                    }
                    localStorage.setItem('user', JSON.stringify(data.user));
                    
                    console.log('Sign in successful:', data.user);
                    
                    // Check if email is verified
                    if (!data.user.isEmailVerified) {
                        window.location.href = 'verify-email.html';
                        return;
                    }

                    const redirectParam = new URLSearchParams(window.location.search).get('redirect') || '';
                    if (redirectParam && !redirectParam.startsWith('//') && !/^https?:/i.test(redirectParam)) {
                        window.location.href = redirectParam;
                        return;
                    }
                    
                    // Redirect based on role
                    if (data.user.role === 'artist') {
                        window.location.href = 'artist-profile.html';
                    } else {
                        window.location.href = 'client-dashboard.html';
                    }
                } else {
                    alert(data.message || 'Sign in failed. Please try again.');
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Sign In';
                }
            } catch (error) {
                console.error('Sign in error:', error);
                alert('Unable to connect to server. Please make sure the backend is running.');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign In';
            }
        });
    }

    // Sign Up Form Handler
    const signUpForm = document.getElementById('signup-form');
    if (signUpForm) {
        signUpForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const fullName = document.getElementById('fullname').value;
            const email = document.getElementById('email').value;
            const password = document.getElementById('password').value;
            const confirmPassword = document.getElementById('confirm-password')?.value || password;
            const terms = document.getElementById('terms').checked;
            const submitBtn = signUpForm.querySelector('button[type="submit"]');

            if (!terms) {
                alert('Please agree to the Terms of Service and Privacy Policy');
                return;
            }

            if (password.length < 8) {
                alert('Password must be at least 8 characters long');
                return;
            }

            // Disable button and show loading
            submitBtn.disabled = true;
            submitBtn.textContent = 'Creating account...';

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
                        confirmPassword
                    })
                });

                const data = await response.json();

                if (data.success) {
                    // Store token and user info only if a valid session token was returned
                    if (typeof data.token === 'string' && data.token) {
                        localStorage.setItem('token', data.token);
                        localStorage.setItem('user', JSON.stringify(data.user));
                        window.location.href = 'client-dashboard.html';
                    } else {
                        localStorage.removeItem('token');
                        localStorage.setItem('user', JSON.stringify(data.user || {}));
                        window.location.href = 'signin.html';
                    }
                } else {
                    alert(data.message || 'Sign up failed. Please try again.');
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Sign Up';
                }
            } catch (error) {
                console.error('Sign up error:', error);
                alert('Unable to connect to server. Please try again.');
                submitBtn.disabled = false;
                submitBtn.textContent = 'Sign Up';
            }
        });
    }

    // Password strength indicator
    const passwordInput = document.getElementById('password');
    if (passwordInput && signUpForm) {
        passwordInput.addEventListener('input', () => {
            const strength = calculatePasswordStrength(passwordInput.value);
            // Could add visual feedback here
        });
    }
});

// Helper function to calculate password strength
function calculatePasswordStrength(password) {
    let strength = 0;
    if (password.length >= 8) strength++;
    if (password.match(/[a-z]+/)) strength++;
    if (password.match(/[A-Z]+/)) strength++;
    if (password.match(/[0-9]+/)) strength++;
    if (password.match(/[$@#&!]+/)) strength++;
    return strength;
}
