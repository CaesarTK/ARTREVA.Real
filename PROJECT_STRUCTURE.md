# ARTREVA Project Structure

## Overview
Artreva is a commission-based marketplace platform for realistic and hyper-realistic pencil artists.

## Technology Stack
- **Frontend**: HTML, CSS, JavaScript (Vanilla)
- **Backend**: Node.js with Express (To be implemented)
- **Database**: PostgreSQL via Supabase (To be implemented)

## Project Directory Structure

```
ARTREVA.Real/
│
├── frontend/                           # Frontend application
│   ├── pages/                         # HTML pages
│   │   ├── index.html                # Landing page
│   │   ├── signin.html               # User sign in
│   │   ├── signup.html               # User registration
│   │   ├── verify-email.html         # Email verification
│   │   ├── client-dashboard.html     # Client dashboard
│   │   ├── artist-profile.html       # Artist profile
│   │   ├── request-commission.html   # Commission form
│   │   ├── artist-application.html   # Artist application
│   │   └── admin-signin.html         # Admin login
│   │
│   ├── styles/                        # CSS files
│   │   ├── index.css                 # Landing page styles
│   │   ├── auth.css                  # Auth pages styles
│   │   ├── dashboard.css             # Dashboard styles
│   │   └── admin.css                 # Admin styles
│   │
│   ├── scripts/                       # JavaScript files
│   │   ├── index.js                  # Landing page JS
│   │   ├── auth.js                   # Authentication JS
│   │   ├── verify-email.js           # Verification JS
│   │   ├── client-dashboard.js       # Dashboard JS
│   │   ├── artist-profile.js         # Profile JS
│   │   ├── commission.js             # Commission JS
│   │   ├── artist-application.js     # Application JS
│   │   └── admin-auth.js             # Admin auth JS
│   │
│   ├── assets/                        # Static assets
│   │   └── images/                   # Images folder
│   │
│   └── README.md                      # Frontend documentation
│
├── backend/                            # Backend application (To be created)
│   ├── routes/                        # API routes
│   ├── controllers/                   # Route controllers
│   ├── models/                        # Database models
│   ├── middleware/                    # Express middleware
│   ├── utils/                         # Utility functions
│   ├── config/                        # Configuration files
│   └── server.js                      # Entry point
│
├── artreva ,landingpage,artist page and user page design/  # Design files
│   └── [Multiple design images]
│
├── images.artreva admin portal/        # Admin portal designs
│   └── [Admin design images]
│
├── spec.md                            # Project specification
└── PROJECT_STRUCTURE.md               # This file
```

## User Roles

### 1. Clients/Customers
- Register with email verification
- Browse verified artists
- View artist portfolios
- Request commissions
- Track orders
- Message artists
- Approve finished work before final payment

### 2. Artists
- Apply through application form
- Wait for admin approval
- Upload artwork (admin-controlled quantity)
- Receive commission requests
- Communicate with clients
- Submit finished work

### 3. Admin
- Review artist applications
- Approve/reject artists
- Control artist upload limits
- Manage user accounts (suspend, reactivate, delete)
- Oversee all platform activity
- Handle disputes

## Key Features

### Authentication & Authorization
- Email/password authentication
- Google OAuth integration
- Email verification (6-digit code)
- Role-based access control (Client, Artist, Admin)
- Secure admin portal

### Commission Workflow
1. Client browses artists by category
2. Client selects artist and requests commission
3. Client uploads reference photo, specifies size, budget, deadline
4. System calculates deposit (30%) and balance
5. Client agrees to terms and submits
6. Artist receives request
7. Artist accepts and begins work
8. Progress updates shared via messaging
9. Artist submits finished work
10. Client reviews and approves
11. Final payment released

### Artist Application Process
1. Artist fills application form with:
   - Personal information
   - Portfolio (3-5 images)
   - Process video (optional)
   - Experience level
   - Pricing information
2. Admin reviews application
3. Admin approves/rejects via email
4. Approved artists gain platform access

### Platform Features
- Category filtering (Portraits, Home decor, Office art)
- Search functionality
- Secure payment holding (escrow-like)
- In-platform messaging
- Process video verification
- Portfolio showcases
- Empty states ready for testing

## Current Progress

### ✅ Completed (Phase 1 - Frontend)
- Landing page with hero section
- Authentication pages (Sign in, Sign up, Email verification)
- Client dashboard (browse artists)
- Artist profile view
- Commission request form
- Artist application form
- Admin sign-in page
- Complete responsive design
- All styling matching design specs
- Form validation
- Client-side interactivity

### ⏳ Next Steps (Phase 2 - Backend)
1. Set up Node.js/Express server
2. Configure Supabase database
3. Create database schemas:
   - Users table
   - Artists table
   - Commissions table
   - Messages table
   - Applications table
4. Implement authentication API
5. Build file upload system
6. Create email service
7. Connect frontend to backend

### 📋 Future Phases
**Phase 3**: Additional pages
- Artist dashboard
- Admin dashboard
- Orders tracking
- Messaging interface
- Account settings

**Phase 4**: Advanced features
- Payment integration
- Notification system
- Rating/review system
- Analytics dashboard

## Design System

### Colors
- Navy (#2B2D42) - Primary
- Cream (#F5E6D3) - Background
- Orange (#D94F30) - CTAs
- Yellow (#F4C430) - Accents
- Purple Light (#E6E6FA) - Info boxes

### Typography
- System fonts for performance
- Bold headings
- Clear hierarchy

### Components
- Rounded buttons and inputs
- Card-based layouts
- Fixed bottom navigation (mobile)
- Clean, minimal aesthetic

## Development Guidelines

### Code Organization
- Separate HTML, CSS, and JavaScript files
- Modular, maintainable code
- Clear file naming conventions
- Commented code for complex logic

### Design Principles
- Match design specifications exactly
- Mobile-first responsive design
- Accessibility compliance
- Performance optimization

### Testing Approach
- No dummy data (as requested)
- Empty states for all listings
- Forms ready for backend connection
- Alert messages for user feedback (temporary)

## Contact & Support
Platform Owner: [Your contact information]
Development Phase: Frontend Complete - Backend Pending
Last Updated: November 2026
