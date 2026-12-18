// Booking deposits (#101 phase C). The money goes through the ONE shared sandbox checkout (#78);
// this file is only what happens to the booking once that payment is confirmed. It registers the
// "booking_deposit" purpose (bottom of this file), whose paid step runs only after the backend
// validated the payment with SSLCOMMERZ (#79), the same pattern as contributionPayments.js.
//
// - The amount is depositFor(price) from utils/bookings.js, worked out here, never sent by the browser.
// - Safe to repeat: a repeated callback or IPN finds the deposit already recorded by that payment.
// - One payment records at most one deposit (unique deposit.tranId); a booking takes one deposit.
// - A payment for a booking that is no longer active is kept paid for review: the error is thrown
//   so the checkout saves it as the payment's fulfillmentError.
const Booking = require("../models/Booking");
const Provider = require("../models/Provider");
const { ApiError } = require("./apiResponse");
const checkout = require("./checkout");
const { depositFor, historyEntry, notifySafely } = require("./bookings");

const { ACTIVE_STATUSES } = Booking;
const PURPOSE = "booking_deposit";

const notActive = (booking) => new ApiError(409, "BOOKING_NOT_ACTIVE",
  `This booking is already ${booking.status}, so the deposit was not recorded. Refund it or review it by hand.`);
const alreadyPaid = () => new ApiError(409, "DEPOSIT_ALREADY_PAID", "A deposit is already paid for this booking.");

// Opens the deposit payment page for the host's own pending or confirmed booking. -> { url, payment }
async function startDepositCheckout(user, booking) {
  if (!ACTIVE_STATUSES.includes(booking.status)) throw notActive(booking);
  if (booking.deposit && booking.deposit.tranId) throw alreadyPaid();
  return checkout.startCheckout({
    user,
    purpose: PURPOSE,
    refId: booking._id,
    amountBdt: depositFor(booking.price),
    productName: `Booking deposit for ${booking.date} (${booking.shift})`
  });
}

// The paid step: records the deposit on the booking once. Returns { booking, alreadyRecorded }.
async function confirmBookingDeposit(payment) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const booking = await Booking.findById(payment.refId);
    if (!booking) throw new ApiError(404, "BOOKING_NOT_FOUND", "Booking not found.");
    if (booking.deposit.tranId === payment.tranId) return { booking, alreadyRecorded: true };
    if (booking.deposit.tranId) throw alreadyPaid();
    if (!ACTIVE_STATUSES.includes(booking.status)) throw notActive(booking);

    let updated;
    try {
      // Only a still active booking without a deposit changes, so simultaneous callbacks record it once.
      updated = await Booking.findOneAndUpdate(
        { _id: booking._id, status: booking.status, "deposit.tranId": null },
        {
          $set: { deposit: { amountBdt: payment.amountBdt, tranId: payment.tranId, paidAt: payment.paidAt || new Date() } },
          $push: { history: historyEntry({ action: "deposit_paid", from: booking.status, to: booking.status, user: { _id: payment.user, role: "host" }, note: `BDT ${payment.amountBdt}` }) }
        },
        { new: true, runValidators: true }
      );
    } catch (error) {
      if (error.code === 11000) throw new ApiError(409, "PAYMENT_ALREADY_USED", "This payment already paid another booking's deposit.");
      throw error;
    }
    if (updated) {
      const provider = await Provider.findById(updated.provider).select("owner");
      if (provider) await notifySafely(provider.owner, `A deposit of BDT ${payment.amountBdt} was paid for the booking on ${updated.date} (${updated.shift}).`);
      return { booking: updated, alreadyRecorded: false };
    }
    // Someone changed the booking in between: read it again and decide once more.
  }
  throw new ApiError(409, "BOOKING_CHANGED", "This booking kept changing; the deposit was kept for review.");
}

checkout.registerPurpose(PURPOSE, {
  onPaid: confirmBookingDeposit,
  returnPath: (payment) => `/bookings/${payment.refId}`
});

module.exports = { startDepositCheckout, confirmBookingDeposit };
