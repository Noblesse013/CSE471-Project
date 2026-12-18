// Plan expiry (#81). Ending a plan never deletes or hides anything: the plan check (#76) already
// treats a subscription past endsAt as Starter (Subscription.currentFor). This daily job only tidies
// the records and tells people:
// - ended "active" subscriptions become "expired" (one conditional update each, so a repeat or a
//   simultaneous run changes nothing and notifies once);
// - a subscription ending within REMINDER_DAYS gets one reminder (reminderSentAt claims it first),
//   unless a scheduled plan starts when it ends.
// A failing notification never fails the job.
const Subscription = require("../models/Subscription");
const notifier = require("./notify");
const { findPlan } = require("./plans");
const { dhakaDateOf } = require("./availability");

const REMINDER_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// Sends one bell notification; a failure is logged and ignored.
async function notifySafely(userId, message) {
  try {
    await notifier.notify(userId, message);
  } catch (error) {
    console.error("Plan expiry notification failed:", error.message);
  }
}

// Marks every ended active subscription expired and tells the user when they are now on Starter.
async function expireEnded(now) {
  const ended = await Subscription.find({ status: "active", endsAt: { $lte: now } }).select("_id user").lean();
  let expired = 0;
  for (const sub of ended) {
    const result = await Subscription.updateOne({ _id: sub._id, status: "active", endsAt: { $lte: now } }, { $set: { status: "expired" } });
    if (result.modifiedCount !== 1) continue;
    expired += 1;
    if (!(await Subscription.currentFor(sub.user, now))) {
      await notifySafely(sub.user, "Your plan ended. Existing records are kept; new limited actions follow Starter.");
    }
  }
  return expired;
}

// Sends the "ends soon" reminder once for each running subscription ending within REMINDER_DAYS.
async function remindEndingSoon(now) {
  const soon = new Date(now.getTime() + REMINDER_DAYS * DAY_MS);
  const due = { status: "active", startsAt: { $lte: now }, endsAt: { $gt: now, $lte: soon }, reminderSentAt: null };
  const candidates = await Subscription.find(due).lean();
  let reminded = 0;
  for (const sub of candidates) {
    const next = await Subscription.exists({ user: sub.user, status: "active", startsAt: { $gte: sub.endsAt, $lt: new Date(sub.endsAt.getTime() + DAY_MS) } });
    if (next) continue;
    const claimed = await Subscription.updateOne({ _id: sub._id, ...due }, { $set: { reminderSentAt: now } });
    if (claimed.modifiedCount !== 1) continue;
    reminded += 1;
    const plan = findPlan(sub.plan);
    await notifySafely(sub.user, `Your ${plan ? plan.name : sub.plan} plan ends on ${dhakaDateOf(sub.endsAt)}. Renew to keep your limits.`);
  }
  return reminded;
}

// Runs both steps against one `now`. -> { expired, reminded }
async function runPlanExpiry(now = new Date()) {
  return { expired: await expireEnded(now), reminded: await remindEndingSoon(now) };
}

module.exports = { runPlanExpiry, REMINDER_DAYS };
