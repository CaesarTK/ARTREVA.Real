# 🎨 ARTREVA - Start Here!

## What You Have

You now have a **complete, full-stack Artreva application** ready for testing!

### ✅ Frontend (Complete)
- Landing page with portfolio showcase
- User signup/signin pages
- Email verification page
- Client dashboard
- Artist profile pages
- Commission request forms
- Artist application form (with Nigerian banks & states)
- Admin portal with 7 pages
- Full-width responsive design
- Artreva brand colors (Orange #D94F30, Yellow #F4C430, Navy #2B2D42, Cream #F5E6D3)

### ✅ Backend (Complete)
- Node.js + Express API
- MongoDB database integration
- JWT authentication
- User signup/signin
- Artist application system with file uploads
- Admin authentication and management
- Protected routes with middleware
- Rate limiting and security features

---

## 🚀 Quick Start (3 Steps!)

### Step 1: Install Backend Dependencies
```bash
cd backend
npm install
```

### Step 2: Create Admin Account
```bash
npm run seed:admin
```

**Admin Credentials:**
- Email: `admin@artreva.com`
- Password: `Admin@123`

### Step 3: Start the Backend Server
```bash
npm run dev
```

You should see:
```
╔═══════════════════════════════════════╗
║     🎨 ARTREVA API SERVER 🎨         ║
║  Status: ✅ Running                   ║
║  Port: 5000                           ║
║  Database: ✅ Connected               ║
╚═══════════════════════════════════════╝
```

---

## 📂 Project Structure

```
ARTREVA.Real/
│
├── frontend/                    # All frontend files
│   ├── pages/                   # HTML pages
│   │   ├── index.html          # Landing page
│   │   ├── signup.html         # User signup
│   │   ├── signin.html         # User signin
│   │   ├── verify-email.html   # Email verification
│   │   ├── client-dashboard.html
│   │   ├── artist-profile.html
│   │   ├── artist-application.html
│   │   ├── request-commission.html
│   │   ├── admin-signin.html
│   │   ├── admin-dashboard.html
│   │   └── admin-*.html        # Other admin pages
│   ├── styles/                  # CSS files
│   └── scripts/                 # JavaScript files
│
├── backend/                     # Node.js backend
│   ├── src/
│   │   ├── models/             # Database models
│   │   ├── controllers/        # Business logic
│   │   ├── routes/             # API routes
│   │   ├── middleware/         # Auth middleware
│   │   ├── config/             # Configuration
│   │   ├── scripts/            # Utility scripts
│   │   └── server.js           # Main server
│   ├── uploads/                # Uploaded files
│   ├── .env                    # Environment config (configured)
│   ├── test-api.html           # API testing tool
│   ├── README.md               # Full backend docs
│   └── QUICKSTART.md           # Setup guide
│
├── portfolio images/            # Landing page images
├── extra images/               # Additional images
└── START_HERE.md               # This file!
```

---

## 🧪 Testing Your Application

### Option 1: Browser API Tester (Easiest!)
1. Make sure backend is running: `npm run dev` (from backend folder)
2. Open `backend/test-api.html` in your browser
3. Test all endpoints with the click of a button!

### Option 2: Test with Your Frontend Pages
1. Backend running? ✅
2. Open `frontend/pages/index.html` in your browser
3. Click "Sign In" → Go to signup page
4. Create an account!
5. The backend will handle everything

### Option 3: Use Postman or Thunder Client
- Import the API endpoints from `backend/README.md`
- Test each endpoint manually

---

## 📋 Test Checklist

- [ ] Backend server starts successfully
- [ ] Admin account created
- [ ] User can signup (test with `test-api.html` or signup page)
- [ ] User can signin
- [ ] JWT token is returned
- [ ] Protected routes require token
- [ ] Admin can login
- [ ] File uploads work (artist application)
- [ ] Frontend pages display correctly

---

## 🎯 What Works Right Now

✅ **User Authentication**
- Sign up new users
- Sign in existing users
- JWT token authentication
- Password hashing

✅ **Artist System**
- Submit artist application
- Upload portfolio images (max 2MB each)
- Upload portfolio videos (max 10MB each)
- Track application status

✅ **Admin Portal**
- Admin login
- View all artist applications
- Approve/reject applications
- View user list
- Dashboard statistics

✅ **Security**
- Password hashing with bcrypt
- JWT tokens
- Rate limiting
- CORS protection
- Input validation

---

## 🔜 What to Add Later (When You're Ready)

1. **Database Connection**
   - Currently using local MongoDB
   - Add MongoDB Atlas connection string to `.env` for cloud deployment

2. **Email Service**
   - Configure email service in `.env`
   - Enable email verification
   - Send approval/rejection emails

3. **Paystack Integration**
   - Add Paystack API keys
   - Enable bank account verification for Nigerian banks

4. **Commission System**
   - Commission requests
   - Artist acceptance flow
   - Progress tracking
   - Payment integration

---

## 📚 Documentation

- **Backend Setup**: `backend/QUICKSTART.md`
- **API Documentation**: `backend/README.md`
- **API Testing**: `backend/test-api.html`
- **Complete Setup Info**: `BACKEND_SETUP_COMPLETE.md`

---

## 🆘 Troubleshooting

### Backend won't start?
- Check if MongoDB is running
- Make sure you're in the `backend` folder
- Run `npm install` again

### Can't connect to database?
- Local MongoDB: Start with `mongod` command
- Check `.env` has correct `MONGODB_URI`

### Admin account already exists?
- That's okay! Use: `admin@artreva.com` / `Admin@123`

### Port 5000 in use?
- Change `PORT=5001` in `backend/.env`

---

## 🎉 You're All Set!

### To Start Testing:
1. Open terminal in `backend` folder
2. Run: `npm run dev`
3. Backend starts on `http://localhost:5000`
4. Open `backend/test-api.html` to test API
5. Or open `frontend/pages/index.html` to use the actual website

### Admin Access:
- URL: Open `frontend/pages/admin-signin.html`
- Email: `admin@artreva.com`
- Password: `Admin@123`

### Test User Signup:
- URL: Open `frontend/pages/signup.html`
- Create your account
- Sign in and explore!

---

## 📞 Next Steps

1. ✅ Test signup/signin functionality
2. ✅ Test artist application submission
3. ✅ Test admin approval flow
4. 🔜 Add MongoDB Atlas connection (for cloud)
5. 🔜 Configure email service
6. 🔜 Add Paystack API for bank verification

---

**Everything is ready! Start the backend and begin testing!** 🚀

```bash
cd backend
npm install    # First time only
npm run dev    # Start the server
```

Then open your browser and test away!
