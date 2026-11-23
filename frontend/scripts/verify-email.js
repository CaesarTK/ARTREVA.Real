// Email Verification JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Email verification page loaded');

    const codeInputs = document.querySelectorAll('.code-input');
    const verifyForm = document.getElementById('verify-form');
    const resendButton = document.getElementById('resend-code');
    const timerElement = document.getElementById('timer');
    const changeEmailButton = document.getElementById('change-email');

    // Auto-focus first input
    codeInputs[0].focus();

    // Handle code input navigation
    codeInputs.forEach((input, index) => {
        // Move to next input on entry
        input.addEventListener('input', (e) => {
            const value = e.target.value;
            
            // Only allow numbers
            if (!/^\d*$/.test(value)) {
                e.target.value = '';
                return;
            }

            if (value.length === 1 && index < codeInputs.length - 1) {
                codeInputs[index + 1].focus();
            }

            // Update border color for filled inputs
            if (value) {
                input.style.borderColor = '#D94F30'; // Orange
            } else {
                input.style.borderColor = '#4A5568'; // Default
            }
        });

        // Handle backspace
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace' && !input.value && index > 0) {
                codeInputs[index - 1].focus();
            }
        });

        // Handle paste
        input.addEventListener('paste', (e) => {
            e.preventDefault();
            const pastedData = e.clipboardData.getData('text').trim();
            
            // Check if pasted data is 6 digits
            if (/^\d{6}$/.test(pastedData)) {
                pastedData.split('').forEach((char, i) => {
                    if (codeInputs[i]) {
                        codeInputs[i].value = char;
                        codeInputs[i].style.borderColor = '#D94F30';
                    }
                });
                codeInputs[5].focus();
            }
        });
    });

    // Form submission
    verifyForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        const code = Array.from(codeInputs).map(input => input.value).join('');
        
        if (code.length !== 6) {
            alert('Please enter the complete 6-digit code');
            return;
        }

        console.log('Verification code submitted:', code);
        
        // TODO: Connect to backend API
        alert('Email verification will be connected to backend');
        // On success, redirect to dashboard
        // window.location.href = 'dashboard.html';
    });

    // Resend code functionality
    let resendTimer = 30;
    let resendInterval;

    function startResendTimer() {
        resendButton.style.pointerEvents = 'none';
        resendButton.style.opacity = '0.5';
        
        resendInterval = setInterval(() => {
            resendTimer--;
            const minutes = Math.floor(resendTimer / 60);
            const seconds = resendTimer % 60;
            timerElement.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
            
            if (resendTimer <= 0) {
                clearInterval(resendInterval);
                resendButton.style.pointerEvents = 'auto';
                resendButton.style.opacity = '1';
                resendTimer = 30;
            }
        }, 1000);
    }

    // Start timer on page load
    startResendTimer();

    resendButton.addEventListener('click', (e) => {
        e.preventDefault();
        
        if (resendTimer === 30) {
            console.log('Resending verification code');
            // TODO: Connect to backend API
            alert('A new code has been sent to your email');
            startResendTimer();
        }
    });

    // Change email functionality
    changeEmailButton.addEventListener('click', (e) => {
        e.preventDefault();
        // TODO: Implement change email flow
        if (confirm('Are you sure you want to change your email address?')) {
            window.location.href = 'signup.html';
        }
    });

    // Display user's email (get from session/localStorage)
    const userEmailElement = document.getElementById('user-email');
    const storedEmail = localStorage.getItem('userEmail') || 'you@example.com';
    userEmailElement.textContent = storedEmail;
});


// Add skip verification button for testing
const skipVerificationBtn = document.createElement('button');
skipVerificationBtn.textContent = 'Skip Verification (For Testing)';
skipVerificationBtn.style.cssText = 'width: 100%; margin-top: 1rem; background: #666; padding: 0.75rem; border: none; border-radius: 8px; color: white; cursor: pointer; font-size: 1rem;';
skipVerificationBtn.addEventListener('click', () => {
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    user.isEmailVerified = true;
    localStorage.setItem('user', JSON.stringify(user));
    alert('Email verification skipped! Redirecting to dashboard...');
    window.location.href = 'client-dashboard.html';
});

if (verifyForm) {
    verifyForm.appendChild(skipVerificationBtn);
}
