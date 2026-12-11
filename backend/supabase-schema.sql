-- Artreva Supabase Database Schema
-- Run this in your Supabase SQL Editor

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =====================================================
-- USERS TABLE (extends Supabase auth.users)
-- =====================================================
CREATE TABLE public.user_profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'client' CHECK (role IN ('client', 'artist')),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable Row Level Security
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

-- Users can read their own profile
CREATE POLICY "Users can view own profile"
    ON public.user_profiles FOR SELECT
    USING (auth.uid() = id);

-- Users can update their own profile
CREATE POLICY "Users can update own profile"
    ON public.user_profiles FOR UPDATE
    USING (auth.uid() = id);

-- =====================================================
-- ARTISTS TABLE
-- =====================================================
CREATE TABLE public.artists (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    phone_number TEXT NOT NULL,
    state TEXT NOT NULL,
    address TEXT NOT NULL,
    years_of_experience INTEGER NOT NULL CHECK (years_of_experience >= 0),
    completed_orders INTEGER NOT NULL CHECK (completed_orders >= 0),
    bank_name TEXT NOT NULL,
    account_number TEXT NOT NULL CHECK (account_number ~ '^\d{10}$'),
    account_name TEXT NOT NULL,
    signature TEXT NOT NULL,
    
    -- Application Status
    application_status TEXT NOT NULL DEFAULT 'pending' 
        CHECK (application_status IN ('pending', 'approved', 'rejected')),
    rejection_reason TEXT,
    approved_at TIMESTAMP WITH TIME ZONE,
    approved_by UUID REFERENCES auth.users(id),
    
    -- Profile (after approval)
    bio TEXT,
    specialties TEXT[],
    rating DECIMAL(2,1) DEFAULT 0.0 CHECK (rating >= 0 AND rating <= 5),
    total_reviews INTEGER DEFAULT 0,
    total_commissions INTEGER DEFAULT 0,
    is_available BOOLEAN DEFAULT true,
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    
    UNIQUE(user_id)
);

-- Enable Row Level Security
ALTER TABLE public.artists ENABLE ROW LEVEL SECURITY;

-- Anyone can view approved artists
CREATE POLICY "Anyone can view approved artists"
    ON public.artists FOR SELECT
    USING (application_status = 'approved');

-- Users can view their own application
CREATE POLICY "Users can view own application"
    ON public.artists FOR SELECT
    USING (auth.uid() = user_id);

-- Users can insert their own application
CREATE POLICY "Users can create own application"
    ON public.artists FOR INSERT
    WITH CHECK (auth.uid() = user_id);

-- Artists can update their own profile
CREATE POLICY "Artists can update own profile"
    ON public.artists FOR UPDATE
    USING (auth.uid() = user_id AND application_status = 'approved');

-- =====================================================
-- PORTFOLIO FILES TABLE
-- =====================================================
CREATE TABLE public.portfolio_files (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    artist_id UUID NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL,
    file_type TEXT NOT NULL CHECK (file_type IN ('image', 'video')),
    file_size INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable Row Level Security
ALTER TABLE public.portfolio_files ENABLE ROW LEVEL SECURITY;

-- Anyone can view portfolio files of approved artists
CREATE POLICY "Anyone can view approved artist portfolios"
    ON public.portfolio_files FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.artists 
            WHERE artists.id = portfolio_files.artist_id 
            AND artists.application_status = 'approved'
        )
    );

-- Users can view their own portfolio files
CREATE POLICY "Users can view own portfolio"
    ON public.portfolio_files FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.artists 
            WHERE artists.id = portfolio_files.artist_id 
            AND artists.user_id = auth.uid()
        )
    );

-- =====================================================
-- ADMINS TABLE
-- =====================================================
CREATE TABLE public.admins (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'moderator' 
        CHECK (role IN ('super-admin', 'moderator')),
    permissions TEXT[] DEFAULT ARRAY[]::TEXT[],
    is_active BOOLEAN DEFAULT true,
    last_login TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable Row Level Security
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

-- Only admins can view admin table
CREATE POLICY "Admins can view admins"
    ON public.admins FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.admins 
            WHERE admins.id = auth.uid()
        )
    );

-- =====================================================
-- COMMISSIONS TABLE
-- =====================================================
CREATE TABLE public.commissions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_id UUID NOT NULL REFERENCES auth.users(id),
    artist_id UUID NOT NULL REFERENCES public.artists(id),
    
    -- Commission Details
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('portrait', 'home-decor', 'office-art', 'custom')),
    size TEXT NOT NULL,
    budget DECIMAL(10,2) NOT NULL CHECK (budget > 0),
    agreed_price DECIMAL(10,2),
    
    -- Timeline
    deadline TIMESTAMP WITH TIME ZONE NOT NULL,
    estimated_completion_date TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    
    -- Status
    status TEXT NOT NULL DEFAULT 'pending' 
        CHECK (status IN ('pending', 'accepted', 'in-progress', 'review', 'revision', 'completed', 'cancelled', 'rejected')),
    
    -- Payment
    payment_status TEXT NOT NULL DEFAULT 'unpaid'
        CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'refunded')),
    
    cancellation_reason TEXT,
    rejection_reason TEXT,
    
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Enable Row Level Security
ALTER TABLE public.commissions ENABLE ROW LEVEL SECURITY;

-- Clients can view their own commissions
CREATE POLICY "Clients can view own commissions"
    ON public.commissions FOR SELECT
    USING (auth.uid() = client_id);

-- Artists can view commissions for them
CREATE POLICY "Artists can view their commissions"
    ON public.commissions FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.artists 
            WHERE artists.id = commissions.artist_id 
            AND artists.user_id = auth.uid()
        )
    );

-- =====================================================
-- INDEXES for Performance
-- =====================================================
CREATE INDEX idx_artists_user_id ON public.artists(user_id);
CREATE INDEX idx_artists_status ON public.artists(application_status);
CREATE INDEX idx_artists_rating ON public.artists(rating DESC);
CREATE INDEX idx_portfolio_files_artist ON public.portfolio_files(artist_id);
CREATE INDEX idx_commissions_client ON public.commissions(client_id);
CREATE INDEX idx_commissions_artist ON public.commissions(artist_id);
CREATE INDEX idx_commissions_status ON public.commissions(status);

-- =====================================================
-- FUNCTIONS AND TRIGGERS
-- =====================================================

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply trigger to tables
CREATE TRIGGER update_user_profiles_updated_at BEFORE UPDATE ON public.user_profiles
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_artists_updated_at BEFORE UPDATE ON public.artists
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_admins_updated_at BEFORE UPDATE ON public.admins
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_commissions_updated_at BEFORE UPDATE ON public.commissions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Function to create user profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.user_profiles (id, full_name, role)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', 'User'),
        'client'
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger to auto-create profile on user signup
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- =====================================================
-- STORAGE BUCKETS for File Uploads
-- =====================================================
-- Run these in Supabase Dashboard -> Storage

-- Portfolio bucket for artist portfolios
-- INSERT INTO storage.buckets (id, name, public) VALUES ('portfolios', 'portfolios', true);

-- Profile images bucket
-- INSERT INTO storage.buckets (id, name, public) VALUES ('profiles', 'profiles', true);

-- Storage policies will need to be set in Supabase Dashboard

-- =====================================================
-- ARTIST SUBSCRIPTION PLANS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS public.subscription_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    slug TEXT NOT NULL UNIQUE CHECK (slug IN ('free', 'reva_pro', 'reva_premium')),
    name TEXT NOT NULL,
    description TEXT DEFAULT '',
    price_ngn NUMERIC(12,2),
    duration_days INTEGER CHECK (duration_days IS NULL OR duration_days > 0),
    commission_rate_percent NUMERIC(5,2),
    benefits JSONB NOT NULL DEFAULT '[]'::jsonb,
    limitations JSONB NOT NULL DEFAULT '[]'::jsonb,
    permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_free BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    coming_soon BOOLEAN NOT NULL DEFAULT false,
    is_launched BOOLEAN NOT NULL DEFAULT true,
    coming_soon_message TEXT DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 1,
    updated_by UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view subscription plans"
    ON public.subscription_plans FOR SELECT
    USING (true);

-- =====================================================
-- ARTIST SUBSCRIPTIONS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS public.artist_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    artist_id UUID NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    plan_id UUID REFERENCES public.subscription_plans(id),
    plan_slug TEXT NOT NULL CHECK (plan_slug IN ('free', 'reva_pro', 'reva_premium')),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active', 'trialing', 'cancelled', 'expired', 'pending')),
    is_trial BOOLEAN NOT NULL DEFAULT false,
    trial_used BOOLEAN NOT NULL DEFAULT false,
    trial_start_date TIMESTAMP WITH TIME ZONE,
    trial_expiry_date TIMESTAMP WITH TIME ZONE,
    trial_welcome_acknowledged_at TIMESTAMP WITH TIME ZONE,
    downgraded_from_trial_at TIMESTAMP WITH TIME ZONE,
    start_date TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    expiry_date TIMESTAMP WITH TIME ZONE,
    auto_renew BOOLEAN NOT NULL DEFAULT true,
    cancel_at_period_end BOOLEAN NOT NULL DEFAULT false,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    last_payment_reference TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(artist_id)
);

ALTER TABLE public.artist_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Artists can view own subscription"
    ON public.artist_subscriptions FOR SELECT
    USING (auth.uid() = user_id);

-- =====================================================
-- SUBSCRIPTION PAYMENTS TABLE (ISOLATED FROM COMMISSIONS)
-- =====================================================
CREATE TABLE IF NOT EXISTS public.subscription_payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    reference TEXT NOT NULL UNIQUE,
    artist_id UUID NOT NULL REFERENCES public.artists(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    plan_id UUID REFERENCES public.subscription_plans(id),
    plan_slug TEXT NOT NULL CHECK (plan_slug IN ('free', 'reva_pro', 'reva_premium')),
    amount_ngn NUMERIC(12,2) NOT NULL CHECK (amount_ngn > 0),
    currency TEXT NOT NULL DEFAULT 'NGN',
    status TEXT NOT NULL DEFAULT 'awaiting_paystack_confirmation'
        CHECK (status IN ('awaiting_paystack_confirmation', 'confirmed', 'failed')),
    provider_name TEXT NOT NULL DEFAULT 'Paystack',
    paystack_transaction_id TEXT,
    paystack_channel TEXT,
    paystack_access_code TEXT,
    authorization_url TEXT,
    confirmed_via TEXT,
    period_start TIMESTAMP WITH TIME ZONE,
    period_end TIMESTAMP WITH TIME ZONE,
    paid_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Artists can view own subscription payments"
    ON public.subscription_payments FOR SELECT
    USING (auth.uid() = user_id);

-- =====================================================
-- SUBSCRIPTION SETTINGS TABLE
-- =====================================================
CREATE TABLE IF NOT EXISTS public.subscription_settings (
    id TEXT PRIMARY KEY DEFAULT 'default',
    auto_assign_free_on_approval BOOLEAN NOT NULL DEFAULT true,
    allow_self_downgrade BOOLEAN NOT NULL DEFAULT true,
    grace_period_days INTEGER NOT NULL DEFAULT 0 CHECK (grace_period_days >= 0),
    renewal_reminder_days INTEGER NOT NULL DEFAULT 5 CHECK (renewal_reminder_days >= 0),
    trial_enabled BOOLEAN NOT NULL DEFAULT true,
    trial_duration_days INTEGER NOT NULL DEFAULT 30 CHECK (trial_duration_days > 0),
    updated_by UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE public.subscription_settings ENABLE ROW LEVEL SECURITY;

-- Non-destructive incremental column upgrades for existing deployments
ALTER TABLE public.subscription_plans ADD COLUMN IF NOT EXISTS commission_rate_percent NUMERIC(5,2);
ALTER TABLE public.artist_subscriptions ADD COLUMN IF NOT EXISTS is_trial BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.artist_subscriptions ADD COLUMN IF NOT EXISTS trial_used BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.artist_subscriptions ADD COLUMN IF NOT EXISTS trial_start_date TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.artist_subscriptions ADD COLUMN IF NOT EXISTS trial_expiry_date TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.artist_subscriptions ADD COLUMN IF NOT EXISTS trial_welcome_acknowledged_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.artist_subscriptions ADD COLUMN IF NOT EXISTS downgraded_from_trial_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.artist_subscriptions DROP CONSTRAINT IF EXISTS artist_subscriptions_status_check;
ALTER TABLE public.artist_subscriptions ADD CONSTRAINT artist_subscriptions_status_check CHECK (status IN ('active', 'trialing', 'cancelled', 'expired', 'pending'));
ALTER TABLE public.subscription_settings ADD COLUMN IF NOT EXISTS trial_enabled BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.subscription_settings ADD COLUMN IF NOT EXISTS trial_duration_days INTEGER NOT NULL DEFAULT 30;

CREATE INDEX IF NOT EXISTS idx_artist_subscriptions_artist ON public.artist_subscriptions(artist_id);
CREATE INDEX IF NOT EXISTS idx_artist_subscriptions_plan ON public.artist_subscriptions(plan_slug);
CREATE INDEX IF NOT EXISTS idx_subscription_payments_artist ON public.subscription_payments(artist_id);
CREATE INDEX IF NOT EXISTS idx_subscription_payments_ref ON public.subscription_payments(reference);

CREATE TRIGGER update_subscription_plans_updated_at BEFORE UPDATE ON public.subscription_plans
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_artist_subscriptions_updated_at BEFORE UPDATE ON public.artist_subscriptions
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_subscription_payments_updated_at BEFORE UPDATE ON public.subscription_payments
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_subscription_settings_updated_at BEFORE UPDATE ON public.subscription_settings
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

