// Artist Application JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Artist application form loaded');

    const applicationForm = document.getElementById('artist-application-form');
    const portfolioFilesInput = document.getElementById('portfolioFiles');
    const filePreview = document.getElementById('filePreview');
    const profileImgInput = document.getElementById('profileImage');
    const selectedAvatarInput = document.getElementById('selectedAvatar');
    const avatarPreviewEl = document.getElementById('application-avatar-preview');
    const suggestedBtns = document.querySelectorAll('#app-suggested-avatars .app-avatar-choice');
    let uploadedFiles = [];

    // Optional Profile Image & Suggested Avatars Handling
    if (suggestedBtns.length > 0 && selectedAvatarInput && avatarPreviewEl) {
        suggestedBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const avatarPath = btn.getAttribute('data-avatar') || '';
                if (profileImgInput) profileImgInput.value = '';
                selectedAvatarInput.value = avatarPath;
                suggestedBtns.forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                avatarPreviewEl.innerHTML = `<img src="${avatarPath}" alt="Selected avatar">`;
            });
        });
    }

    if (profileImgInput && avatarPreviewEl) {
        profileImgInput.addEventListener('change', (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (selectedAvatarInput) selectedAvatarInput.value = '';
            suggestedBtns.forEach(b => b.classList.remove('selected'));
            const reader = new FileReader();
            reader.onload = (ev) => {
                avatarPreviewEl.innerHTML = `<img src="${ev.target.result}" alt="Profile preview">`;
            };
            reader.readAsDataURL(file);
        });
    }

    // Profile Image Preview & Validation
    const profileImageInput = document.getElementById('profileImageInput');
    const profileImagePreview = document.getElementById('profileImagePreview');
    if (profileImageInput && profileImagePreview) {
        profileImageInput.addEventListener('change', (e) => {
            hideApplicationError();
            const file = e.target.files?.[0];
            if (!file) {
                profileImagePreview.innerHTML = '<span>Photo</span>';
                return;
            }
            const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
            if (!allowedTypes.includes(file.type)) {
                showApplicationError('Profile image must be a JPEG, PNG, WEBP, or GIF image.');
                profileImageInput.value = '';
                profileImagePreview.innerHTML = '<span>Photo</span>';
                return;
            }
            if (file.size > 2 * 1024 * 1024) {
                showApplicationError('Profile image must be under 2MB.');
                profileImageInput.value = '';
                profileImagePreview.innerHTML = '<span>Photo</span>';
                return;
            }
            const objectUrl = URL.createObjectURL(file);
            profileImagePreview.innerHTML = `<img src="${objectUrl}" alt="Profile preview" style="width:100%;height:100%;object-fit:cover;display:block;">`;
        });
    }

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

        // Validate all required checkboxes in declarations
        const declarations = [
            'declaration1', 'declaration2', 'declaration3', 'declaration4',
            'declaration5', 'declaration6', 'declaration7', 'declaration8'
        ];

        for (const decId of declarations) {
            const checkbox = document.querySelector(`input[name="${decId}"]`);
            if (checkbox && !checkbox.checked) {
                alert('Please tick all declaration boxes to proceed.');
                checkbox.focus();
                return;
            }
        }

        // Portfolio files, process proof, and profile links are optional during testing

        // Validate age (must be 18 or older)
        const dobInput = document.querySelector('input[name="dateOfBirth"]');
        if (dobInput && dobInput.value) {
            const dob = new Date(dobInput.value);
            const today = new Date();
            const age = today.getFullYear() - dob.getFullYear();
            const monthDiff = today.getMonth() - dob.getMonth();
            
            if (age < 18 || (age === 18 && monthDiff < 0)) {
                alert('You must be at least 18 years old to apply.');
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
            const token = localStorage.getItem('token');
            const headers = {};
            if (token) {
                headers['Authorization'] = `Bearer ${token}`;
            }

            const response = await fetch('/api/artists/apply', {
                method: 'POST',
                headers,
                body: formData
            });
            const data = await response.json();

            if (!response.ok || !data.success) {
                alert(data.message || 'Unable to submit application. Please check your details.');
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Submit Application';
                }
                return;
            }

            const introText = document.querySelector('.intro-text');
            const formTitle = document.querySelector('.form-title');
            const successBox = document.getElementById('application-success');

            applicationForm.style.display = 'none';
            if (introText) introText.style.display = 'none';
            if (formTitle) formTitle.style.display = 'none';
            if (successBox) {
                successBox.style.display = 'block';
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        } catch (error) {
            console.error('Artist application submit error:', error);
            alert('Unable to connect to server. Please try again.');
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
