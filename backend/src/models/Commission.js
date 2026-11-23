const mongoose = require('mongoose');

const commissionSchema = new mongoose.Schema({
  client: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  artist: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Artist',
    required: true
  },
  
  // Commission Details
  title: {
    type: String,
    required: [true, 'Commission title is required']
  },
  description: {
    type: String,
    required: [true, 'Description is required']
  },
  category: {
    type: String,
    enum: ['portrait', 'home-decor', 'office-art', 'custom'],
    required: true
  },
  referenceImages: [{
    type: String
  }],
  
  // Size and Pricing
  size: {
    type: String,
    required: [true, 'Size is required']
  },
  budget: {
    type: Number,
    required: [true, 'Budget is required'],
    min: [0, 'Budget must be positive']
  },
  agreedPrice: Number,
  
  // Timeline
  deadline: {
    type: Date,
    required: [true, 'Deadline is required']
  },
  estimatedCompletionDate: Date,
  completedAt: Date,
  
  // Status
  status: {
    type: String,
    enum: ['pending', 'accepted', 'in-progress', 'review', 'revision', 'completed', 'cancelled', 'rejected'],
    default: 'pending'
  },
  
  // Communication
  messages: [{
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: 'messages.senderModel'
    },
    senderModel: {
      type: String,
      enum: ['User', 'Artist']
    },
    message: String,
    attachment: String,
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  
  // Progress Updates
  progressUpdates: [{
    message: String,
    images: [String],
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  
  // Payment
  paymentStatus: {
    type: String,
    enum: ['unpaid', 'partial', 'paid', 'refunded'],
    default: 'unpaid'
  },
  paymentDetails: {
    amount: Number,
    method: String,
    reference: String,
    paidAt: Date
  },
  
  // Review
  review: {
    rating: {
      type: Number,
      min: 1,
      max: 5
    },
    comment: String,
    createdAt: Date
  },
  
  cancellationReason: String,
  rejectionReason: String,
  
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
commissionSchema.index({ client: 1, status: 1 });
commissionSchema.index({ artist: 1, status: 1 });
commissionSchema.index({ status: 1 });
commissionSchema.index({ createdAt: -1 });

const Commission = mongoose.model('Commission', commissionSchema);

module.exports = Commission;
