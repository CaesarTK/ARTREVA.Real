# Artreva Backend API

Backend API for Artreva - A commission-based marketplace for Nigerian realistic pencil artists.

## Tech Stack

- **Node.js** - Runtime environment
- **Express.js** - Web framework
- **MongoDB** - Database
- **Mongoose** - ODM for MongoDB
- **JWT** - Authentication
- **Bcrypt** - Password hashing
- **Multer** - File upload handling

## Getting Started

### Prerequisites

- Node.js (v14 or higher)
- MongoDB (local or Atlas)
- npm or yarn

### Installation

1. Navigate to the backend directory:
```bash
cd backend
```

2. Install dependencies:
```bash
npm install
```

3. Create environment file:
```bash
cp .env.example .env
```

4. Configure your `.env` file with:
   - MongoDB connection string
   - JWT secret key
   - Other configuration as needed

### Database Setup

1. Make sure MongoDB is running (locally or use MongoDB Atlas)

2. Seed the admin account:
```bash
npm run seed:admin
```

This will create an admin account with:
- Email: `admin@artreva.com`
- Password: `Admin@123`
- **⚠️ Change this password after first login!**

### Running the Server

Development mode (with auto-restart):
```bash
npm run dev
```

Production mode:
```bash
npm start
```

The server will start on `http://localhost:5000`

## API Endpoints

### Authentication (Public)
- `POST /api/auth/signup` - Register new user
- `POST /api/auth/signin` - Login user
- `POST /api/auth/verify-email` - Verify email with token
- `POST /api/auth/forgot-password` - Request password reset
- `POST /api/auth/reset-password` - Reset password with token

### Authentication (Protected)
- `GET /api/auth/me` - Get current user
- `POST /api/auth/resend-verification` - Resend verification email

### Artists (Public)
- `GET /api/artists` - Get all approved artists
- `GET /api/artists/:id` - Get artist by ID

### Artists (Protected)
- `POST /api/artists/apply` - Submit artist application (with file upload)
- `GET /api/artists/application` - Get application status
- `PUT /api/artists/profile` - Update artist profile (artists only)

### Admin Authentication
- `POST /api/admin/auth/signin` - Admin login

### Admin (Protected)
- `GET /api/admin/auth/me` - Get current admin
- `GET /api/admin/stats` - Get dashboard statistics
- `GET /api/admin/artists/applications` - Get all applications
- `GET /api/admin/artists/applications/:id` - Get single application
- `PUT /api/admin/artists/applications/:id/approve` - Approve application
- `PUT /api/admin/artists/applications/:id/reject` - Reject application
- `GET /api/admin/users` - Get all users
- `PUT /api/admin/users/:id/toggle-status` - Activate/deactivate user

## File Upload

### Artist Application
Upload portfolio images and videos when applying as an artist.

**Endpoint:** `POST /api/artists/apply`

**Form Data:**
- `portfolioImages` - Multiple image files (max 10, 2MB each)
- `portfolioVideos` - Multiple video files (max 5, 10MB each)
- Other application fields (phoneNumber, state, address, etc.)

**Supported Formats:**
- Images: jpg, jpeg, png, gif, webp
- Videos: mp4, mov, avi, mkv

## Authentication

Protected routes require a JWT token in the Authorization header:

```
Authorization: Bearer <your_jwt_token>
```

## Error Handling

All API responses follow this format:

**Success:**
```json
{
  "success": true,
  "data": { ... }
}
```

**Error:**
```json
{
  "success": false,
  "message": "Error description"
}
```

## Database Models

### User
- fullName
- email
- password (hashed)
- role (client, artist)
- isEmailVerified
- isActive

### Artist
- user (reference)
- phoneNumber
- state
- address
- yearsOfExperience
- completedOrders
- portfolioImages
- portfolioVideos
- bankName, accountNumber, accountName
- signature
- applicationStatus (pending, approved, rejected)
- bio, specialties, rating

### Admin
- fullName
- email
- password (hashed)
- role (super-admin, moderator)
- permissions
- isActive

### Commission (placeholder for future)
- Client and artist references
- Commission details
- Status tracking
- Payment information

## Security Features

- Password hashing with bcrypt
- JWT token authentication
- Rate limiting on API endpoints
- CORS configuration
- Helmet security headers
- Input validation
- File upload restrictions

## Future Enhancements

- [ ] Email verification service integration
- [ ] Paystack bank verification API
- [ ] Commission request system
- [ ] Real-time messaging
- [ ] Payment processing
- [ ] Review and rating system
- [ ] Announcement and notification system

## Support

For issues or questions, contact the development team.

## License

Private - All rights reserved
