const mongoose = require('mongoose');

const artistSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },
  // Personal Information
  phoneNumber: {
    type: String,
    required: [true, 'Phone number is required']
  },
  state: {
    type: String,
    required: [true, 'State is required']
  },
  address: {
    type: String,
    required: [true, 'Address is required']
  },
  
  // Experience
  yearsOfExperience: {
    type: Number,
    required: [true, 'Years of experience is required'],
    min: [0, 'Years of experience cannot be negative']
  },
  completedOrders: {
    type: Number,
    required: [true, 'Number of completed orders is required'],
    min: [0, 'Completed orders cannot be negative']
  },
  
  // Portfolio
  portfolioImages: [{
    type: String,
    required: true
  }],
  portfolioVideos: [{
    type: String
  }],
  
  // Bank Details
  bankName: {
    type: String,
    required: [true, 'Bank name is required']
  },
  accountNumber: {
    type: String,
    required: [true, 'Account number is required'],
    match: [/^\d{10}$/, 'Account number must be 10 digits']
  },
  accountName: {
    type: String,
    required: [true, 'Account name is required']
  },
  
  // Agreement
  signature: {
    type: String,
    required: [true, 'Signature is required']
  },
  
  // Status
  applicationStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  },
  rejectionReason: String,
  approvedAt: Date,
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin'
  },
  
  // Profile (after approval)
  bio: String,
  specialties: [String],
  rating: {
    type: Number,
    default: 0,
    min: 0,
    max: 5
  },
  totalReviews: {
    type: Number,
    default: 0
  },
  totalCommissions: {
    type: Number,
    default: 0
  },
  isAvailable: {
    type: Boolean,
    default: true
  },
  
  createdAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Indexes
artistSchema.index({ user: 1 });
artistSchema.index({ applicationStatus: 1 });
artistSchema.index({ rating: -1 });

const Artist = mongoose.model('Artist', artistSchema);

module.exports = Artist;
