# 🧪 Artreva Testing Guide

## ✅ System Status
- ✅ Backend: Node.js + Express + Supabase
- ✅ Frontend: 17 pages (HTML/CSS/JavaScript)
- ✅ Database: Supabase PostgreSQL
- ✅ Admin Portal: 8 pages including new Users page
- ✅ Authentication: User & Admin auth systems

---

## 🚀 Getting Started

### 1. Start Backend Server
```bash
cd backend
npm run dev
```
**Expected:** Server running on http://localhost:5000

### 2. Open Frontend
Open any page in browser:
- Landing: `frontend/pages/index.html`
- Signup: `frontend/pages/signup.html`
- Signin: `frontend/pages/signin.html`
- Admin: `frontend/pages/admin-signin.html`

---

## 🧪 Testing Scenarios

### Test 1: New User Registration
**Goal:** Create a new client account

1. Open `frontend/pages/signup.html`
2. Fill out form:
   - Full Name: Test User
   - Email: testuser@example.com
   - Phone: 08012345678
   - Password: Test@123
3. Click "Create Account"
4. **Expected Results:**
   - ✅ Redirect to `dashboard.html`
   - ✅ User sees welcome message
   - ✅ Navigation shows: Explore, Orders, Messages, Account

**Troubleshooting:**
- If stuck on signup page → Check browser console (F12) for errors
- If "Invalid email or password" → Email might be in use
- If rate limit error → Wait 5 minutes, or use different email

---

### Test 2: User Sign In
**Goal:** Login with existing account

1. Open `frontend/pages/signin.html`
2. Enter credentials from Test 1
3. Click "Sign In"
4. **Expected Results:**
   - ✅ Redirect to `dashboard.html`
   - ✅ User profile data loaded
   - ✅ Can navigate between pages

---

### Test 3: Artist Application
**Goal:** Apply to become an artist

1. Sign in as regular user
2. Go to `artist-application.html`
3. Fill out complete form:
   - Artist Name: Test Artist
   - Bio: Sample bio text
   - State: Lagos
   - Bank: Access Bank
   - Account Number: 0123456789
   - Account Name: Test Artist
   - Upload sample artwork (JPG/PNG)
4. Submit application
5. **Expected Results:**
   - ✅ File uploaded to Supabase storage
   - ✅ Success message shown
   - ✅ Application stored in database

---

### Test 4: Admin Login (NEW)
**Goal:** Access admin portal

**Admin Credentials:**
- Email: `wisdomkaisar893@gmail.com`
- Password: `Admin@123`

1. Open `frontend/pages/admin-signin.html`
2. Enter admin credentials
3. Click "Sign In"
4. **Expected Results:**
   - ✅ Redirect to `admin-dashboard.html`
   - ✅ See statistics and charts
   - ✅ Sidebar navigation visible

**Note:** If you get "rate limit exceeded", wait 5 minutes or reset password in Supabase dashboard.

---

### Test 5: Admin View All Users (NEW ⭐)
**Goal:** View all registered users (clients + artists)

1. Sign in as admin
2. Click "Users" in sidebar (or navigate to `admin-users.html`)
3. **Expected Results:**
   - ✅ Stats show:
     - Total Users (all registered users)
     - Active Users (currently all users)
     - Artists (users with artist role)
     - New Users This Month
   - ✅ Table shows all users with:
     - Avatar + Name
     - Email address
     - Role badge (Client/Artist)
     - Status (Active)
     - Join date
     - Action buttons

4. **Test Filtering:**
   - Click "All Users" → Shows everyone
   - Click "Clients" → Shows only client role users
   - Click "Artists" → Shows only artist role users

5. **Test Search:**
   - Type name in search box → Filters by name
   - Type email in search box → Filters by email

6. **Test Actions:**
   - Click eye icon → View user details (coming soon alert)
   - Click toggle icon → Toggle user status (prompts confirmation)

---

### Test 6: Admin View Artist Applications
**Goal:** Review artist applications

1. Sign in as admin
2. Click "Artists" in sidebar
3. **Expected Results:**
   - ✅ See pending applications
   - ✅ Can view application details
   - ✅ Can approve/reject applications

---

## 🔧 Common Issues & Solutions

### Issue: "Email rate limit exceeded"
**Solution:** 
- Wait 5 minutes
- OR go to Supabase Dashboard → Authentication → Settings → Rate Limits → Temporarily disable
- OR use a different email address

### Issue: Sign in redirects back to sign in page
**Solution:**
- Open browser console (F12)
- Look for error messages
- Check if backend is running (should see in terminal: "Server running on port 5000")
- Verify credentials are correct

### Issue: Backend not connecting to Supabase
**Solution:**
- Check `.env` file has correct keys:
  ```
  SUPABASE_URL=your_project_url
  SUPABASE_ANON_KEY=your_anon_key
  SUPABASE_SERVICE_KEY=your_service_role_key
  ```
- Restart backend server

### Issue: Admin page shows "No users found"
**Solution:**
- Create some test users first (Test 1)
- Check browser console for API errors
- Verify admin token is valid (stored in localStorage)

### Issue: File upload fails
**Solution:**
- Check file size (max 5MB recommended)
- Verify file type (JPG, PNG, WebP)
- Check Supabase storage buckets exist (`portfolios`, `profiles`)
- Verify bucket policies allow uploads

---

## 📊 Backend API Endpoints

### User Authentication
- `POST /api/auth/signup` - Create new user account
- `POST /api/auth/signin` - User login
- `GET /api/auth/verify` - Verify JWT token

### Admin Authentication  
- `POST /api/admin/signin` - Admin login
- `GET /api/admin/verify` - Verify admin JWT token

### Artist Applications
- `POST /api/artists/apply` - Submit artist application
- `GET /api/artists/:id` - Get artist profile
- `PUT /api/artists/:id` - Update artist profile

### Admin - Artists
- `GET /api/admin/artists/applications` - List all applications
- `GET /api/admin/artists/applications/:id` - Get single application
- `PUT /api/admin/artists/applications/:id/approve` - Approve application
- `PUT /api/admin/artists/applications/:id/reject` - Reject application

### Admin - Users (NEW ⭐)
- `GET /api/admin/users` - Get all users (clients + artists)
  - Query params: `?role=client` or `?role=artist` for filtering
  - Query params: `?page=1&limit=20` for pagination
- `PUT /api/admin/users/:id/toggle-status` - Toggle user active status

---

## 🎯 Success Criteria Checklist

### User Flow
- [ ] New users can sign up successfully
- [ ] Users can sign in with correct credentials
- [ ] Users can view dashboard after login
- [ ] Users can navigate between pages (Explore, Orders, Messages, Account)
- [ ] Users can apply to become artists
- [ ] File uploads work correctly

### Admin Flow
- [ ] Admin can sign in with credentials
- [ ] Admin dashboard loads with statistics
- [ ] Admin can view all artist applications
- [ ] Admin can approve/reject applications
- [ ] **Admin can view all registered users (NEW ⭐)**
- [ ] **Admin can filter users by role (NEW ⭐)**
- [ ] **Admin can search users by name/email (NEW ⭐)**
- [ ] Admin can navigate all portal pages

### Technical
- [ ] Backend server starts without errors
- [ ] Supabase connection successful
- [ ] JWT authentication working
- [ ] CORS configured correctly
- [ ] API endpoints respond correctly
- [ ] No console errors in browser

---

## 🐛 Debugging Tips

1. **Always check browser console (F12)**
   - Red errors indicate JavaScript issues
   - Yellow warnings can usually be ignored

2. **Check backend terminal logs**
   - Shows API requests and errors
   - Supabase connection status

3. **Use browser DevTools Network tab**
   - See all API calls
   - Check response status (200 = success, 400/500 = error)
   - View request/response data

4. **Check Supabase Dashboard**
   - Authentication → Users (see registered users)
   - Table Editor → View database records
   - Storage → Check uploaded files

---

## 📞 Admin Credentials Reference

**Email:** wisdomkaisar893@gmail.com  
**Password:** Admin@123  
**Admin UID:** 6bb2f528-2466-40b0-8e0c-4fc2f4d8cd47

---

## 🎨 What's Built

### Frontend Pages (17 total)
1. `index.html` - Landing page
2. `signup.html` - User registration
3. `signin.html` - User login
4. `verify-email.html` - Email verification (skippable)
5. `dashboard.html` - Client dashboard
6. `explore.html` - Browse artists
7. `artist-profile.html` - View artist details
8. `order.html` - Place commission order
9. `messages.html` - Chat with artists
10. `orders.html` - View order history
11. `account.html` - User profile settings
12. `artist-application.html` - Apply to be artist
13. `admin-signin.html` - Admin login
14. `admin-dashboard.html` - Admin overview
15. `admin-artists.html` - Manage artist applications
16. `admin-messages.html` - View all messages
17. `admin-users.html` - **View all registered users (NEW ⭐)**

Plus: `admin-announcements.html`, `admin-notifications.html`, `admin-settings.html`

### Backend Structure
- **Controllers:** Auth, Admin, Artists
- **Routes:** Auth, Admin, Artists  
- **Middleware:** Auth verification
- **Database:** Supabase PostgreSQL
- **Storage:** Supabase buckets for images

---

## 🚧 Known Limitations

1. **Email verification disabled** - Goes straight to dashboard (for testing)
2. **Email service not configured** - No emails sent yet
3. **Paystack not integrated** - Bank verification manual for now
4. **Messages not real-time** - Would need WebSocket for live chat
5. **User status toggle** - Placeholder (needs RLS policies in Supabase)

---

## ✅ Ready to Test!

Start with Test 1 (New User Registration) and work through each scenario.

**Your new admin users page is ready at:** `frontend/pages/admin-users.html`

Good luck testing! 🚀
