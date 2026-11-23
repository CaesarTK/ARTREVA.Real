# 🚀 Artreva Backend - Quick Start Guide

## Step 1: Install Dependencies

Open your terminal in the `backend` folder and run:

```bash
npm install
```

This will install all required packages including:
- Express (web framework)
- MongoDB/Mongoose (database)
- JWT (authentication)
- Bcrypt (password hashing)
- Multer (file uploads)
- And more...

## Step 2: Setup Database

### Option A: Local MongoDB (Recommended for Testing)

1. **Install MongoDB** (if not already installed):
   - Windows: Download from [mongodb.com](https://www.mongodb.com/try/download/community)
   - After installation, MongoDB should run automatically
   - Or start it manually with `mongod` command

2. **The `.env` file is already configured** for local MongoDB:
   ```
   MONGODB_URI=mongodb://localhost:27017/artreva
   ```

### Option B: MongoDB Atlas (Cloud Database)

1. Create free account at [mongodb.com/atlas](https://www.mongodb.com/cloud/atlas)
2. Create a cluster (free tier available)
3. Get your connection string
4. Update `.env` file:
   ```
   MONGODB_URI=mongodb+srv://<username>:<password>@cluster.mongodb.net/artreva?retryWrites=true&w=majority
   ```

## Step 3: Create Admin Account

Run this command to create the default admin account:

```bash
npm run seed:admin
```

**Admin Credentials:**
- Email: `admin@artreva.com`
- Password: `Admin@123`

⚠️ **Important:** Change this password after first login!

## Step 4: Start the Server

### Development Mode (with auto-restart):
```bash
npm run dev
```

### Production Mode:
```bash
npm start
```

You should see:
```
╔═══════════════════════════════════════╗
║     🎨 ARTREVA API SERVER 🎨         ║
╠═══════════════════════════════════════╣
║  Status: ✅ Running                   ║
║  Port: 5000                           ║
║  Environment: development             ║
║  Database: ✅ Connected               ║
╠═══════════════════════════════════════╣
║  API: http://localhost:5000/api       ║
╚═══════════════════════════════════════╝
```

## Step 5: Test the API

Open your browser or use Postman to test:

**Health Check:**
```
GET http://localhost:5000/api/health
```

**Sign Up (Create Account):**
```
POST http://localhost:5000/api/auth/signup
Content-Type: application/json

{
  "fullName": "John Doe",
  "email": "john@example.com",
  "password": "Password123",
  "confirmPassword": "Password123"
}
```

**Sign In:**
```
POST http://localhost:5000/api/auth/signin
Content-Type: application/json

{
  "email": "john@example.com",
  "password": "Password123"
}
```

**Admin Sign In:**
```
POST http://localhost:5000/api/admin/auth/signin
Content-Type: application/json

{
  "email": "admin@artreva.com",
  "password": "Admin@123"
}
```

## Step 6: Connect Frontend

Your frontend is already configured to work with the backend!

1. Make sure the backend is running on `http://localhost:5000`
2. Open your frontend HTML files
3. The JavaScript files will connect to the backend API automatically

## Common Issues & Solutions

### ❌ "Cannot connect to MongoDB"
**Solution:** 
- Make sure MongoDB is running (`mongod` command)
- Check your connection string in `.env` file
- For Atlas: Check network access and database user credentials

### ❌ "Port 5000 already in use"
**Solution:**
- Change the PORT in `.env` file to another number (e.g., 5001)
- Or stop the other application using port 5000

### ❌ "Module not found"
**Solution:**
- Run `npm install` again
- Make sure you're in the `backend` directory

### ❌ "Admin already exists" when running seed:admin
**Solution:**
- This is normal! The admin account already exists
- You can use the credentials: admin@artreva.com / Admin@123

## Next Steps

1. ✅ Test signup and signin from your frontend
2. ✅ Test artist application submission
3. ✅ Test admin login and artist approval
4. 🔜 Add your MongoDB Atlas connection string (for production)
5. 🔜 Configure email service (for email verification)
6. 🔜 Add Paystack API keys (for bank verification)

## API Documentation

For full API documentation, see [README.md](./README.md)

## Need Help?

- Check the console for error messages
- Make sure all dependencies are installed
- Verify MongoDB is running
- Check that the `.env` file exists and is configured

---

**Ready to test!** 🎉

Start the server with `npm run dev` and open your frontend HTML files to test signup/signin!
