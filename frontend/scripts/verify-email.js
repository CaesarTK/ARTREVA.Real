// Email Verification JavaScript
const API_URL = '/api';

function getCleanToken() {
    const raw = localStorage.getItem('token');
    return (raw && raw !== 'undefined' && raw !== 'null') ? raw.trim() : '';
}

function safeParseJson(raw, fallback = {}) {
    try {
        return raw ? JSON.parse(raw) : fallback;
    } catch (_err) {
        return fallback;
    }
}

function showVerifyBanner(message, isSuccess = false) {
    const banner = document.getElementById('verify-status-banner');
    if (!banner) return;
    banner.textContent = message;
    banner.style.display = 'block';
    if (isSuccess) {
        banner.style.background = '#D1FAE5';
        banner.style.color = '#065F46';
        banner.style.border = '1px solid #A7F3D0';
    } else {
        banner.style.background = '#FEE2E2';
        banner.style.color = '#991B1B';
        banner.style.border = '1px solid #FCA5A5';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const codeInputs = document.querySelectorAll('.code-input');
    const verifyForm = document.getElementById('verify-form');
    const resendButton = document.getElementById('resend-code');
    const timerElement = document.getElementById('timer');
    const changeEmailButton = document.getElementById('change-email');
    const userEmailElement = document.getElementById('user-email');

    const storedUser = safeParseJson(localStorage.getItem('user'), {});
    const storedEmail = storedUser.email || localStorage.getItem('userEmail') || 'your email';
    if (userEmailElement) {
        userEmailElement.textContent = storedEmail;
    }

    if (codeInputs[0]) {
        codeInputs[0].focus();
    }

    codeInputs.forEach((input, index) => {
        input.addEventListener('input', (e) => {
            const value = e.target.value;
            if (!/^\d*$/.test(value)) {
                e.target.value = '';
                return;
            }
            if (value.length === 1 && index < codeInputs.length - 1) {
                codeInputs[index + 1].focus();
            }
            input.style.borderColor = value ? '#D94F30' : '#4A5568';
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace' && !input.value && index > 0) {
                codeInputs[index - 1].focus();
            }
        });

        input.addEventListener('paste', (e) => {
            e.preventDefault();
            const pastedData = e.clipboardData.getData('text').trim();
            if (/^\d{6}$/.test(pastedData)) {
                pastedData.split('').forEach((char, i) => {
                    if (codeInputs[i]) {
                        codeInputs[i].value = char;
                        codeInputs[i].style.borderColor = '#D94F30';
                    }
                });
                if (codeInputs[5]) codeInputs[5].focus();
            }
        });
    });

    if (verifyForm) {
        verifyForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const code = Array.from(codeInputs).map(input => input.value).join('');
            if (code.length !== 6) {
                showVerifyBanner('Please enter the complete 6-digit verification code.', false);
                return;
            }

            const submitBtn = verifyForm.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Verifying...';
            }

            try {
                const userEmail = (storedUser.email || localStorage.getItem('userEmail') || '').trim();
                const res = await fetch(`${API_URL}/auth/verify-email`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        token: code,
                        ...(userEmail ? { email: userEmail } : {})
                    })
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    showVerifyBanner(data.message || 'Invalid or expired verification code.', false);
                    return;
                }

                const user = safeParseJson(localStorage.getItem('user'), {});
                user.isEmailVerified = true;
                localStorage.setItem('user', JSON.stringify(user));

                showVerifyBanner(data.message || 'Email verified successfully! Redirecting...', true);
                setTimeout(() => {
                    if (user.role === 'artist' && user.hasArtistProfile !== false) {
                        window.location.href = 'artist-profile.html';
                    } else {
                        window.location.href = 'client-dashboard.html';
                    }
                }, 900);
            } catch (_err) {
                showVerifyBanner('Unable to verify email right now. Please try again.', false);
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Verify email';
                }
            }
        });
    }

    let resendTimer = 30;
    let resendInterval = null;

    function startResendTimer() {
        if (!resendButton || !timerElement) return;
        if (resendInterval) clearInterval(resendInterval);
        resendTimer = 30;
        resendButton.style.pointerEvents = 'none';
        resendButton.style.opacity = '0.5';

        resendInterval = setInterval(() => {
            resendTimer--;
            const minutes = Math.floor(resendTimer / 60);
            const seconds = resendTimer % 60;
            timerElement.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

            if (resendTimer <= 0) {
                clearInterval(resendInterval);
                resendInterval = null;
                resendButton.style.pointerEvents = 'auto';
                resendButton.style.opacity = '1';
                timerElement.textContent = '00:00';
            }
        }, 1000);
    }

    startResendTimer();

    if (resendButton) {
        resendButton.addEventListener('click', async (e) => {
            e.preventDefault();
            if (resendInterval) return;

            const token = getCleanToken();
            if (!token) {
                showVerifyBanner('Please sign in again to resend your verification code.', false);
                return;
            }

            try {
                const res = await fetch(`${API_URL}/auth/resend-verification`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.success) {
                    showVerifyBanner(data.message || 'Unable to resend verification code.', false);
                    return;
                }
                showVerifyBanner(data.message || 'A new verification email has been sent.', true);
                startResendTimer();
            } catch (_err) {
                showVerifyBanner('Unable to resend verification email right now.', false);
            }
        });
    }

    if (changeEmailButton) {
        changeEmailButton.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.href = 'signup.html';
        });
    }
});

