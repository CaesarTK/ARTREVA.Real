# 🚀 Artreva Supabase Setup Guide

## Step 1: Create Supabase Project (5 minutes)

1. **Go to:** https://supabase.com
2. **Sign in** with GitHub or create account
3. Click **"New Project"**
4. Fill in:
   - **Organization:** Create new or select existing
   - **Project Name:** `artreva`
   - **Database Password:** Click generate and **SAVE THIS PASSWORD!**
   - **Region:** Choose closest to Nigeria (Europe - West or Central)
   - **Pricing Plan:** Free tier
5. Click **"Create new project"**
6. Wait 2-3 minutes for project to be ready

## Step 2: Get API Keys (1 minute)

1. In your Supabase dashboard, click **⚙️ Settings** (bottom left)
2. Click **"API"** in the sidebar
3. Copy these values:

**You need:**
- **Project URL:** `https://xxxxx.supabase.co`
- **anon public key:** (starts with `eyJhbGc...`)
- **service_role key:** (starts with `eyJhbGc...`) - scroll down to see it

## Step 3: Create Database Tables (3 minutes)

1. In Supabase dashboard, click **🛢️ SQL Editor** (left sidebar)
2. Click **"+ New Query"**
3. Open the file `backend/supabase-schema.sql` in your code editor
4. **Copy ALL the SQL code** from that file
5. **Paste it** into the Supabase SQL Editor
6. Click **"Run"** button (or press Ctrl/Cmd + Enter)
7. You should see "Success. No rows returned"

**This creates:**
- `user_profiles` table
- `artists` table  
- `portfolio_files` table
- `admins` table
- `commissions` table
- All necessary indexes and security policies

## Step 4: Set Up Storage Buckets (2 minutes)

1. Click **📦 Storage** in left sidebar
2. Click **"Create a new bucket"**

**Create first bucket:**
- **Name:** `portfolios`
- **Public bucket:** ✅ Yes (check the box)
- Click **"Create bucket"**

**Create second bucket:**
- Click **"New bucket"** again
- **Name:** `profiles`
- **Public bucket:** ✅ Yes
- Click **"Create bucket"**

### Set Storage Policies

For each bucket (`portfolios` and `profiles`):

1. Click the bucket name
2. Click **"Policies"** tab
3. Click **"New Policy"**

**For uploads (INSERT):**
- Template: "Enable insert for authenticated users only"
- Policy name: `Allow authenticated uploads`
- Click **"Review"** then **"Save policy"**

**For viewing (SELECT):**
- Click **"New Policy"** again
- Template: "Enable read access for all users"
- Policy name: `Allow public viewing`
- Click **"Review"** then **"Save policy"**

## Step 5: Update Your .env File (1 minute)

Open `backend/.env` and fill in your Supabase credentials:

```env
# Supabase Configuration
SUPABASE_URL=https://your-project-ref.supabase.co
SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
SUPABASE_SERVICE_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
```

Replace with YOUR actual values from Step 2!

## Step 6: Create Admin User (2 minutes)

1. In Supabase dashboard, click **👤 Authentication** (left sidebar)
2. Click **"Add user"** → **"Create new user"**
3. Fill in:
   - **Email:** `admin@artreva.com`
   - **Password:** `Admin@123` (or choose your own)
   - **Auto Confirm User:** ✅ Yes (check this!)
4. Click **"Create user"**
5. **Copy the User UID** (you'll need it next)

### Make User an Admin

1. Go back to **SQL Editor**
2. Run this query (replace `USER_UID_HERE` with the UUID you copied):

```sql
INSERT INTO public.admins (id, full_name, role, permissions, is_active)
VALUES (
    'USER_UID_HERE',
    'Artreva Admin',
    'super-admin',
    ARRAY[
        'manage-artists',
        'manage-commissions',
        'manage-users',
        'send-announcements',
        'send-notifications',
        'view-analytics',
        'manage-admins'
    ],
    true
);
```

3. Click **"Run"**
4. You should see "Success. 1 row affected"

## Step 7: Enable Email Auth (1 minute)

1. In Supabase, go to **Authentication** → **Providers**
2. Find **"Email"** provider
3. Make sure it's **Enabled** ✅
4. **Enable email confirmations:** You can turn this OFF for testing (easier)
   - Scroll down to "Email Auth Settings"
   - **Confirm email:** Toggle OFF for now (for testing)
5. Click **"Save"**

## Step 8: Install Dependencies & Start Server

In your terminal:

```bash
cd backend
npm install
```

This will install Supabase and other dependencies.

Then start the server:

```bash
npm run dev
```

You should see:

```
╔═══════════════════════════════════════╗
║     🎨 ARTREVA API SERVER 🎨         ║
║  Status: ✅ Running                   ║
║  Port: 5000                           ║
║  Environment: development             ║
╚═══════════════════════════════════════╝
```

## Step 9: Test Your Setup!

Open `backend/test-api.html` in your browser and:

1. Click "Check API Health" - should be green ✅
2. Try "Sign Up" - create a test user
3. Try "Sign In" - login with that user
4. Try "Admin Sign In" - use admin@artreva.com / Admin@123

## ✅ Checklist

- [ ] Supabase project created
- [ ] API keys copied to .env
- [ ] SQL schema executed (all tables created)
- [ ] Storage buckets created (portfolios, profiles)
- [ ] Storage policies set up
- [ ] Admin user created in Supabase Auth
- [ ] Admin record created in admins table
- [ ] Email auth enabled
- [ ] Dependencies installed (npm install)
- [ ] Server starts successfully
- [ ] Test API works

## 🎯 What's Next?

Once everything is working:

1. Test user signup from your frontend
2. Test artist application
3. Test admin login and artist approval

## 🆘 Troubleshooting

**"Invalid API key"**
- Check your .env file has correct SUPABASE_URL and keys
- Make sure there are no extra spaces or quotes

**"relation does not exist"**
- You didn't run the SQL schema
- Go back to Step 3 and run the schema

**"User already registered"**
- Email is already in Supabase Auth
- Use a different email or delete the user in Auth dashboard

**"Row Level Security" errors**
- The SQL schema includes all necessary policies
- Re-run the schema if needed

---

**You're ready to rebuild the backend with Supabase! Let me know when you complete the setup steps above.** 🚀
