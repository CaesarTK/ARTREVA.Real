// Artist Application JavaScript
document.addEventListener('DOMContentLoaded', () => {
    console.log('Artist application form loaded');

    const applicationForm = document.getElementById('artist-application-form');
    const portfolioFilesInput = document.getElementById('portfolioFiles');
    const filePreview = document.getElementById('filePreview');
    let uploadedFiles = [];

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

        // Validate portfolio confirms
        const portfolioConfirms = ['portfolioConfirm1', 'portfolioConfirm2', 'portfolioConfirm3'];
        for (const confId of portfolioConfirms) {
            const checkbox = document.querySelector(`input[name="${confId}"]`);
            if (checkbox && !checkbox.checked) {
                alert('Please confirm all portfolio requirements.');
                checkbox.focus();
                return;
            }
        }

        // Validate file uploads
        if (uploadedFiles.length < 6) {
            alert('Please upload at least 6 portfolio files (images or videos) to meet the minimum requirement.');
            portfolioFilesInput.focus();
            return;
        }

        // Check if at least some files are images (portfolio works)
        const imageCount = uploadedFiles.filter(file => {
            const ext = file.name.split('.').pop().toLowerCase();
            return ['jpg', 'jpeg', 'png'].includes(ext);
        }).length;

        if (imageCount < 6) {
            alert('Please upload at least 6 portfolio images.');
            portfolioFilesInput.focus();
            return;
        }

        // Check at least 2 files are videos (process proof)
        const videoCount = uploadedFiles.filter(file => {
            const ext = file.name.split('.').pop().toLowerCase();
            return ['mp4', 'mov'].includes(ext);
        }).length;

        if (videoCount < 2 && uploadedFiles.length < 8) {
            const confirmProceed = confirm('We recommend uploading at least 2 process proof videos. Do you want to proceed anyway?');
            if (!confirmProceed) {
                portfolioFilesInput.focus();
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
                alert('You must be at least 18 years old to apply.');
                return;
            }
        }

        // Collect form data
        const formData = new FormData(applicationForm);

        console.log('Artist application submitted');
        console.log('Applicant email:', formData.get('emailAddress'));
        console.log('Artist name:', formData.get('artistName'));

        // TODO: Send to backend API
        alert('Thank you for applying to Artreva!\n\nWe will review your application and reply within 2 working days via email.');
        
        // Redirect to landing page
        setTimeout(() => {
            window.location.href = 'index.html';
        }, 2000);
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
