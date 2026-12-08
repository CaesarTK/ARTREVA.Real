// Artist Application JavaScript
document.addEventListener('DOMContentLoaded', async () => {
    console.log('Artist application form loaded');

    const rawToken = localStorage.getItem('token');
    const token = (rawToken && rawToken !== 'undefined' && rawToken !== 'null') ? rawToken.trim() : '';
    const user = JSON.parse(localStorage.getItem('user') || '{}');

    // Require user to sign up / sign in first before applying as an artist
    if (!token) {
        localStorage.removeItem('token');
        window.location.replace('signup.html?redirect=artist-application.html');
        return;
    }

    localStorage.removeItem('showArtistApplyPrompt');

    const applicationForm = document.getElementById('artist-application-form');
    const portfolioFilesInput = document.getElementById('portfolioFiles');
    const filePreview = document.getElementById('filePreview');
    const errorBanner = document.getElementById('application-error-banner');
    const accountBar = document.getElementById('applicant-account-bar');
    const accountEmailEl = document.getElementById('applicant-account-email');
    const switchSignupBtn = document.getElementById('switch-signup-btn');
    let uploadedFiles = [];

    const showApplicationError = (msg) => {
        if (!errorBanner) return;
        errorBanner.textContent = msg;
        errorBanner.style.display = 'block';
        errorBanner.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    const hideApplicationError = () => {
        if (errorBanner) {
            errorBanner.style.display = 'none';
            errorBanner.textContent = '';
        }
    };

    if (accountBar && user.email) {
        if (accountEmailEl) accountEmailEl.textContent = user.email;
        accountBar.style.display = 'flex';
    }
    if (switchSignupBtn) {
        switchSignupBtn.addEventListener('click', () => {
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            window.location.href = 'signup.html?redirect=artist-application.html';
        });
    }

    // Prefill signed-in user's name and email
    const nameInput = document.querySelector('input[name="fullLegalName"]');
    const emailInput = document.querySelector('input[name="emailAddress"]');
    if (nameInput && !nameInput.value && user.fullName) nameInput.value = user.fullName;
    if (emailInput && !emailInput.value && user.email) emailInput.value = user.email;

    // Check if user already submitted an application (and validate existing session)
    try {
        const statusRes = await fetch('/api/artists/application', {
            cache: 'no-store',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (statusRes.status === 401 || statusRes.status === 403) {
            const errData = await statusRes.json().catch(() => ({}));
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            if (errData.message) sessionStorage.setItem('authNotice', errData.message);
            window.location.replace('signin.html');
            return;
        }
        if (statusRes.ok) {
            const statusData = await statusRes.json();
            if (statusData.success && statusData.application) {
                const app = statusData.application;
                const introText = document.querySelector('.intro-text');
                const formTitle = document.querySelector('.form-title');
                const successBox = document.getElementById('application-success');
                if (applicationForm) applicationForm.style.display = 'none';
                if (introText) introText.style.display = 'none';
                if (formTitle) formTitle.style.display = 'none';
                if (successBox) {
                    const statusLabel = app.application_status === 'approved'
                        ? (app.artist_activated ? 'Approved & Active' : 'Approved — Check Messages to Accept Update')
                        : app.application_status === 'rejected'
                            ? `Rejected${app.rejection_reason ? `: ${app.rejection_reason}` : ''}`
                            : 'Pending Review (A response will be sent within 48 hours — Artreva)';
                    const ctaHref = app.application_status === 'approved'
                        ? (app.artist_activated ? 'artist-studio.html' : 'messages.html')
                        : 'account.html';
                    const ctaText = app.application_status === 'approved'
                        ? (app.artist_activated ? 'Open Artist Studio' : 'Go to Messages to Accept')
                        : 'View My Account';
                    successBox.innerHTML = `
                        <h3>Application Status: ${statusLabel}</h3>
                        <p class="success-message">Your artist application is tied to your account (${user.email || ''}).</p>
                        <div class="success-actions">
                            <a href="${ctaHref}" class="home-tab-btn">${ctaText}</a>
                            <button type="button" id="status-switch-signup-btn" class="secondary-tab-btn" style="cursor:pointer;">Sign Up New Account</button>
                            <a href="signin.html?redirect=account.html" class="secondary-tab-btn">Go to Login</a>
                        </div>
                    `;
                    successBox.style.display = 'block';
                    const statusSwitchBtn = document.getElementById('status-switch-signup-btn');
                    if (statusSwitchBtn) {
                        statusSwitchBtn.addEventListener('click', () => {
                            localStorage.removeItem('token');
                            localStorage.removeItem('user');
                            window.location.href = 'signup.html?redirect=artist-application.html';
                        });
                    }
                }
                document.documentElement.classList.remove('loading-application');
                return;
            }
        }
    } catch (_err) {}

    document.documentElement.classList.remove('loading-application');

    // File Upload Handling
    if (portfolioFilesInput) {
        portfolioFilesInput.addEventListener('change', (e) => {
            const files = Array.from(e.target.files);
            filePreview.innerHTML = '';
            uploadedFiles = [];

            files.forEach((file) => {
                const fileSize = (file.size / (1024 * 1024)).toFixed(2); // Size in MB
                const fileExt = file.name.split('.').pop().toLowerCase();
                const isImage = ['jpg', 'jpeg', 'png'].includes(fileExt);
                const isVideo = ['mp4', 'mov'].includes(fileExt);

                const previewItem = document.createElement('div');
                previewItem.className = 'file-preview-item';

                // Validate file size
                let isValid = true;
                let errorMsg = '';

                if (isImage && file.size > 2 * 1024 * 1024) {
                    isValid = false;
                    errorMsg = 'Image must be under 2MB';
                    previewItem.classList.add('error');
                } else if (isVideo && file.size > 10 * 1024 * 1024) {
                    isValid = false;
                    errorMsg = 'Video must be under 10MB';
                    previewItem.classList.add('error');
                } else if (!isImage && !isVideo) {
                    isValid = false;
                    errorMsg = 'Invalid file type';
                    previewItem.classList.add('error');
                } else {
                    previewItem.classList.add('success');
                    uploadedFiles.push(file);
                }

                const fileType = isImage ? '📷 Image' : isVideo ? '🎥 Video' : '❌ Invalid';
                
                previewItem.innerHTML = `
                    <strong>${fileType}</strong><br>
                    ${file.name}<br>
                    <span class="file-size">${fileSize} MB</span>
                    ${!isValid ? `<br><strong style="color: #d32f2f;">${errorMsg}</strong>` : ''}
                `;

                filePreview.appendChild(previewItem);
            });

            // Update the input to only include valid files
            const dataTransfer = new DataTransfer();
            uploadedFiles.forEach(file => dataTransfer.items.add(file));
            portfolioFilesInput.files = dataTransfer.files;

            console.log(`Valid files uploaded: ${uploadedFiles.length}/${files.length}`);
        });
    }

    // Form submission
    applicationForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        hideApplicationError();

        // Validate all required checkboxes in declarations
        const declarations = [
            'declaration1', 'declaration2', 'declaration3', 'declaration4',
            'declaration5', 'declaration6', 'declaration7', 'declaration8'
        ];

        for (const decId of declarations) {
            const checkbox = document.querySelector(`input[name="${decId}"]`);
            if (checkbox && !checkbox.checked) {
                showApplicationError('Please tick all declaration boxes to proceed.');
                checkbox.focus();
                return;
            }
        }

        // Validate age (must be 18 or older)
        const dobInput = document.querySelector('input[name="dateOfBirth"]');
        if (dobInput && dobInput.value) {
            const dob = new Date(dobInput.value);
            const today = new Date();
            const age = today.getFullYear() - dob.getFullYear();
            const monthDiff = today.getMonth() - dob.getMonth();
            
            if (age < 18 || (age === 18 && monthDiff < 0)) {
                showApplicationError('You must be at least 18 years old to apply.');
                return;
            }
        }

        // Collect form data
        const formData = new FormData(applicationForm);
        const submitBtn = applicationForm.querySelector('button[type="submit"]');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = 'Submitting...';
        }

        try {
            const currentToken = localStorage.getItem('token');
            const headers = {};
            if (currentToken) {
                headers['Authorization'] = `Bearer ${currentToken}`;
            }

            const response = await fetch('/api/artists/apply', {
                method: 'POST',
                headers,
                body: formData
            });
            const data = await response.json();

            if (!response.ok || !data.success) {
                showApplicationError(data.message || 'Unable to submit application. Please check your details.');
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Submit Application';
                }
                return;
            }

            const introText = document.querySelector('.intro-text');
            const formTitle = document.querySelector('.form-title');
            const successBox = document.getElementById('application-success');
            const sentModal = document.getElementById('application-sent-modal');
            const closeSentModalBtn = document.getElementById('close-sent-modal');

            applicationForm.style.display = 'none';
            if (accountBar) accountBar.style.display = 'none';
            if (introText) introText.style.display = 'none';
            if (formTitle) formTitle.style.display = 'none';
            if (successBox) {
                successBox.style.display = 'block';
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
            if (sentModal) {
                sentModal.style.display = 'flex';
                const hideModal = () => {
                    sentModal.style.display = 'none';
                };
                if (closeSentModalBtn) {
                    closeSentModalBtn.onclick = hideModal;
                }
                sentModal.onclick = (evt) => {
                    if (evt.target === sentModal) hideModal();
                };
            }
        } catch (error) {
            console.error('Artist application submit error:', error);
            showApplicationError('Unable to connect to server. Please try again.');
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = 'Submit Application';
            }
        }
    });

    // Auto-format phone number
    const phoneInput = document.querySelector('input[name="phoneNumber"]');
    if (phoneInput) {
        phoneInput.addEventListener('input', (e) => {
            let value = e.target.value.replace(/\D/g, '');
            
            // Format as +234 XXX XXX XXXX
            if (value.startsWith('234')) {
                value = value.slice(3);
            } else if (value.startsWith('0')) {
                value = value.slice(1);
            }
            
            if (value.length > 0) {
                e.target.value = '+234 ' + value.match(/.{1,3}/g)?.join(' ') || value;
            }
        });
    }

    // Set today's date as default for signature date
    const signatureDateInput = document.querySelector('input[name="signatureDate"]');
    if (signatureDateInput) {
        const today = new Date().toISOString().split('T')[0];
        signatureDateInput.value = today;
    }

    // Validate date of birth (must be 18+)
    const dobInput = document.querySelector('input[name="dateOfBirth"]');
    if (dobInput) {
        // Set max date to 18 years ago
        const maxDate = new Date();
        maxDate.setFullYear(maxDate.getFullYear() - 18);
        dobInput.max = maxDate.toISOString().split('T')[0];
    }
});
