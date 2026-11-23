# 🔗 Connecting Frontend to Backend

This guide shows you how to update your frontend JavaScript files to communicate with the backend API.

## Backend API Base URL

```javascript
const API_URL = 'http://localhost:5000/api';
```

---

## 📝 Authentication Flows

### 1. Sign Up (Register New User)

**File**: `frontend/scripts/auth.js` (for signup.html)

```javascript
const API_URL = 'http://localhost:5000/api';

async function handleSignup(event) {
    event.preventDefault();
    
    const fullName = document.getElementById('fullName').value;
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const confirmPassword = document.getElementById('confirmPassword').value;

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
            // Store the JWT token
            localStorage.setItem('token', data.token);
            localStorage.setItem('user', JSON.stringify(data.user));
            
            // Redirect to verify email page
            window.location.href = 'verify-email.html';
        } else {
            // Show error message
            alert(data.message);
        }
    } catch (error) {
        console.error('Signup error:', error);
        alert('An error occurred during signup. Please try again.');
    }
}

// Attach to form
document.getElementById('signupForm').addEventListener('submit', handleSignup);
```

### 2. Sign In (Login)

**File**: `frontend/scripts/auth.js` (for signin.html)

```javascript
const API_URL = 'http://localhost:5000/api';

async function handleSignin(event) {
    event.preventDefault();
    
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;

    try {
        const response = await fetch(`${API_URL}/auth/signin`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                email,
                password
            })
        });

        const data = await response.json();

        if (data.success) {
            // Store the JWT token and user info
            localStorage.setItem('token', data.token);
            localStorage.setItem('user', JSON.stringify(data.user));
            
            // Check if email is verified
            if (!data.user.isEmailVerified) {
                window.location.href = 'verify-email.html';
                return;
            }
            
            // Redirect based on role
            if (data.user.role === 'artist') {
                window.location.href = 'artist-profile.html';
            } else {
                window.location.href = 'client-dashboard.html';
            }
        } else {
            alert(data.message);
        }
    } catch (error) {
        console.error('Signin error:', error);
        alert('An error occurred during signin. Please try again.');
    }
}

// Attach to form
document.getElementById('signinForm').addEventListener('submit', handleSignin);
```

### 3. Email Verification

**File**: `frontend/scripts/verify-email.js`

```javascript
const API_URL = 'http://localhost:5000/api';

async function verifyEmail(event) {
    event.preventDefault();
    
    const token = document.getElementById('verificationCode').value;

    try {
        const response = await fetch(`${API_URL}/auth/verify-email`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ token })
        });

        const data = await response.json();

        if (data.success) {
            alert('Email verified successfully!');
            
            // Update user data
            const user = JSON.parse(localStorage.getItem('user'));
            user.isEmailVerified = true;
            localStorage.setItem('user', JSON.stringify(user));
            
            // Redirect to dashboard
            window.location.href = 'client-dashboard.html';
        } else {
            alert(data.message);
        }
    } catch (error) {
        console.error('Verification error:', error);
        alert('An error occurred. Please try again.');
    }
}

async function resendVerification() {
    const token = localStorage.getItem('token');
    
    try {
        const response = await fetch(`${API_URL}/auth/resend-verification`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await response.json();
        alert(data.message);
    } catch (error) {
        console.error('Resend error:', error);
        alert('An error occurred. Please try again.');
    }
}
```

---

## 🎨 Artist Application

**File**: `frontend/scripts/artist-application.js`

```javascript
const API_URL = 'http://localhost:5000/api';

async function submitArtistApplication(event) {
    event.preventDefault();
    
    const token = localStorage.getItem('token');
    
    if (!token) {
        alert('Please sign in first');
        window.location.href = 'signin.html';
        return;
    }

    // Create FormData for file upload
    const formData = new FormData();
    
    // Add text fields
    formData.append('phoneNumber', document.getElementById('phoneNumber').value);
    formData.append('state', document.getElementById('state').value);
    formData.append('address', document.getElementById('address').value);
    formData.append('yearsOfExperience', document.getElementById('yearsOfExperience').value);
    formData.append('completedOrders', document.getElementById('completedOrders').value);
    formData.append('bankName', document.getElementById('bankName').value);
    formData.append('accountNumber', document.getElementById('accountNumber').value);
    formData.append('accountName', document.getElementById('accountName').value);
    formData.append('signature', document.getElementById('signature').value);
    
    // Add portfolio images
    const imageFiles = document.getElementById('portfolioImages').files;
    for (let i = 0; i < imageFiles.length; i++) {
        formData.append('portfolioImages', imageFiles[i]);
    }
    
    // Add portfolio videos (if any)
    const videoFiles = document.getElementById('portfolioVideos').files;
    for (let i = 0; i < videoFiles.length; i++) {
        formData.append('portfolioVideos', videoFiles[i]);
    }

    try {
        const response = await fetch(`${API_URL}/artists/apply`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
                // Don't set Content-Type for FormData - browser will set it with boundary
            },
            body: formData
        });

        const data = await response.json();

        if (data.success) {
            alert('Application submitted successfully! We will review it and get back to you soon.');
            window.location.href = 'client-dashboard.html';
        } else {
            alert(data.message);
        }
    } catch (error) {
        console.error('Application error:', error);
        alert('An error occurred. Please try again.');
    }
}

// Add file validation
document.getElementById('portfolioImages').addEventListener('change', function(e) {
    const files = e.target.files;
    const maxSize = 2 * 1024 * 1024; // 2MB
    
    for (let file of files) {
        if (file.size > maxSize) {
            alert(`${file.name} is too large. Maximum size is 2MB per image.`);
            e.target.value = '';
            return;
        }
    }
});

document.getElementById('portfolioVideos').addEventListener('change', function(e) {
    const files = e.target.files;
    const maxSize = 10 * 1024 * 1024; // 10MB
    
    for (let file of files) {
        if (file.size > maxSize) {
            alert(`${file.name} is too large. Maximum size is 10MB per video.`);
            e.target.value = '';
            return;
        }
    }
});
```

---

## 👨‍💼 Admin Authentication

**File**: `frontend/scripts/admin-auth.js`

```javascript
const API_URL = 'http://localhost:5000/api';

async function handleAdminSignin(event) {
    event.preventDefault();
    
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;

    try {
        const response = await fetch(`${API_URL}/admin/auth/signin`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                email,
                password
            })
        });

        const data = await response.json();

        if (data.success) {
            // Store admin token and info
            localStorage.setItem('adminToken', data.token);
            localStorage.setItem('admin', JSON.stringify(data.admin));
            
            // Redirect to admin dashboard
            window.location.href = 'admin-dashboard.html';
        } else {
            alert(data.message);
        }
    } catch (error) {
        console.error('Admin signin error:', error);
        alert('An error occurred during signin. Please try again.');
    }
}

// Attach to form
document.getElementById('adminSigninForm').addEventListener('submit', handleAdminSignin);
```

---

## 🛡️ Protected Pages

Add this to pages that require authentication:

```javascript
// Check if user is authenticated
function checkAuth() {
    const token = localStorage.getItem('token');
    const user = localStorage.getItem('user');
    
    if (!token || !user) {
        // Redirect to signin
        window.location.href = 'signin.html';
        return null;
    }
    
    return {
        token,
        user: JSON.parse(user)
    };
}

// Check if admin is authenticated
function checkAdminAuth() {
    const token = localStorage.getItem('adminToken');
    const admin = localStorage.getItem('admin');
    
    if (!token || !admin) {
        // Redirect to admin signin
        window.location.href = 'admin-signin.html';
        return null;
    }
    
    return {
        token,
        admin: JSON.parse(admin)
    };
}

// Call on page load
const auth = checkAuth(); // or checkAdminAuth() for admin pages
```

---

## 📊 Fetching Data (GET requests)

### Get Current User Profile

```javascript
async function getCurrentUser() {
    const token = localStorage.getItem('token');
    
    try {
        const response = await fetch(`${API_URL}/auth/me`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            return data.user;
        } else {
            console.error('Error:', data.message);
            return null;
        }
    } catch (error) {
        console.error('Fetch error:', error);
        return null;
    }
}
```

### Get All Artists

```javascript
async function getAllArtists() {
    try {
        const response = await fetch(`${API_URL}/artists?page=1&limit=12`);
        const data = await response.json();

        if (data.success) {
            return data.artists;
        } else {
            console.error('Error:', data.message);
            return [];
        }
    } catch (error) {
        console.error('Fetch error:', error);
        return [];
    }
}
```

### Get Artist Application Status

```javascript
async function getApplicationStatus() {
    const token = localStorage.getItem('token');
    
    try {
        const response = await fetch(`${API_URL}/artists/application`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            return data.application;
        } else {
            return null; // No application found
        }
    } catch (error) {
        console.error('Fetch error:', error);
        return null;
    }
}
```

---

## 🔐 Admin API Calls

### Get Dashboard Statistics

```javascript
async function getDashboardStats() {
    const token = localStorage.getItem('adminToken');
    
    try {
        const response = await fetch(`${API_URL}/admin/stats`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            return data.stats;
        } else {
            console.error('Error:', data.message);
            return null;
        }
    } catch (error) {
        console.error('Fetch error:', error);
        return null;
    }
}
```

### Get Artist Applications

```javascript
async function getArtistApplications(status = 'pending') {
    const token = localStorage.getItem('adminToken');
    
    try {
        const response = await fetch(`${API_URL}/admin/artists/applications?status=${status}`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            return data.applications;
        } else {
            console.error('Error:', data.message);
            return [];
        }
    } catch (error) {
        console.error('Fetch error:', error);
        return [];
    }
}
```

### Approve Artist Application

```javascript
async function approveArtist(applicationId) {
    const token = localStorage.getItem('adminToken');
    
    try {
        const response = await fetch(`${API_URL}/admin/artists/applications/${applicationId}/approve`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        const data = await response.json();

        if (data.success) {
            alert('Artist approved successfully!');
            return true;
        } else {
            alert(data.message);
            return false;
        }
    } catch (error) {
        console.error('Approve error:', error);
        alert('An error occurred. Please try again.');
        return false;
    }
}
```

### Reject Artist Application

```javascript
async function rejectArtist(applicationId, reason) {
    const token = localStorage.getItem('adminToken');
    
    try {
        const response = await fetch(`${API_URL}/admin/artists/applications/${applicationId}/reject`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ reason })
        });

        const data = await response.json();

        if (data.success) {
            alert('Artist application rejected.');
            return true;
        } else {
            alert(data.message);
            return false;
        }
    } catch (error) {
        console.error('Reject error:', error);
        alert('An error occurred. Please try again.');
        return false;
    }
}
```

---

## 🚪 Logout Function

```javascript
function logout() {
    // Clear all stored data
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    
    // Redirect to landing page
    window.location.href = '../pages/index.html';
}

function adminLogout() {
    // Clear admin data
    localStorage.removeItem('adminToken');
    localStorage.removeItem('admin');
    
    // Redirect to admin signin
    window.location.href = 'admin-signin.html';
}
```

---

## ⚠️ Error Handling

Always handle errors gracefully:

```javascript
async function apiCall() {
    try {
        const response = await fetch(url, options);
        const data = await response.json();

        // Check HTTP status
        if (!response.ok) {
            throw new Error(data.message || 'Request failed');
        }

        // Check API success flag
        if (!data.success) {
            throw new Error(data.message || 'Operation failed');
        }

        return data;
    } catch (error) {
        console.error('API Error:', error);
        
        // Handle different error types
        if (error.message.includes('token')) {
            // Token expired or invalid
            alert('Your session has expired. Please sign in again.');
            localStorage.clear();
            window.location.href = 'signin.html';
        } else {
            // Other errors
            alert(error.message || 'An error occurred. Please try again.');
        }
        
        return null;
    }
}
```

---

## 📝 Quick Integration Checklist

1. ✅ Add `const API_URL = 'http://localhost:5000/api';` to each script file
2. ✅ Update signup form to call `/api/auth/signup`
3. ✅ Update signin form to call `/api/auth/signin`
4. ✅ Store JWT token in localStorage on successful auth
5. ✅ Add token to Authorization header for protected routes
6. ✅ Add authentication checks to protected pages
7. ✅ Update artist application form to use FormData
8. ✅ Update admin signin to call `/api/admin/auth/signin`
9. ✅ Add logout functionality to clear localStorage
10. ✅ Test all flows end-to-end!

---

## 🎯 Next Steps

1. Update your frontend JavaScript files with the code above
2. Test signup → signin → dashboard flow
3. Test artist application submission
4. Test admin login and approval flow
5. Add loading spinners and better UX
6. Add form validation feedback
7. Add success/error toast notifications

---

**The backend is ready and waiting for your frontend to connect!** 🚀
