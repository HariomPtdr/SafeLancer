const express = require('express');
const router = express.Router();
const { verifyWebhookSignature } = require('../services/razorpay');
const { applyPayment } = require('../services/paymentEvents');

// POST /api/payments/webhook — Razorpay server-to-server events.
// Mounted with express.raw() so the signature is checked against the exact bytes Razorpay sent.
// Safety net for when the client closes the browser after paying, before the checkout handler runs.
router.post('/webhook', async (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!verifyWebhookSignature(rawBody, req.get('X-Razorpay-Signature'))) {
    return res.status(400).json({ message: 'Invalid webhook signature' });
  }

  let event;
  try { event = JSON.parse(rawBody.toString('utf8')); } catch { return res.status(400).json({ message: 'Bad JSON' }); }

  try {
    if (event.event === 'payment.captured' || event.event === 'order.paid') {
      const payment = event.payload?.payment?.entity;
      const orderId = payment?.order_id || event.payload?.order?.entity?.id;
      if (orderId && payment?.id) {
        const result = await applyPayment(orderId, payment.id);
        console.log(`Razorpay webhook ${event.event}: order ${orderId} → ${result.type}`);
      }
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Razorpay webhook error:', err.message);
    // 5xx makes Razorpay retry later
    res.status(500).json({ message: 'Webhook processing failed' });
  }
});

module.exports = router;
