# 🚀 Artreva Quick Start Guide

## Getting Started

### Testing the Frontend (Now)

1. **Navigate to the test page**:
   ```
   Open: frontend/pages/test-navigation.html
   ```
   This page has links to all completed pages.

2. **Or start from the landing page**:
   ```
   Open: frontend/pages/index.html
   ```

### Page Flow Examples

#### For Clients (Testing Commission Flow):
```
index.html 
  → Click "Sign in" → signin.html
  → Click "Create account" → signup.html
  → Automatic redirect → verify-email.html
  → After verification → client-dashboard.html
  → Click on artist → artist-profile.html
  → Click "Request commission" → request-commission.html
```

#### For Artists (Testing Application Flow):
```
index.html
  → Scroll to "Are you an artist?" section
  → Click "Apply as an artist" → artist-application.html
  → Fill form and submit
  → Wait for admin email approval (not functional yet)
```

#### For Admin:
```
Go directly to: admin-signin.html
  → Sign in with admin credentials
  → Redirects to admin dashboard (to be built in Phase 3)
```

---

## 📁 File Organization

### Need to update a page?

**Landing Page**:
- HTML: `frontend/pages/index.html`
- CSS: `frontend/styles/index.css`
- JS: `frontend/scripts/index.js`

**Authentication Pages** (sign in, sign up, verify email):
- HTML: `frontend/pages/signin.html`, `signup.html`, `verify-email.html`
- CSS: `frontend/styles/auth.css`
- JS: `frontend/scripts/auth.js`, `verify-email.js`

**Client Pages** (dashboard, profile, commission):
- HTML: `frontend/pages/client-dashboard.html`, `artist-profile.html`, `request-commission.html`
- CSS: `frontend/styles/dashboard.css`
- JS: `frontend/scripts/client-dashboard.js`, `artist-profile.js`, `commission.js`

**Artist Application**:
- HTML: `frontend/pages/artist-application.html`
- CSS: `frontend/styles/auth.css` (reuses auth styles)
- JS: `frontend/scripts/artist-application.js`

**Admin Pages**:
- HTML: `frontend/pages/admin-signin.html`
- CSS: `frontend/styles/admin.css`
- JS: `frontend/scripts/admin-auth.js`

---

## 🎨 Customizing Colors

All colors are defined as CSS variables in each stylesheet. Look for:

```css
:root {
    --navy: #2B2D42;
    --cream: #F5E6D3;
    --orange: #D94F30;
    --yellow: #F4C430;
    /* etc. */
}
```

Change these values to update colors across entire pages.

---

## ✅ What Works Now (Frontend Only)

- ✅ All navigation between pages
- ✅ Form validation (required fields, email format, etc.)
- ✅ Password visibility toggles
- ✅ File upload previews
- ✅ Filter tabs switching
- ✅ Search input (UI only, no filtering yet)
- ✅ Code input auto-advance
- ✅ Payment calculation (30% deposit)
- ✅ Responsive mobile design
- ✅ Hover effects and animations

## ❌ What Doesn't Work Yet (Needs Backend)

- ❌ Actual user registration
- ❌ Actual login
- ❌ Email sending
- ❌ Database storage
- ❌ File uploads to server
- ❌ Loading real artist data
- ❌ Submitting real commissions
- ❌ Admin functionality

---

## 🧪 Testing Checklist

### Landing Page
- [ ] Navigation links work
- [ ] "Request a commission" button goes somewhere
- [ ] "Join as an artist" button leads to application
- [ ] Footer links are visible

### Authentication
- [ ] Sign in form accepts input
- [ ] Password toggle works
- [ ] Sign up form validates password length
- [ ] Verification code inputs auto-advance
- [ ] Resend timer counts down

### Client Dashboard
- [ ] Filter tabs change active state
- [ ] Search bar accepts input
- [ ] Empty state message shows
- [ ] Bottom navigation is visible

### Artist Profile
- [ ] Back button works
- [ ] Portfolio images display
- [ ] "Request commission" button works

### Commission Form
- [ ] File upload shows preview
- [ ] Size dropdown works
- [ ] Budget input accepted
- [ ] Date picker opens
- [ ] Payment breakdown calculates

### Artist Application
- [ ] All form fields validate
- [ ] File upload requires 3-5 files
- [ ] Phone number formats automatically
- [ ] Submit shows success message

### Admin Sign In
- [ ] Different design from user auth
- [ ] Email validates @artreva.com domain
- [ ] Remember device checkbox persists

---

## 🔧 Common Customizations

### Change a Button Color
Find in relevant CSS file:
```css
.btn-primary {
    background-color: var(--orange); /* Change this */
}
```

### Update Navigation Links
Edit in HTML files:
```html
<nav class="navbar">
    <a href="#your-section">Your Link</a>
</nav>
```

### Add a New Form Field
1. Add HTML input in the form
2. Add styling to match existing inputs
3. Update JavaScript to collect the value
4. Will connect to backend later

### Change Empty State Message
Find in HTML or JavaScript:
```html
<div class="empty-state">
    <p>Your custom message here</p>
</div>
```

---

## 📞 Need Help?

- **Design not matching**: Check image files in `artreva ,landingpage.../` folder
- **JavaScript error**: Open browser console (F12) to see error details
- **Styling broken**: Make sure CSS file is linked correctly in HTML
- **Form not working**: Remember - backend not connected yet, forms show alerts only

---

## ⏭️ Next: Building the Backend

When ready for Phase 2:
1. Set up Node.js project in `backend/` folder
2. Install dependencies (express, supabase, etc.)
3. Create database schemas
4. Build API endpoints
5. Connect frontend forms to APIs

---

## 📚 Documentation

- **Frontend Overview**: `frontend/README.md`
- **Project Structure**: `PROJECT_STRUCTURE.md`
- **Full Summary**: See the Phase 1 Complete artifact

---

**You're all set to test the frontend! Open `frontend/pages/test-navigation.html` to begin.** 🎨✨
