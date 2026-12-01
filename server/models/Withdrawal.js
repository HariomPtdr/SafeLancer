const mongoose = require('mongoose');

// A freelancer's request to move money out of their SafeLancer wallet.
// Paid manually by an admin (UPI / bank transfer) while RazorpayX payouts aren't available.
const withdrawalSchema = new mongoose.Schema({
  freelancer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['pending', 'paid', 'rejected', 'cancelled'], default: 'pending' },

  // Snapshot of where to send the money, taken when the request is made
  payoutMethod: { type: String, enum: ['upi', 'bank'], required: true },
  upiId: { type: String, default: '' },
  bankAccountNumber: { type: String, default: '' },
  ifscCode: { type: String, default: '' },
  accountHolderName: { type: String, default: '' },

  reference: { type: String, default: '' },   // UTR / UPI reference entered by the admin
  adminNote: { type: String, default: '' },   // reason when rejected
  processedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  processedAt: { type: Date },
}, { timestamps: true });

withdrawalSchema.index({ freelancer: 1, createdAt: -1 });
withdrawalSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model('Withdrawal', withdrawalSchema);
