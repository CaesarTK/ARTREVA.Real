const mongoose = require('mongoose');
require('dotenv').config();
const { Admin } = require('../models');

const seedAdmin = async () => {
  try {
    // Connect to database
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('Connected to database');

    // Check if admin already exists
    const existingAdmin = await Admin.findOne({ email: 'admin@artreva.com' });
    
    if (existingAdmin) {
      console.log('Admin account already exists!');
      console.log('Email: admin@artreva.com');
      process.exit(0);
    }

    // Create admin
    const admin = await Admin.create({
      fullName: 'Artreva Admin',
      email: 'admin@artreva.com',
      password: 'Admin@123',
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
    console.log('Password: Admin@123');
    console.log('Role:', admin.role);
    console.log('═══════════════════════════════════');
    console.log('\n⚠️  Please change the default password after first login!\n');

    process.exit(0);
  } catch (error) {
    console.error('Error seeding admin:', error);
    process.exit(1);
  }
};

seedAdmin();
