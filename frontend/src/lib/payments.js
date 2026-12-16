// The shared checkout's result pages (#78): /payment/success, /payment/failed, /payment/cancelled.
// SSLCOMMERZ sends the browser back to the backend, which redirects here with ?tran=<tranId>.
// What actually happened comes from GET /api/payments/:tranId: only the backend's check with
// SSLCOMMERZ (#79) marks a payment paid, never the page the browser lands on.

export const PAYMENT_PURPOSE_LABELS = {
  subscription: 'Plan',
  contribution: 'Contribution',
  booking_deposit: 'Booking deposit',
}

// What to tell the payer. `result` is the page (success | failed | cancelled); `payment` is what the
// server says, or null if it couldn't be loaded. -> { tone, title, text, waiting }
// waiting: the server hasn't confirmed it yet, so ask again in a moment.
export function paymentOutcome(result, payment) {
  const status = payment ? payment.status : null
  if (status === 'paid') {
    return { tone: 'success', title: 'Payment received', text: 'Your payment was confirmed. Thank you!', waiting: false }
  }
  if (status === 'cancelled' || (!payment && result === 'cancelled')) {
    return { tone: 'neutral', title: 'Payment cancelled', text: 'You cancelled the payment. No money was taken. You can try again.', waiting: false }
  }
  if (status === 'failed' || (!payment && result === 'failed')) {
    const reason = payment && payment.failureReason ? ` ${payment.failureReason}` : ''
    return { tone: 'error', title: 'Payment failed', text: `The payment didn't go through.${reason} No money was taken. You can try again.`, waiting: false }
  }
  if (status === 'initiated' && result === 'success') {
    return { tone: 'waiting', title: 'Confirming your payment…', text: 'We are checking the payment with the bank. This usually takes a few seconds.', waiting: true }
  }
  if (status === 'initiated') {
    return { tone: 'neutral', title: 'Payment not finished', text: "This payment wasn't completed. No money was taken.", waiting: false }
  }
  return { tone: 'error', title: 'Payment not found', text: "We couldn't find this payment. If money was taken, it will show up on the page you paid from.", waiting: false }
}
