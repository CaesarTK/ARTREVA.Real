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
