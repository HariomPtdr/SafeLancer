import { usePaymentMode } from '../utils/razorpay'

const MODES = {
  demo: {
    label: 'Demo mode',
    hint: 'Payments are simulated. No money moves.',
    cls: 'bg-amber-50 text-amber-800 ring-amber-200',
  },
  test: {
    label: 'Razorpay test mode',
    hint: 'Use card 4111 1111 1111 1111 or UPI success@razorpay. No real money moves.',
    cls: 'bg-blue-50 text-blue-700 ring-blue-200',
  },
  live: {
    label: 'Secured by Razorpay',
    hint: 'Payments are processed by Razorpay and held in escrow.',
    cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
}

const LockIcon = () => (
  <svg className="h-3.5 w-3.5 flex-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V7a4.5 4.5 0 10-9 0v3.5m-.75 10.5h10.5a2.25 2.25 0 002.25-2.25v-6a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6A2.25 2.25 0 006.75 21z" />
  </svg>
)

/** Small pill showing whether payments are simulated, in Razorpay test mode, or live. */
export default function PaymentModeBadge({ withHint = false, className = '' }) {
  const mode = usePaymentMode()
  if (!mode) return null
  const m = MODES[mode]
  return (
    <div className={className}>
      <span title={m.hint} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${m.cls}`}>
        <LockIcon />{m.label}
      </span>
      {withHint && <p className="mt-1.5 text-xs text-slate-500">{m.hint}</p>}
    </div>
  )
}
