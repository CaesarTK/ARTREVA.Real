# Artreva Frontend

This is the frontend implementation for Artreva - a commission-based marketplace for realistic and hyper-realistic pencil artists.

## Project Structure

```
frontend/
├── pages/              # HTML pages
│   ├── index.html                  # Landing page
│   ├── signin.html                 # User sign in
│   ├── signup.html                 # User registration
│   ├── verify-email.html           # Email verification
│   ├── client-dashboard.html       # Client browse artists
│   ├── artist-profile.html         # Artist profile view
│   ├── request-commission.html     # Commission request form
│   ├── artist-application.html     # Artist application form
│   └── admin-signin.html           # Admin login
│
├── styles/             # CSS stylesheets
│   ├── index.css                   # Landing page styles
│   ├── auth.css                    # Authentication pages styles
│   ├── dashboard.css               # Dashboard & user pages styles
│   └── admin.css                   # Admin portal styles
│
├── scripts/            # JavaScript files
│   ├── index.js                    # Landing page functionality
│   ├── auth.js                     # Authentication logic
│   ├── verify-email.js             # Email verification logic
│   ├── client-dashboard.js         # Client dashboard logic
│   ├── artist-profile.js           # Artist profile logic
│   ├── commission.js               # Commission request logic
│   ├── artist-application.js       # Artist application logic
│   └── admin-auth.js               # Admin authentication logic
│
└── assets/             # Static assets
    └── images/         # Images and icons
```

## Pages Overview

### Public Pages
- **Landing Page** (`index.html`) - Hero section, features, how it works, categories
- **Sign In** (`signin.html`) - User login with email/password or Google
- **Sign Up** (`signup.html`) - User registration form
- **Email Verification** (`verify-email.html`) - 6-digit code verification
- **Artist Application** (`artist-application.html`) - Form for artists to apply

### Client Dashboard
- **Client Dashboard** (`client-dashboard.html`) - Browse verified artists
- **Artist Profile** (`artist-profile.html`) - View artist portfolio and details
- **Request Commission** (`request-commission.html`) - Submit commission request

### Admin
- **Admin Sign In** (`admin-signin.html`) - Admin authentication

## Design System

### Colors
- **Navy**: `#2B2D42` - Primary dark color, headers, text
- **Cream**: `#F5E6D3` - Background color
- **Orange**: `#D94F30` - Primary CTA buttons
- **Yellow**: `#F4C430` - Secondary buttons, accents
- **Yellow Light**: `#F9DDA4` - Portfolio card backgrounds
- **Purple Light**: `#E6E6FA` - Info boxes, security notices

### Typography
- **Font Family**: System fonts (-apple-system, Segoe UI, Roboto)
- **Headings**: Bold, large sizes
- **Body**: 1rem base, 1.6 line-height

### Components
- **Buttons**: Rounded (12px), padding 1rem 2rem
- **Input Fields**: 2px border, 12px radius
- **Cards**: Rounded corners, subtle shadows
- **Navigation**: Fixed bottom nav on mobile

## Features

### Authentication
- Email/password login
- Google OAuth option
- Email verification with 6-digit code
- Password visibility toggle
- Remember device option

### Client Features
- Browse artists by category (Portraits, Home decor, Office art)
- Search functionality
- View artist portfolios
- Request commissions with:
  - Reference photo upload
  - Size selection
  - Budget range
  - Deadline selection
  - Payment breakdown (deposit + balance)

### Artist Application
- Personal information
- Portfolio submission (3-5 images)
- Process video (optional)
- Experience level
- Pricing and turnaround time
- Bio and art style description

### Admin Features
- Secure admin-only authentication
- Protected access with special UI

## Current Status

✅ **Completed:**
- All page layouts matching design specs
- Responsive design for mobile and desktop
- Form validation
- Interactive components (tabs, toggles, file uploads)
- Empty states (no dummy data as requested)

⏳ **Pending Backend Integration:**
- User authentication API
- Artist data fetching
- Commission submission
- Admin authentication
- File uploads to server
- Email sending service

## How to Test

1. Open `pages/index.html` in a browser
2. Navigate through the pages using links
3. Test forms (they will show alerts instead of submitting)
4. All functionality is client-side only until backend is connected

## Next Steps

1. **Backend Development**:
   - Set up Node.js/Express server
   - Create Supabase database schemas
   - Implement authentication endpoints
   - File upload handling
   - Email service integration

2. **Connect Frontend to Backend**:
   - Replace TODO comments with actual API calls
   - Update form submissions to hit endpoints
   - Implement proper error handling
   - Add loading states

3. **Additional Pages Needed**:
   - Artist dashboard
   - Admin dashboard
   - Orders/commissions tracking
   - Messaging system
   - Account settings
   - Order details pages

## Browser Support

- Chrome (latest)
- Firefox (latest)
- Safari (latest)
- Edge (latest)

## Notes

- No JavaScript framework used (vanilla JS as requested)
- All files are separated (HTML, CSS, JS) for easy maintenance
- Mobile-first responsive design
- Accessibility compliant forms and navigation
- Ready for backend integration
