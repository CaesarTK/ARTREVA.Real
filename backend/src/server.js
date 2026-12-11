const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const dotenv = require('dotenv');
const path = require('path');

// Load environment variables (root .env and backend/.env), overriding any placeholder values
dotenv.config({ path: path.resolve(__dirname, '../../.env'), override: true });
dotenv.config({ path: path.resolve(__dirname, '../.env'), override: true });

// Test Supabase connection
const { supabase, isSupabaseConfigured } = require('./config/supabase');

// Import routes
const authRoutes = require('./routes/authRoutes');
const artistRoutes = require('./routes/artistRoutes');
const adminRoutes = require('./routes/adminRoutes');
const galleryRoutes = require('./routes/galleryRoutes');
const landingImageRoutes = require('./routes/landingImageRoutes');
const userGalleryRoutes = require('./routes/userGalleryRoutes');
const messageRoutes = require('./routes/messageRoutes');
const commissionRoutes = require('./routes/commissionRoutes');
const financeRoutes = require('./routes/financeRoutes');
const safetyRoutes = require('./routes/safetyRoutes');
const subscriptionRoutes = require('./routes/subscriptionRoutes');

// Initialize Express app
const app = express();
let supabaseStatus = 'checking';
let supabaseCheck = Promise.resolve();

// Trust proxy for rate limiting behind Cloud Run / AI Studio reverse proxy
app.set('trust proxy', 1);

// Security middleware (strict CSP for scripts/objects while keeping iframe compatibility in preview)
app.use(helmet({
    contentSecurityPolicy: {
        useDefaults: true,
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            scriptSrcAttr: ["'none'"],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'https://fonts.gstatic.com'],
            imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
            mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
            connectSrc: ["'self'", 'https://api.paystack.co', 'https://checkout.paystack.com'],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            formAction: ["'self'", 'https://checkout.paystack.com'],
            frameAncestors: null
        }
    },
    frameguard: false,
    crossOriginEmbedderPolicy: false
}));

// CORS configuration - restrict to configured frontend & deployment origins
const allowedCorsOrigins = new Set(
    [
        process.env.FRONTEND_URL,
        process.env.APP_URL,
        'https://artrevareal.vercel.app'
    ]
        .filter(Boolean)
        .map(u => String(u).trim().replace(/\/+$/, ''))
);

app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const normalized = origin.trim().replace(/\/+$/, '');
        if (allowedCorsOrigins.has(normalized)) {
            return callback(null, true);
        }
        try {
            const parsed = new URL(normalized);
            const isLocal = ['localhost', '127.0.0.1'].includes(parsed.hostname);
            const isTrustedHost = parsed.protocol === 'https:' && (
                parsed.hostname.endsWith('.vercel.app') ||
                parsed.hostname.endsWith('.run.app')
            );
            if (isLocal || isTrustedHost) {
                return callback(null, true);
            }
        } catch (_err) {
            // Fall through to reject invalid Origin
        }
        return callback(null, false);
    },
    credentials: false
}));

// Rate limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests from this IP, please try again later.' }
});
app.use('/api', limiter);

// Stricter rate limit for auth mutation routes (never lock out GET /api/auth/me)
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.method === 'GET',
    message: { success: false, message: 'Too many authentication attempts, please try again later.' }
});

// Body parser (preserve rawBody for payment-provider HMAC webhook verification)
app.use(express.json({
    verify: (req, _res, buf) => {
        req.rawBody = buf;
    }
}));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Logging in development
if (process.env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
}

const staticAssetOptions = {
    setHeaders: (res, filePath) => {
        if (/\.jfif$/i.test(filePath)) {
            res.setHeader('Content-Type', 'image/jpeg');
        }
    }
};

// Serve static files (uploads)
app.use('/uploads', express.static(path.join(__dirname, '../uploads'), staticAssetOptions));

// API Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/artists', artistRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/gallery', galleryRoutes);
app.use('/api/landing-images', landingImageRoutes);
app.use('/api/user-gallery', userGalleryRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/commissions', commissionRoutes);
app.use('/api', financeRoutes);
app.use('/api', safetyRoutes);
app.use('/api', subscriptionRoutes);

// Health check route
app.get('/api/health', async (req, res) => {
    if (supabaseStatus === 'checking') {
        await supabaseCheck;
    }

    const available = supabaseStatus === 'connected' || supabaseStatus === 'not_configured';
    const message = supabaseStatus === 'connected'
        ? 'Artreva API is running'
        : supabaseStatus === 'not_configured'
            ? 'Artreva API is running (local store mode)'
            : supabaseStatus === 'checking'
                ? 'Artreva API is running; checking Supabase'
                : 'Artreva API is running; Supabase is unavailable';
    res.status(available ? 200 : 503).json({
        success: available,
        message,
        services: {
            api: 'running',
            supabase: supabaseStatus
        },
        timestamp: new Date().toISOString()
    });
});

// API welcome route
app.get('/api', (req, res) => {
    res.json({
        success: true,
        message: 'Welcome to Artreva API',
        version: '1.0.0',
        endpoints: {
            health: '/api/health',
            auth: '/api/auth',
            artists: '/api/artists',
            admin: '/api/admin',
            gallery: '/api/gallery',
            landingImages: '/api/landing-images',
            userGallery: '/api/user-gallery',
            messages: '/api/messages'
        }
    });
});

// API 404 handler
app.use('/api', (req, res) => {
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

// Convenience redirect for admin portal
app.get('/admin', (req, res) => {
    res.redirect('/admin-signin.html');
});

// Serve static frontend files (matching vercel.json routing)
const frontendDir = path.join(__dirname, '../../frontend');
app.use('/styles', express.static(path.join(frontendDir, 'styles')));
app.use('/scripts', express.static(path.join(frontendDir, 'scripts')));
app.use('/assets', express.static(path.join(frontendDir, 'assets'), staticAssetOptions));
app.use('/pages', express.static(path.join(frontendDir, 'pages')));
app.use(express.static(path.join(frontendDir, 'pages'), { index: 'index.html' }));
app.use(express.static(path.join(__dirname, '../../public'), staticAssetOptions));

// Fallback for non-API routes
app.use((req, res) => {
    if (req.method === 'GET') {
        return res.sendFile(path.join(frontendDir, 'pages', 'index.html'));
    }
    res.status(404).json({
        success: false,
        message: 'Route not found'
    });
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Error:', err);

    if (err.name === 'MongooseError' || err.name === 'MongoNetworkError' || (err.message && err.message.includes('buffering timed out'))) {
        if (req.method === 'GET') {
            return res.json(req.path.endsWith('s') || req.path.endsWith('s/') ? [] : {});
        }
        return res.status(503).json({ success: false, message: 'Service temporarily unavailable (database offline)' });
    }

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

const PORT = process.env.PORT || 3000;

async function checkSupabaseConnection() {
    if (!isSupabaseConfigured) {
        supabaseStatus = 'not_configured';
        console.warn('⚠️ Supabase credentials not configured — running in mock mode');
        return;
    }

    try {
        const { error } = await supabase.from('user_profiles').select('count').limit(1);

        if (error && error.code !== 'PGRST116') {  // PGRST116 is "no rows" which is fine
            throw error;
        }

        supabaseStatus = 'connected';
        console.log('✅ Supabase connected');
    } catch (err) {
        supabaseStatus = 'unavailable';
        console.error('⚠️ Supabase connection failed:', err.message);
        console.error('Database-backed endpoints may fail until Supabase is available.');
        console.error('Check the Supabase project status, network access, and configured environment variables:');
        console.error('   - SUPABASE_URL');
        console.error('   - SUPABASE_ANON_KEY');
        console.error('   - Check your internet connection');
    }
}

function startServer() {
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`Artreva server listening on http://0.0.0.0:${PORT}`);
    });
}

module.exports = app;
supabaseCheck = checkSupabaseConnection();

if (require.main === module) {
    startServer();

    process.on('unhandledRejection', (err) => {
        console.error('❌ Unhandled Rejection:', err.message);
        process.exit(1);
    });
}
