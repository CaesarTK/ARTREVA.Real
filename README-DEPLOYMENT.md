# 🚀 Artreva Deployment Guide - Vercel

## Overview
This guide will help you deploy Artreva to Vercel with automatic deployments and updates.

---

## 📋 Prerequisites

1. **GitHub Account** (for automatic deployments)
2. **Vercel Account** (free tier works!)
3. **Supabase Project** (already set up ✅)

---

## 🎯 Step-by-Step Deployment

### Step 1: Push Code to GitHub

1. **Initialize Git** (if not already done):
```bash
git init
git add .
git commit -m "Initial commit - Artreva platform"
```

2. **Create GitHub Repository:**
   - Go to https://github.com/new
   - Name: `artreva-platform` (or any name you prefer)
   - Keep it Private or Public
   - Don't add README/gitignore (we have them)

3. **Push to GitHub:**
```bash
git remote add origin https://github.com/YOUR_USERNAME/artreva-platform.git
git branch -M main
git push -u origin main
```

---

### Step 2: Deploy to Vercel

1. **Go to Vercel:**
   - Visit https://vercel.com
   - Sign in with GitHub

2. **Import Project:**
   - Click "Add New Project"
   - Select "Import Git Repository"
   - Choose your `artreva-platform` repository

3. **Configure Project:**
   - **Framework Preset:** Other
   - **Root Directory:** `./` (leave as is)
   - **Build Command:** (leave empty)
   - **Output Directory:** (leave empty)

4. **Add Environment Variables:**
   Click "Environment Variables" and add these:

   ```
   SUPABASE_URL = your_supabase_project_url
   SUPABASE_ANON_KEY = your_supabase_anon_key
   SUPABASE_SERVICE_KEY = your_supabase_service_role_key
   NODE_ENV = production
   ```

   ⚠️ **Get these from your Supabase Dashboard:**
   - Settings → API
   - Copy Project URL and API Keys

5. **Deploy:**
   - Click "Deploy"
   - Wait 2-3 minutes ⏱️
   - You'll get a live URL! 🎉

---

### Step 3: Update Frontend API URL

After deployment, Vercel gives you a URL like: `https://artreva-platform.vercel.app`

**Update all frontend scripts to use this URL:**

You need to change `const API_URL = 'http://localhost:5000/api'` to your Vercel URL in these files:

1. `frontend/scripts/auth.js`
2. `frontend/scripts/artist-auth.js`
3. `frontend/scripts/admin-auth.js`
4. `frontend/scripts/dashboard.js`
5. `frontend/scripts/explore.js`
6. `frontend/scripts/artist-application.js`
7. `frontend/scripts/admin-dashboard.js`
8. `frontend/scripts/admin-artists.js`
9. `frontend/scripts/admin-users.js`
10. All other scripts with API calls

**Change to:**
```javascript
const API_URL = 'https://your-project-name.vercel.app/api';
```

**OR use this dynamic approach (better!):**
```javascript
const API_URL = window.location.hostname === 'localhost' 
  ? 'http://localhost:5000/api' 
  : 'https://your-project-name.vercel.app/api';
```

---

### Step 4: Push Changes & Auto-Deploy

```bash
git add .
git commit -m "Update API URL for production"
git push
```

**✨ Vercel will automatically:**
- Detect the push
- Rebuild the project
- Deploy the new version
- Update your live site

**This takes about 1-2 minutes!**

---

## 🔄 Automatic Deployments

### Every time you push to GitHub:
```bash
# Make changes to your code
git add .
git commit -m "Add new feature"
git push
```

**Vercel automatically:**
1. ✅ Detects the push
2. ✅ Runs build
3. ✅ Deploys to production
4. ✅ Updates live site
5. ✅ Sends you an email notification

**No manual deployment needed!** 🎉

---

## 🌿 Branch Deployments (Advanced)

Vercel also creates preview deployments for branches:

```bash
# Create a feature branch
git checkout -b feature/new-artist-page

# Make changes and push
git add .
git commit -m "Add new artist page"
git push origin feature/new-artist-page
```

**Vercel creates a preview URL** like:
`https://artreva-platform-git-feature-new-artist-page.vercel.app`

**Test your changes before merging to main!**

When you merge to main:
```bash
git checkout main
git merge feature/new-artist-page
git push
```

**Main production site updates automatically!**

---

## 🔧 Configuration Files Explained

### `vercel.json`
Tells Vercel how to build and route your app:
- Backend (Node.js serverless functions)
- Frontend (static files)
- Routes (map URLs to files)

### `.gitignore`
Prevents sensitive files from being pushed to GitHub:
- `node_modules/`
- `.env` files
- Build artifacts

### `.env.example`
Template showing what environment variables are needed.
**Never commit actual `.env` file!**

---

## 📱 Accessing Your Live Site

After deployment, you get:

**Production URL:**
`https://your-project-name.vercel.app`

**Custom Domain (Optional):**
You can add your own domain:
1. Buy domain (Namecheap, GoDaddy, etc.)
2. Go to Vercel Project → Settings → Domains
3. Add your domain
4. Update DNS records (Vercel provides instructions)

---

## 🐛 Troubleshooting

### Issue: 404 on API Routes
**Solution:** Check `vercel.json` routes configuration is correct.

### Issue: Environment Variables Not Working
**Solution:** 
- Verify they're added in Vercel Dashboard → Settings → Environment Variables
- Redeploy after adding variables

### Issue: CORS Errors
**Solution:** Update `backend/src/server.js` CORS config:
```javascript
app.use(cors({
    origin: ['https://your-project-name.vercel.app'],
    credentials: true
}));
```

### Issue: Supabase Connection Failed
**Solution:**
- Check environment variables are correct
- Verify Supabase project is active
- Check API keys haven't expired

### Issue: "This Serverless Function has crashed"
**Solution:**
- Check Vercel logs: Project → Deployments → Click deployment → Runtime Logs
- Usually an error in backend code or missing environment variable

---

## 📊 Monitoring Your Deployment

### Vercel Dashboard:
- **Analytics:** See visitor traffic
- **Logs:** Debug errors in real-time
- **Deployments:** History of all deployments
- **Functions:** Monitor serverless function performance

### View Logs:
1. Go to Vercel Project
2. Click "Deployments"
3. Click latest deployment
4. Click "Runtime Logs" or "Build Logs"

---

## ✅ Post-Deployment Checklist

After first deployment:

- [ ] Test user signup/signin on live site
- [ ] Test admin login on live site
- [ ] Upload test image (verify Supabase storage works)
- [ ] Test artist application submission
- [ ] Check admin users page loads correctly
- [ ] Verify all pages load without errors
- [ ] Test on mobile device
- [ ] Set up custom domain (optional)
- [ ] Configure Supabase Auth redirect URLs:
  - Supabase Dashboard → Authentication → URL Configuration
  - Add: `https://your-project-name.vercel.app/*`

---

## 🎓 Git Workflow Summary

```bash
# Daily workflow:

# 1. Make changes to code
# 2. Test locally (npm run dev)
# 3. Commit changes
git add .
git commit -m "Description of changes"

# 4. Push to GitHub
git push

# 5. Vercel deploys automatically! ✨
# 6. Check your live site in 1-2 minutes
```

---

## 💡 Tips for Success

1. **Always test locally first:**
   ```bash
   cd backend
   npm run dev
   ```

2. **Use meaningful commit messages:**
   - ✅ "Add user filtering to admin page"
   - ❌ "Update stuff"

3. **Check Vercel logs if something breaks:**
   - Deployment failed? Check Build Logs
   - App crashing? Check Runtime Logs

4. **Keep environment variables in sync:**
   - Local `.env` file
   - Vercel Environment Variables
   - Both should have same keys!

5. **Use preview deployments for testing:**
   - Create feature branches
   - Test preview URL
   - Merge when ready

---

## 🆘 Need Help?

**Vercel Docs:** https://vercel.com/docs
**Supabase Docs:** https://supabase.com/docs
**Git Basics:** https://git-scm.com/doc

---

## 🎉 You're All Set!

Your Artreva platform will now:
- ✅ Run 24/7 without manual start
- ✅ Auto-deploy on every Git push
- ✅ Scale automatically with traffic
- ✅ Have free SSL certificate
- ✅ Get automatic previews for branches

**Welcome to continuous deployment! 🚀**
