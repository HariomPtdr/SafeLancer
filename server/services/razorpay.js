const crypto = require('crypto');

let client = null;
function getRazorpay() {
  if (!client) {
    const Razorpay = require('razorpay');
    client = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
  }
  return client;
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

// Checkout handler signature: HMAC_SHA256(order_id|payment_id, key_secret)
function verifyPaymentSignature(orderId, paymentId, signature) {
  if (!orderId || !paymentId || !signature || !process.env.RAZORPAY_KEY_SECRET) return false;
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqualHex(expected, signature);
}

// Webhook signature: HMAC_SHA256(raw_body, webhook_secret)
function verifyWebhookSignature(rawBody, signature) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  return safeEqualHex(expected, signature);
}

// Verifies a checkout response belongs to the order we created for this entity.
// Returns an error message, or null when the payment is genuine.
function checkCheckoutResponse(body, expectedOrderId) {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body || {};
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) return 'Missing payment fields';
  if (!expectedOrderId || razorpay_order_id !== expectedOrderId) return 'Payment does not match this order';
  if (!verifyPaymentSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) return 'Invalid payment signature';
  return null;
}

// Bank/UPI payouts need RazorpayX (separate activation) and its account number.
// Without it, freelancer earnings stay in the in-app wallet.
function payoutsEnabled() {
  return Boolean(process.env.RAZORPAY_ACCOUNT_NUMBER);
}

// Readable message from a Razorpay SDK error ({ error: { description } }) or an axios error.
function razorpayErrorMessage(err, fallback = 'Razorpay request failed') {
  return err?.error?.description || err?.response?.data?.error?.description || err?.message || fallback;
}

module.exports = { getRazorpay, verifyPaymentSignature, verifyWebhookSignature, checkCheckoutResponse, payoutsEnabled, razorpayErrorMessage };
