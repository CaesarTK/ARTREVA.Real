const mongoose = require('mongoose');
require('dotenv').config();
const { Admin } = require('../models');

const seedAdmin = async () => {
  try {
    // Connect to database
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to database');

    const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@artreva.com').trim().toLowerCase();
    const adminPassword = process.env.SEED_ADMIN_PASSWORD || '';
    if (!adminPassword || adminPassword.length < 8) {
      console.error('Error: SEED_ADMIN_PASSWORD environment variable (min 8 characters) is required.');
      process.exit(1);
    }

    // Check if admin already exists
    const existingAdmin = await Admin.findOne({ email: adminEmail });
    
    if (existingAdmin) {
      console.log('Admin account already exists!');
      console.log('Email:', adminEmail);
      process.exit(0);
    }

    // Create admin
    const admin = await Admin.create({
      fullName: 'Artreva Admin',
      email: adminEmail,
      password: adminPassword,
      role: 'super-admin',
      permissions: [
        'manage-artists',
        'manage-commissions',
        'manage-users',
        'send-announcements',
        'send-notifications',
        'view-analytics',
        'manage-admins'
      ],
      isActive: true
    });

    console.log('\n✅ Admin account created successfully!');
    console.log('═══════════════════════════════════');
    console.log('Email:', admin.email);
    console.log('Role:', admin.role);
    console.log('═══════════════════════════════════');

    process.exit(0);
  } catch (error) {
    console.error('Error seeding admin:', error);
    process.exit(1);
  }
};

seedAdmin();
