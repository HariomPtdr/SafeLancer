// Applies a confirmed Razorpay payment to the thing it paid for.
// Called from both the checkout handler (verify endpoints) and the webhook,
// so every function here must be idempotent.
const Milestone = require('../models/Milestone');
const Contract = require('../models/Contract');
const Job = require('../models/Job');
const User = require('../models/User');
const { milestoneTransition } = require('./stateMachine');

async function markMilestonePaid(orderId, paymentId) {
  // Atomically claim the payment so concurrent handler + webhook calls don't double-apply
  const milestone = await Milestone.findOneAndUpdate(
    { razorpayOrderId: orderId, razorpayPaymentId: { $in: [null, ''] } },
    { $set: { razorpayPaymentId: paymentId, fundedAt: new Date() } },
    { new: true }
  );
  if (!milestone) return Milestone.findOne({ razorpayOrderId: orderId });

  if (milestone.status === 'pending_deposit') await milestoneTransition(milestone._id, 'funded');

  if (milestone.isAdvance) {
    const contract = await Contract.findByIdAndUpdate(milestone.contract, { status: 'active' }, { new: true });
    if (contract) await Job.findByIdAndUpdate(contract.job, { status: 'in_progress' });
  }
  return Milestone.findById(milestone._id);
}

async function markPenaltyPaid(orderId) {
  return User.findOneAndUpdate(
    { penaltyOrderId: orderId },
    { $set: { penaltyDue: 0, isBanned: false, banReason: '', penaltyOrderId: '' } },
    { new: true }
  ).select('-password');
}

// Dispatch by order id — used by the webhook, which only knows the order.
async function applyPayment(orderId, paymentId) {
  if (await Milestone.exists({ razorpayOrderId: orderId })) return { type: 'milestone', doc: await markMilestonePaid(orderId, paymentId) };
  if (await User.exists({ penaltyOrderId: orderId })) return { type: 'penalty', doc: await markPenaltyPaid(orderId) };
  return { type: 'unknown' };
}

module.exports = { markMilestonePaid, markPenaltyPaid, applyPayment };
