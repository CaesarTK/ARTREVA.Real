# 🧪 Artreva Testing Guide

## ✅ Fixed Issues

1. **Fixed typo in auth.js** - Removed extra "s" at start of file
2. **Backend is running** - Supabase connected
3. **CORS configured** - Allows all origins for testing

---

## 🧪 Test Everything Step-by-Step

### Test 1: Backend Health Check ✅

**Open:** `backend/test-api.html`

1. Click **"Check API Health"**
2. Should see: `"success": true, "message": "Artreva API is running"`

**Status:** WORKING ✅

---

### Test 2: User Signup

**Option A: Use Test API Page**

1. Open `backend/test-api.html`
2. Scroll to "2. Sign Up"
3. Change email to something new like: `newuser@test.com`
4. Click **"Sign Up"**
5. Should see green success with token

**Option B: Use Actual Signup Page**

1. Open `frontend/pages/signup.html`
2. Fill form:
   - Name: Test User
   - Email: newuser@test.com  
   - Password: Password123
   - Check terms
3. Click **Sign Up**
4. Should redirect to client-dashboard.html

---

### Test 3: User Signin

**Method 1: Use Test API**

1. `backend/test-api.html`
2. Section "3. Sign In"
3. Enter email/password from signup
4. Click **"Sign In"**
5. Check response

**Method 2: Use Signin Page**

1. Open `frontend/pages/signin.html`
2. Enter credentials
3. Click **Sign In**
4. Should go to `client-dashboard.html`

---

### Test 4: Admin Signin

**Create admin first:**

1. Supabase → Authentication → Add user
   - Email: `admin@artreva.com`
   - Password: `Admin@123`
   - ✅ Auto Confirm
2. Copy the UID
3. SQL Editor:
```sql
INSERT INTO public.admins (id, full_name, role, permissions, is_active)
VALUES (
    'PASTE_UID',
    'Admin',
    'super-admin',
    ARRAY['manage-artists', 'manage-commissions', 'manage-users'],
    true
);
```

**Then login:**
1. Open `frontend/pages/admin-signin.html`
2. Email: `admin@artreva.com`
3. Password: `Admin@123`
4. Should go to admin dashboard

---

## 🐛 Troubleshooting

### Problem: Signin redirects back to signin page

**Check:**
1. Press F12 → Console tab
2. Look for RED errors
3. Common issues:
   - "Failed to fetch" = Backend not running
   - "CORS" error = CORS issue (should be fixed)
   - "Invalid credentials" = Wrong email/password

**Solutions:**
- Make sure backend is running: `cd backend && npm run dev`
- Check email exists in Supabase Authentication
- Try with test-api.html first to see exact error

---

### Problem: Password toggle not working

**Fixed!** The typo has been removed from auth.js

---

### Problem: Backend not connecting

**Check:**
1. Terminal shows: "Server ready to accept connections"
2. Backend port is 5000
3. Try: `http://localhost:5000/api/health` in browser

---

### Problem: "Email rate limit exceeded"

**Solution:**
- Wait 10 minutes
- Or create new user with different email
- Or reset in Supabase: Settings → Auth → Rate Limits

---

## 📊 Current Status

### ✅ Working:
- Backend API running
- Supabase connected
- User signup
- User signin (should work after typo fix)
- Admin portal structure
- Client dashboard pages (Explore, Orders, Messages, Account)

### 🔜 Needs Testing:
- Admin login (need to create admin user)
- Artist application submission
- File uploads

### 🔜 To Be Built:
- Commission system
- Real-time messaging
- Payment integration
- Email service

---

## 🎯 Quick Start Testing Now:

**Easiest test path:**

1. **Backend running?** Check terminal
2. **Open:** `backend/test-api.html`
3. **Test signup** with new email
4. **Test signin** with same credentials
5. **Should work!** ✅

If test-api.html works but signin.html doesn't:
- Clear browser cache (Ctrl+Shift+Delete)
- Hard refresh signin.html (Ctrl+F5)
- Check browser console for errors

---

## 💡 Tips

- Always check browser Console (F12) for errors
- Check terminal for backend errors
- Use test-api.html to verify API is working
- Create fresh users if email rate limited
- Wait 5 minutes between failed attempts

---

**Start with test-api.html → It will show you exact errors!** 🚀
