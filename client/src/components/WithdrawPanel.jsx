import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../api'
import { StatusPill, btn, inr, fmtDate } from './ui'

const TONE = { pending: 'orange', paid: 'green', rejected: 'red', cancelled: 'gray' }
const LABEL = { pending: 'Processing', paid: 'Paid', rejected: 'Rejected', cancelled: 'Cancelled' }

const destination = (w) => w.payoutMethod === 'upi' ? w.upiId : `A/c •••• ${w.bankAccountNumber?.slice(-4)}`

/**
 * Freelancer wallet withdrawals. Requests are paid out manually by an admin
 * while automatic (RazorpayX) payouts aren't available.
 */
export default function WithdrawPanel({ payoutVerified, onWalletChange, className = '' }) {
  const [data, setData] = useState(null)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => api.get('/api/withdrawals/my')
    .then(r => { setData(r.data); onWalletChange?.(r.data.walletBalance) })
    .catch(() => setData(d => d || { error: true })), [onWalletChange])

  // Reload when the payout account gets verified on this page
  useEffect(() => { load() }, [load, payoutVerified])

  if (!data) return <section className={`${className} h-40 shimmer-skeleton`} />
  if (data.error) return null

  const { walletBalance, minAmount, automaticPayouts, withdrawals = [] } = data
  const verified = payoutVerified || data.payoutVerified
  const pending = withdrawals.find(w => w.status === 'pending')
  const history = withdrawals.filter(w => w.status !== 'pending').slice(0, 5)
  const value = Math.floor(Number(amount))
  const canSubmit = value >= minAmount && value <= walletBalance && !busy

  const request = async () => {
    setBusy(true)
    try {
      await api.post('/api/withdrawals', { amount: value })
      toast.success(`Withdrawal of ${inr(value)} requested`)
      setAmount('')
      await load()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not request withdrawal')
    } finally { setBusy(false) }
  }

  const cancel = async () => {
    setBusy(true)
    try {
      await api.post(`/api/withdrawals/${pending._id}/cancel`)
      toast.success('Withdrawal cancelled. The money is back in your wallet.')
      await load()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not cancel')
    } finally { setBusy(false) }
  }

  return (
    <section className={className}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">Withdraw earnings</h2>
        <span className="text-sm font-semibold tabular-nums text-slate-900">{inr(walletBalance)}</span>
      </div>
      <p className="mt-0.5 text-xs text-slate-500">Available in your SafeLancer wallet</p>

      {automaticPayouts ? (
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Payouts are sent to your account automatically when a milestone is released.</p>
      ) : pending ? (
        <div className="mt-4 rounded-lg border border-orange-200 bg-orange-50 p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-lg font-bold tabular-nums text-slate-900">{inr(pending.amount)}</span>
            <StatusPill tone="orange">Processing</StatusPill>
          </div>
          <p className="mt-1 text-sm text-slate-700">To <span className="font-mono font-semibold">{destination(pending)}</span></p>
          <p className="mt-2 text-xs text-slate-600">Requested {fmtDate(pending.createdAt)}. Transfers are usually sent within 2 business days.</p>
          <button onClick={cancel} disabled={busy} className={`${btn.secondary} mt-3 w-full`}>{busy ? 'Cancelling…' : 'Cancel request'}</button>
        </div>
      ) : !verified ? (
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Add and verify a payout account below to withdraw your earnings.</p>
      ) : walletBalance < minAmount ? (
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">You can withdraw once your balance reaches {inr(minAmount)}.</p>
      ) : (
        <div className="mt-4">
          <label htmlFor="withdraw-amount" className="text-sm font-medium text-slate-700">Amount</label>
          <div className="mt-1.5 flex items-center rounded-lg border border-slate-300 bg-surface focus-within:border-orange-600 focus-within:ring-1 focus-within:ring-orange-600">
            <span className="pl-3 text-sm text-slate-500">₹</span>
            <input id="withdraw-amount" type="number" inputMode="numeric" min={minAmount} max={walletBalance} step="1"
              value={amount} onChange={e => setAmount(e.target.value)} placeholder={String(walletBalance)}
              className="w-full bg-transparent px-2 py-2 text-sm text-slate-900 outline-none" />
            <button type="button" onClick={() => setAmount(String(walletBalance))} className="mr-1 rounded-md px-2 py-1 text-xs font-semibold text-orange-700 hover:bg-orange-50">Max</button>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {value > walletBalance ? 'More than your wallet balance' : `Minimum ${inr(minAmount)}. Sent to your verified payout account.`}
          </p>
          <button onClick={request} disabled={!canSubmit} className={`${btn.primary} mt-3 w-full`}>{busy ? 'Requesting…' : 'Request withdrawal'}</button>
        </div>
      )}

      {history.length > 0 && (
        <ul className="mt-5 space-y-3 border-t border-slate-200 p-0 pt-4">
          {history.map(w => (
            <li key={w._id} className="list-none">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold tabular-nums text-slate-900">{inr(w.amount)}</p>
                  <p className="truncate text-xs text-slate-500">{fmtDate(w.processedAt || w.createdAt)} · {destination(w)}</p>
                </div>
                <StatusPill tone={TONE[w.status]}>{LABEL[w.status]}</StatusPill>
              </div>
              {w.status === 'paid' && w.reference && <p className="mt-1 text-xs text-slate-500">Ref: <span className="font-mono">{w.reference}</span></p>}
              {w.status === 'rejected' && w.adminNote && <p className="mt-1 text-xs text-red-700">{w.adminNote} · Amount returned to your wallet.</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
