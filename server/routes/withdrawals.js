const express = require('express');
const router = express.Router();
const Withdrawal = require('../models/Withdrawal');
const User = require('../models/User');
const Portfolio = require('../models/Portfolio');
const auth = require('../middleware/auth');
const { payoutsEnabled } = require('../services/razorpay');

const MIN_WITHDRAWAL = 100;

const isAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admin access required' });
  next();
};
const isFreelancer = (req, res, next) => {
  if (req.user.role !== 'freelancer') return res.status(403).json({ message: 'Freelancers only' });
  next();
};

// Wallet money is reserved (debited) when the request is made, so the same balance
// can't be requested twice. Rejecting or cancelling a pending request credits it back.
async function refund(withdrawal) {
  await User.updateOne({ _id: withdrawal.freelancer }, { $inc: { walletBalance: withdrawal.amount } });
}

// GET /api/withdrawals/my — freelancer: wallet balance, withdrawal history, whether withdrawing is possible
router.get('/my', auth, isFreelancer, async (req, res) => {
  try {
    const [user, withdrawals, portfolio] = await Promise.all([
      User.findById(req.user.id, 'walletBalance'),
      Withdrawal.find({ freelancer: req.user.id }).sort({ createdAt: -1 }).limit(50),
      Portfolio.findOne({ user: req.user.id }, 'paymentVerified payoutDetailsAdded'),
    ]);
    res.json({
      walletBalance: user?.walletBalance || 0,
      minAmount: MIN_WITHDRAWAL,
      automaticPayouts: payoutsEnabled(),
      payoutVerified: Boolean(portfolio?.payoutDetailsAdded && portfolio?.paymentVerified),
      withdrawals,
    });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/withdrawals — freelancer: request a withdrawal { amount }
router.post('/', auth, isFreelancer, async (req, res) => {
  try {
    if (payoutsEnabled()) {
      return res.status(400).json({ message: 'Payouts are sent to your account automatically when milestones are released.' });
    }
    const amount = Math.floor(Number(req.body.amount));
    if (!Number.isFinite(amount) || amount < MIN_WITHDRAWAL) {
      return res.status(400).json({ message: `Minimum withdrawal is ₹${MIN_WITHDRAWAL}` });
    }

    const portfolio = await Portfolio.findOne({ user: req.user.id });
    if (!portfolio?.payoutDetailsAdded || !portfolio.paymentVerified) {
      return res.status(400).json({ message: 'Add and verify a payout account first' });
    }
    if (await Withdrawal.exists({ freelancer: req.user.id, status: 'pending' })) {
      return res.status(400).json({ message: 'You already have a withdrawal in progress' });
    }

    // Atomically reserve the money only if the balance covers it
    const debited = await User.findOneAndUpdate(
      { _id: req.user.id, walletBalance: { $gte: amount } },
      { $inc: { walletBalance: -amount } },
      { new: true, projection: 'walletBalance' }
    );
    if (!debited) return res.status(400).json({ message: 'Amount is more than your wallet balance' });

    try {
      const withdrawal = await Withdrawal.create({
        freelancer: req.user.id,
        amount,
        payoutMethod: portfolio.payoutMethod,
        upiId: portfolio.payoutMethod === 'upi' ? portfolio.upiId : '',
        bankAccountNumber: portfolio.payoutMethod === 'bank' ? portfolio.bankAccountNumber : '',
        ifscCode: portfolio.payoutMethod === 'bank' ? portfolio.ifscCode : '',
        accountHolderName: portfolio.payoutMethod === 'bank' ? portfolio.accountHolderName : '',
      });
      res.status(201).json({ withdrawal, walletBalance: debited.walletBalance });
    } catch (err) {
      await User.updateOne({ _id: req.user.id }, { $inc: { walletBalance: amount } });
      throw err;
    }
  } catch (err) {
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});

// POST /api/withdrawals/:id/cancel — freelancer: cancel own pending request
router.post('/:id/cancel', auth, isFreelancer, async (req, res) => {
  try {
    const w = await Withdrawal.findOneAndUpdate(
      { _id: req.params.id, freelancer: req.user.id, status: 'pending' },
      { $set: { status: 'cancelled', processedAt: new Date() } },
      { new: true }
    );
    if (!w) return res.status(400).json({ message: 'Only pending withdrawals can be cancelled' });
    await refund(w);
    res.json({ withdrawal: w });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// GET /api/withdrawals/admin?status=pending — admin: withdrawal requests with freelancer info
router.get('/admin', auth, isAdmin, async (req, res) => {
  try {
    const filter = ['pending', 'paid', 'rejected', 'cancelled'].includes(req.query.status) ? { status: req.query.status } : {};
    const [withdrawals, pendingCount] = await Promise.all([
      Withdrawal.find(filter).sort({ createdAt: -1 }).limit(200).populate('freelancer', 'name email walletBalance'),
      Withdrawal.countDocuments({ status: 'pending' }),
    ]);
    // Pending first (oldest first, so nobody waits longest), then everything else newest first
    const pending = withdrawals.filter(w => w.status === 'pending').reverse();
    const done = withdrawals.filter(w => w.status !== 'pending');
    res.json({ withdrawals: [...pending, ...done], pendingCount });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/withdrawals/:id/mark-paid — admin: record that the money was sent { reference }
router.post('/:id/mark-paid', auth, isAdmin, async (req, res) => {
  try {
    const reference = String(req.body.reference || '').trim();
    if (reference.length < 4) return res.status(400).json({ message: 'Enter the UPI / bank transfer reference (UTR)' });
    const w = await Withdrawal.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      { $set: { status: 'paid', reference: reference.slice(0, 64), processedBy: req.user.id, processedAt: new Date() } },
      { new: true }
    );
    if (!w) return res.status(400).json({ message: 'This request is no longer pending' });
    res.json({ withdrawal: w });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// POST /api/withdrawals/:id/reject — admin: reject and return the money to the wallet { note }
router.post('/:id/reject', auth, isAdmin, async (req, res) => {
  try {
    const note = String(req.body.note || '').trim();
    if (!note) return res.status(400).json({ message: 'Give a reason so the freelancer knows what to fix' });
    const w = await Withdrawal.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      { $set: { status: 'rejected', adminNote: note.slice(0, 300), processedBy: req.user.id, processedAt: new Date() } },
      { new: true }
    );
    if (!w) return res.status(400).json({ message: 'This request is no longer pending' });
    await refund(w);
    res.json({ withdrawal: w });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
