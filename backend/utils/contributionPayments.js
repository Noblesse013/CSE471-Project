// Cash contributions paid online (#97). The money goes through the ONE shared sandbox checkout
// (#78); this file is only what happens to the contribution once that payment is confirmed. It
// registers the "contribution" purpose with the checkout (bottom of this file), whose "paid" step
// runs only after the backend validated the payment with SSLCOMMERZ (#79):
//
//   onPaid(payment) -> confirmContributionPayment({ contributionId: payment.refId, tranId, amountBdt, paidAt })
//
// Rules:
// - Call it only after the backend validated the payment with SSLCOMMERZ. Never because the
//   browser came back to a "success" page: anyone can open that page.
// - It is safe to call again with the same payment. Gateways repeat callbacks (IPN and the
//   success redirect both arrive, and IPN is retried), and every repeat finds the contribution
//   already confirmed by that payment and changes nothing, so the money is counted once.
// - One payment (tranId) confirms at most one contribution.
const mongoose = require("mongoose");
const Contribution = require("../models/Contribution");
const Event = require("../models/Event");
const { ApiError } = require("./apiResponse");
const { notify } = require("./notify");
const { readMoney, readString, readDate } = require("./eventHelpers");
const checkout = require("./checkout");

const { MONEY_KINDS, CHECKOUT_PAYMENT_METHOD } = Contribution;

const notOpen = (contribution) => new ApiError(409, "CONTRIBUTION_NOT_OPEN",
  `This contribution is already ${contribution.status}, so the payment was not recorded on it. Refund it or review it by hand.`);

// Marks the pledge received with the paid amount. Returns { contribution, alreadyConfirmed }.
// alreadyConfirmed is true when this same payment had confirmed it before (a repeated callback).
async function confirmContributionPayment({ contributionId, tranId, amountBdt, paidAt } = {}) {
  // The checkout passes paidAt as a Date; readDate reads the same ISO text a request would send.
  const input = { tranId, amountBdt, paidAt: paidAt instanceof Date ? paidAt.toISOString() : paidAt };
  const id = String(contributionId || "");
  const ref = readString(input, "tranId", { required: true, max: 100 });
  const amount = readMoney(input, "amountBdt", { required: true });
  const at = readDate(input, "paidAt") || new Date();
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, "CONTRIBUTION_NOT_FOUND", "Contribution not found.");

  const contribution = await Contribution.findById(id);
  if (!contribution) throw new ApiError(404, "CONTRIBUTION_NOT_FOUND", "Contribution not found.");
  if (!MONEY_KINDS.includes(contribution.kind)) {
    throw new ApiError(400, "NOT_A_MONEY_CONTRIBUTION", "Only cash and sponsorship pledges can be paid online.");
  }
  if (contribution.paymentTranId === ref) return { contribution, alreadyConfirmed: true };
  if (contribution.status !== "pledged") throw notOpen(contribution);

  let confirmed;
  try {
    // Only a still-open pledge changes, so two callbacks at the same moment can't both record it.
    confirmed = await Contribution.findOneAndUpdate(
      { _id: contribution._id, status: "pledged" },
      {
        $set: {
          status: "received",
          receivedAmount: amount,
          paymentMethod: CHECKOUT_PAYMENT_METHOD,
          paymentTranId: ref,
          receivedAt: at
        }
      },
      { new: true, runValidators: true }
    );
  } catch (error) {
    if (error.code === 11000 && error.keyPattern && error.keyPattern.paymentTranId) {
      throw new ApiError(409, "PAYMENT_ALREADY_USED", "This payment already confirmed another contribution.");
    }
    throw error;
  }

  if (!confirmed) {
    // Another request changed it first: the same payment arriving twice, or something else.
    const latest = await Contribution.findById(contribution._id);
    if (latest && latest.paymentTranId === ref) return { contribution: latest, alreadyConfirmed: true };
    throw notOpen(latest || contribution);
  }

  // Tell the host once, on the first confirmation only. A missed alert must not undo the payment.
  try {
    const event = await Event.findById(confirmed.event).select("owner title");
    if (event && event.owner) {
      await notify(event.owner, `${confirmed.contributorName} paid BDT ${amount} online for "${event.title}". It now counts as received.`);
    }
  } catch (error) {
    console.error("Contribution payment notification failed:", error && error.message);
  }
  return { contribution: confirmed, alreadyConfirmed: false };
}

// Where the payment result page sends the host back to: the event the pledge belongs to.
async function contributionReturnPath(payment) {
  const contribution = await Contribution.findById(payment.refId).select("event").lean();
  return contribution ? `/events/${contribution.event}` : "/events";
}

checkout.registerPurpose("contribution", {
  onPaid: (payment) => confirmContributionPayment({
    contributionId: payment.refId,
    tranId: payment.tranId,
    amountBdt: payment.amountBdt,
    paidAt: payment.paidAt
  }),
  returnPath: contributionReturnPath
});

module.exports = { confirmContributionPayment, contributionReturnPath };
