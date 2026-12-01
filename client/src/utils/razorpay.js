// Shared Razorpay checkout logic. Every payment in the app goes through here so the
// demo/test/live handling and the "paid but still confirming" cases behave the same everywhere.
import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../api'

const THEME = { color: '#EA580C' }

export function loadRazorpay() {
  return new Promise(resolve => {
    if (window.Razorpay) return resolve(true)
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = () => resolve(true)
    script.onerror = () => resolve(false)
    document.body.appendChild(script)
  })
}

// ── Payment config ({ mode: demo | test | live, payouts }), fetched once per page load ──
let configPromise = null
export function getPaymentConfig() {
  if (!configPromise) {
    configPromise = api.get('/api/payments/config')
      .then(r => r.data || { mode: 'demo' })
      .catch(() => { configPromise = null; return null })
  }
  return configPromise
}
export function usePaymentConfig() {
  const [config, setConfig] = useState(null)
  useEffect(() => { let on = true; getPaymentConfig().then(c => on && setConfig(c)); return () => { on = false } }, [])
  return config
}
export const usePaymentMode = () => usePaymentConfig()?.mode ?? null

export const isDemoOrder = (orderId) => !orderId || orderId.startsWith('order_test_')

/**
 * Opens Razorpay Checkout for an order and resolves with the checkout response.
 * Rejects with { code: 'dismissed' | 'failed' | 'sdk', message }.
 */
export async function openCheckout({ keyId, orderId, amountPaise, name = 'SafeLancer', description, prefill }) {
  if (!(await loadRazorpay())) throw { code: 'sdk', message: 'Could not load Razorpay. Check your connection and try again.' }
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: keyId,
      order_id: orderId,
      ...(amountPaise && { amount: amountPaise }),
      currency: 'INR',
      name,
      description: keyId?.startsWith('rzp_test_') ? `${description} · Test mode` : description,
      prefill,
      theme: THEME,
      handler: resolve,
      modal: { ondismiss: () => reject({ code: 'dismissed', message: 'Payment cancelled' }), confirm_close: true },
    })
    rzp.on('payment.failed', (r) => reject({ code: 'failed', message: r.error?.description || 'Payment failed' }))
    rzp.open()
  })
}

/**
 * Funds a milestone end to end. Resolves with one of:
 *   'funded'      — paid and confirmed (or demo mode, funded instantly)
 *   'confirming'  — money was taken but our confirmation call failed; the webhook will finish it
 *   'already_paid'— an earlier payment for this milestone was found and applied
 *   'cancelled'   — the client closed the checkout
 * Throws { message } for real errors (payment declined, server error).
 */
export async function fundMilestone(milestone, user) {
  let data
  try {
    ({ data } = await api.post(`/api/milestones/${milestone._id}/fund`))
  } catch (err) {
    if (err.response?.status === 409) return 'already_paid'
    throw { message: err.response?.data?.message || 'Could not start the payment' }
  }
  if (isDemoOrder(data.razorpayOrderId)) return 'funded'

  let response
  try {
    response = await openCheckout({
      keyId: data.razorpayKeyId,
      orderId: data.razorpayOrderId,
      name: 'SafeLancer Escrow',
      description: `${milestone.title} · ₹${milestone.amount.toLocaleString('en-IN')} + ₹${(data.clientFee || 0).toLocaleString('en-IN')} fee`,
      prefill: { name: user?.name, email: user?.email },
    })
  } catch (e) {
    if (e.code === 'dismissed') return 'cancelled'
    throw e
  }

  try {
    await api.post(`/api/milestones/${milestone._id}/verify-payment`, response)
    return 'funded'
  } catch {
    return 'confirming'
  }
}

// Toast copy for fundMilestone results, shared by every page that funds milestones.
export const FUND_MESSAGES = {
  funded: { type: 'success', text: 'Payment received. The milestone is funded and held in escrow.' },
  confirming: { type: 'info', text: 'Payment received. We are confirming it with Razorpay, this page will update in a minute.' },
  already_paid: { type: 'info', text: 'This milestone was already paid. Updating…' },
  cancelled: { type: 'info', text: 'Payment cancelled. You can fund it any time from the contract page.' },
}

export function toastFundResult(result) {
  const m = FUND_MESSAGES[result]
  if (!m) return
  if (m.type === 'success') toast.success(m.text)
  else toast(m.text, { icon: 'ℹ️', duration: 5000 })
}
