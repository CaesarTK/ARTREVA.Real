const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const dotenv = require('dotenv');
const path = require('path');

// Load environment variables
dotenv.config();

// Test Supabase connection
const { supabase } = require('./config/supabase');

// Import routes
const authRoutes = require('./routes/authRoutes');
const artistRoutes = require('./routes/artistRoutes');
const adminRoutes = require('./routes/adminRoutes');

// Initialize Express app
const app = express();

// Security middleware
app.use(helmet());

// CORS configuration - Allow all origins for development
app.use(cors({
    origin: '*',  // Allow all origins for testing
    credentials: false
}));

// Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,
    message: 'Too many requests from this IP, please try again later.'
});
app.use('/api', limiter);

// Stricter rate limit for auth routes
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many authentication attempts, please try again later.'
});

// Body parser
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Logging in development
if (process.env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
}

// Serve static files (uploads)
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// API Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/artists', artistRoutes);
app.use('/api/admin', adminRoutes);

// Health check route
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Artreva API is running',
        timestamp: new Date().toISOString()
    });
});

// Welcome route
app.get('/', (req, res) => {
    res.json({
        success: true,
        message: 'Welcome to Artreva API',
        version: '1.0.0',
        endpoints: {
            health: '/api/health',
            auth: '/api/auth',
            artists: '/api/artists',
            admin: '/api/admin'
        }
    });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Error:', err);

    // Mongoose validation error
    if (err.name === 'ValidationError') {
        const messages = Object.values(err.errors).map(e => e.message);
        return res.status(400).json({
            success: false,
            message: messages.join(', ')
        });
    }

    // Mongoose duplicate key error
    if (err.code === 11000) {
        const field = Object.keys(err.keyPattern)[0];
        return res.status(400).json({
            success: false,
            message: `This ${field} is already registered`
        });
    }

    // JWT errors
    if (err.name === 'JsonWebTokenError') {
        return res.status(401).json({
            success: false,
            message: 'Invalid token'
        });
    }

    if (err.name === 'TokenExpiredError') {
        return res.status(401).json({
            success: false,
            message: 'Token expired'
        });
    }

    res.status(err.statusCode || 500).json({
        success: false,
        message: err.message || 'Internal Server Error',
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
    });
});

// Test Supabase connection and start server
const PORT = process.env.PORT || 5000;

async function startServer() {
    try {
        // Test Supabase connection
        const { data, error } = await supabase.from('user_profiles').select('count').limit(1);
        
        if (error && error.code !== 'PGRST116') {  // PGRST116 is "no rows" which is fine
            throw error;
        }

        console.log('\n╔═══════════════════════════════════════╗');
        console.log('║     🎨 ARTREVA API SERVER 🎨         ║');
        console.log('╠═══════════════════════════════════════╣');
        console.log('║  Status: ✅ Running                   ║');
        console.log(`║  Port: ${PORT}                           ║`);
        console.log(`║  Environment: ${process.env.NODE_ENV || 'development'}            ║`);
        console.log('║  Database: ✅ Supabase Connected      ║');
        console.log('╠═══════════════════════════════════════╣');
        console.log(`║  API: http://localhost:${PORT}/api       ║`);
        console.log('╚═══════════════════════════════════════╝\n');
        
        // Start server
        app.listen(PORT, () => {
            console.log('Server ready to accept connections\n');
        });
    } catch (err) {
        console.error('❌ Supabase Connection Error:', err.message);
        console.error('\n💡 Make sure your Supabase credentials are correct in .env!');
        console.error('   - SUPABASE_URL');
        console.error('   - SUPABASE_ANON_KEY');
        console.error('   - Check your internet connection\n');
        process.exit(1);
    }
}

startServer();

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
    console.error('❌ Unhandled Rejection:', err.message);
    process.exit(1);
});
