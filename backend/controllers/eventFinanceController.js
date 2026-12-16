// Feature 2 - Event expenses, cost splitting and contributions.
const Expense = require("../models/Expense");
const Contribution = require("../models/Contribution");
const { ApiError } = require("../utils/apiResponse");
const checkout = require("../utils/checkout");
// Registers the "contribution" purpose with the checkout, so a pledge can be paid online.
require("../utils/contributionPayments");
const {
  fail,
  withPrefix,
  isPlainObject,
  requireObjectBody,
  rejectUnknownFields,
  readString,
  readNumber,
  readMoney,
  readDate,
  readEnum,
  readStringArray,
  readQueryEnum,
  findEvent,
  toCents,
  fromCents
} = require("../utils/eventHelpers");

const { EXPENSE_CATEGORIES, SPLIT_TYPES } = Expense;
const {
  CONTRIBUTION_KINDS, MONEY_KINDS, CONTRIBUTOR_TYPES, CONTRIBUTION_STATUSES, PAYMENT_METHODS, STATUS_TRANSITIONS,
  CHECKOUT_PAYMENT_METHOD, MANUAL_PAYMENT_METHODS
} = Contribution;

// ---------- helpers ----------

// Returns a function that turns a typed name into the organizer's exact name, or rejects it.
function organizerLookup(event) {
  return (name, field) => {
    const match = event.organizers.find((o) => o.toLowerCase() === name.trim().toLowerCase());
    if (!match) fail(`${field} '${name}' is not an organizer of this event. Organizers: ${event.organizers.join(", ")}.`, "UNKNOWN_MEMBER");
    return match;
  };
}

// Splits a total (in paisa) by weights so the parts always add up exactly to the total.
// Leftover paisa go to the parts with the largest remainders.
function splitCents(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (total * w) / sum);
  const parts = exact.map((x) => Math.floor(x + 1e-9));
  let left = total - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - parts[i], i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return parts;
}

// Works out each organizer's share of one expense. Every share list adds up exactly to the amount.
function buildShares(splitType, amount, body, event) {
  const total = toCents(amount);
  const organizer = organizerLookup(event);

  if (splitType === "equal") {
    const members = body.participants === undefined
      ? event.organizers
      : readStringArray(body, "participants", { minItems: 1, maxItems: 10, maxLength: 80 }).map((n) => organizer(n, "participants"));
    return splitCents(total, members.map(() => 1)).map((c, i) => ({ member: members[i], amount: fromCents(c) }));
  }

  const key = splitType === "custom" ? "amount" : "percent";
  if (!Array.isArray(body.shares) || body.shares.length < 1 || body.shares.length > 10) {
    fail(`shares must be a list of 1 to 10 items like { "member": "...", "${key}": ... }.`);
  }
  const rows = body.shares.map((share, i) => withPrefix(`shares[${i}]`, () => {
    if (!isPlainObject(share)) fail("each share must be an object.");
    rejectUnknownFields(share, ["member", key]);
    const member = organizer(readString(share, "member", { required: true, max: 80 }), "member");
    const value = splitType === "custom"
      ? readMoney(share, "amount", { required: true, allowZero: true })
      : readNumber(share, "percent", { required: true, min: 0, max: 100 });
    return { member, value };
  }));
  if (new Set(rows.map((r) => r.member)).size !== rows.length) fail("Each member can appear only once in shares.");

  if (splitType === "custom") {
    const sum = rows.reduce((a, r) => a + toCents(r.value), 0);
    if (sum !== total) {
      fail(`Shares add up to BDT ${fromCents(sum)} but the expense is BDT ${amount}.`, "SPLIT_MISMATCH");
    }
    return rows.map((r) => ({ member: r.member, amount: r.value }));
  }

  const percentSum = rows.reduce((a, r) => a + r.value, 0);
  if (Math.abs(percentSum - 100) > 1e-6) fail(`Percentages add up to ${percentSum}%, not 100%.`, "SPLIT_MISMATCH");
  return splitCents(total, rows.map((r) => r.value))
    .map((c, i) => ({ member: rows[i].member, percent: rows[i].value, amount: fromCents(c) }));
}

async function budgetSummary(event) {
  const rows = await Expense.aggregate([
    { $match: { event: event._id } },
    { $group: { _id: "$category", total: { $sum: "$amount" } } }
  ]);
  const byCategory = Object.fromEntries(EXPENSE_CATEGORIES.map((c) => [c, 0]));
  let spent = 0;
  for (const r of rows) {
    byCategory[r._id] = fromCents(toCents(r.total));
    spent += toCents(r.total);
  }
  const budget = toCents(event.budget);
  return {
    currency: event.currency,
    budget: event.budget,
    spent: fromCents(spent),
    remaining: fromCents(budget - spent),
    usedPercent: budget > 0 ? Math.round((spent / budget) * 1000) / 10 : null,
    overBudget: spent > budget,
    byCategory
  };
}

// ---------- API 10 - POST /api/events/:id/expenses ----------
// body: { title, category, amount, paidBy, splitType, participants? | shares?, incurredOn?, notes? }
async function addExpense(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["title", "category", "amount", "paidBy", "splitType", "participants", "shares", "incurredOn", "notes"]);
  const title = readString(body, "title", { required: true, min: 2, max: 120 });
  const category = readEnum(body, "category", EXPENSE_CATEGORIES, { required: true });
  const amount = readMoney(body, "amount", { required: true });
  const paidByName = readString(body, "paidBy", { required: true, max: 80 });
  const splitType = readEnum(body, "splitType", SPLIT_TYPES, { required: true });
  const incurredOn = readDate(body, "incurredOn") || new Date();
  const notes = readString(body, "notes", { max: 500 }) || "";
  if (splitType === "equal" && body.shares !== undefined) fail("Use participants, not shares, with an equal split.");
  if (splitType !== "equal" && body.participants !== undefined) fail(`Use shares, not participants, with a ${splitType} split.`);

  const event = await findEvent(req.params.id);
  if (event.status === "cancelled") {
    throw new ApiError(409, "EVENT_CANCELLED", "Expenses cannot be added to a cancelled event.");
  }
  const paidBy = organizerLookup(event)(paidByName, "paidBy");
  const shares = buildShares(splitType, amount, body, event);

  const expense = await Expense.create({ event: event._id, title, category, amount, paidBy, splitType, shares, incurredOn, notes });
  const budget = await budgetSummary(event);
  res.status(201).json({
    success: true,
    message: budget.overBudget
      ? `Expense added. Warning: the event is now over budget by BDT ${-budget.remaining}.`
      : "Expense added.",
    budget,
    data: expense
  });
}

// ---------- API 11 - GET /api/events/:id/expenses?category=venue ----------
async function listExpenses(req, res) {
  const category = readQueryEnum(req.query, "category", EXPENSE_CATEGORIES);
  const event = await findEvent(req.params.id);

  const filter = { event: event._id };
  if (category) filter.category = category;
  const expenses = await Expense.find(filter).sort({ incurredOn: 1, createdAt: 1 });
  res.json({ success: true, count: expenses.length, budget: await budgetSummary(event), data: expenses });
}

// ---------- API 12 - GET /api/events/:id/balances ----------
// Who paid what, what each person's fair share is, and the fewest payments that settle everyone.
// Who paid what, each organizer's share, and who should pay whom to settle up. Amounts in BDT.
// Shared by GET /api/events/:id/balances and the event report (#100), so they always agree.
//   -> { totalSpent, balances: [{ member, paid, share, net, status }], settlements: [{ from, to, amount }] }
function computeBalances(event, expenses) {
  const people = new Map();
  const person = (name) => {
    const key = name.toLowerCase();
    if (!people.has(key)) people.set(key, { member: name, paid: 0, share: 0 });
    return people.get(key);
  };
  event.organizers.forEach(person);
  let spent = 0;
  for (const expense of expenses) {
    spent += toCents(expense.amount);
    person(expense.paidBy).paid += toCents(expense.amount);
    for (const share of expense.shares) person(share.member).share += toCents(share.amount);
  }

  const balances = [...people.values()].map((p) => {
    const net = p.paid - p.share;
    return {
      member: p.member,
      paid: fromCents(p.paid),
      share: fromCents(p.share),
      net: fromCents(net),
      status: net > 0 ? "gets_back" : net < 0 ? "owes" : "settled",
      _net: net
    };
  });

  // Greedy matching: the biggest debtor pays the biggest creditor until everyone is even.
  const owes = balances.filter((b) => b._net < 0).map((b) => ({ member: b.member, left: -b._net })).sort((a, b) => b.left - a.left);
  const getsBack = balances.filter((b) => b._net > 0).map((b) => ({ member: b.member, left: b._net })).sort((a, b) => b.left - a.left);
  const settlements = [];
  while (owes.length && getsBack.length) {
    const amount = Math.min(owes[0].left, getsBack[0].left);
    settlements.push({ from: owes[0].member, to: getsBack[0].member, amount: fromCents(amount) });
    owes[0].left -= amount;
    getsBack[0].left -= amount;
    if (owes[0].left === 0) owes.shift();
    if (getsBack[0].left === 0) getsBack.shift();
  }

  return { totalSpent: fromCents(spent), balances: balances.map(({ _net, ...b }) => b), settlements };
}

async function getBalances(req, res) {
  const event = await findEvent(req.params.id);
  const [expenses, received] = await Promise.all([
    Expense.find({ event: event._id }),
    Contribution.find({ event: event._id, status: "received", kind: { $in: MONEY_KINDS } })
  ]);
  const { totalSpent, balances, settlements } = computeBalances(event, expenses);
  const receivedMoney = received.reduce((sum, c) => sum + toCents(c.receivedAmount), 0);
  res.json({
    success: true,
    data: {
      eventId: event._id,
      currency: event.currency,
      expenseCount: expenses.length,
      totalSpent,
      balances,
      settlements,
      contributionsReceived: fromCents(receivedMoney),
      netCostAfterContributions: fromCents(toCents(totalSpent) - receivedMoney)
    }
  });
}

// ---------- API 13 - POST /api/events/:id/contributions ----------
// cash/sponsorship body: { contributorName, contributorType, kind, amount, note? }
// in_kind body:          { contributorName, contributorType, kind: "in_kind", itemDescription, estimatedValue?, note? }
async function addContribution(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["contributorName", "contributorType", "kind", "amount", "itemDescription", "estimatedValue", "note"]);
  const contributorName = readString(body, "contributorName", { required: true, min: 2, max: 100 });
  const contributorType = readEnum(body, "contributorType", CONTRIBUTOR_TYPES, { required: true });
  const kind = readEnum(body, "kind", CONTRIBUTION_KINDS, { required: true });
  const note = readString(body, "note", { max: 500 }) || "";

  const fields = { pledgedAmount: null, itemDescription: null, estimatedValue: null };
  if (MONEY_KINDS.includes(kind)) {
    if (body.itemDescription !== undefined || body.estimatedValue !== undefined) {
      fail("itemDescription and estimatedValue are only for in_kind contributions.");
    }
    fields.pledgedAmount = readMoney(body, "amount", { required: true });
  } else {
    if (body.amount !== undefined) fail("amount is only for cash or sponsorship. Use itemDescription and estimatedValue for in_kind.");
    fields.itemDescription = readString(body, "itemDescription", { required: true, min: 3, max: 200 });
    fields.estimatedValue = readMoney(body, "estimatedValue", { allowZero: true }) ?? null;
  }
  if (kind === "sponsorship" && !["sponsor", "organization"].includes(contributorType)) {
    fail("A sponsorship must come from a sponsor or an organization.");
  }

  const event = await findEvent(req.params.id);
  if (event.status === "cancelled") {
    throw new ApiError(409, "EVENT_CANCELLED", "Contributions cannot be pledged to a cancelled event.");
  }

  const doc = { event: event._id, contributorName, contributorType, kind, ...fields, note, status: "pledged", pledgedAt: new Date() };
  doc.dedupeKey = Contribution.dedupeKeyFor(doc);
  let contribution;
  try {
    contribution = await Contribution.create(doc);
  } catch (error) {
    if (error.code === 11000 && error.keyPattern && error.keyPattern.dedupeKey) {
      throw new ApiError(409, "DUPLICATE_PLEDGE", "The same pledge from this contributor is already open. Receive or cancel it first.");
    }
    throw error;
  }
  const { dedupeKey, ...data } = contribution.toObject();
  res.status(201).json({
    success: true,
    message: "Pledge recorded. It counts as received only after it is confirmed.",
    data
  });
}

// ---------- API 14 - GET /api/events/:id/contributions?status=pledged&kind=cash ----------
async function listContributions(req, res) {
  const status = readQueryEnum(req.query, "status", CONTRIBUTION_STATUSES);
  const kind = readQueryEnum(req.query, "kind", CONTRIBUTION_KINDS);
  const event = await findEvent(req.params.id);

  const all = await Contribution.find({ event: event._id }).sort({ pledgedAt: 1 });
  const data = all.filter((c) => (!status || c.status === status) && (!kind || c.kind === kind));

  // Pledged and received money are reported separately and never added together.
  const money = all.filter((c) => MONEY_KINDS.includes(c.kind));
  const goods = all.filter((c) => c.kind === "in_kind");
  const sum = (list, field) => fromCents(list.reduce((a, c) => a + toCents(c[field] || 0), 0));
  const summary = {
    currency: event.currency,
    money: {
      pledgedNotYetReceived: sum(money.filter((c) => c.status === "pledged"), "pledgedAmount"),
      received: sum(money.filter((c) => c.status === "received"), "receivedAmount")
    },
    inKind: {
      pledgedItems: goods.filter((c) => c.status === "pledged").length,
      receivedItems: goods.filter((c) => c.status === "received").length,
      receivedEstimatedValue: sum(goods.filter((c) => c.status === "received"), "estimatedValue")
    },
    counts: Object.fromEntries(CONTRIBUTION_STATUSES.map((s) => [s, all.filter((c) => c.status === s).length]))
  };

  res.json({ success: true, count: data.length, summary, data });
}

// ---------- API 15 - PATCH /api/events/:id/contributions/:contributionId ----------
// receive: { status: "received", receivedAmount, paymentMethod, note? }   (money kinds)
//          { status: "received", note? }                                  (in_kind)
// cancel:  { status: "cancelled", reason }
async function updateContribution(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["status", "receivedAmount", "paymentMethod", "reason", "note"]);
  const status = readEnum(body, "status", CONTRIBUTION_STATUSES, { required: true });
  const receivedAmount = readMoney(body, "receivedAmount");
  const paymentMethod = readEnum(body, "paymentMethod", PAYMENT_METHODS);
  const reason = readString(body, "reason", { max: 300 });
  const note = readString(body, "note", { max: 500 });
  if (status === "cancelled" && !reason) fail("reason is required to cancel a pledge.");
  if (status !== "received" && (receivedAmount !== undefined || paymentMethod)) {
    fail("receivedAmount and paymentMethod are only used when status is received.");
  }
  // Only the checkout marks a pledge paid online, after the gateway confirmed it (#97, #78).
  if (paymentMethod === CHECKOUT_PAYMENT_METHOD) {
    fail(`Online payments are confirmed by the checkout itself, not by hand. Use one of: ${MANUAL_PAYMENT_METHODS.join(", ")}.`);
  }

  const event = await findEvent(req.params.id);
  const contribution = await Contribution.findOne({ _id: req.params.contributionId, event: event._id });
  if (!contribution) throw new ApiError(404, "CONTRIBUTION_NOT_FOUND", "Contribution not found for this event.");
  if (!STATUS_TRANSITIONS[contribution.status].includes(status)) {
    throw new ApiError(409, "INVALID_TRANSITION", `Cannot change a ${contribution.status} contribution to ${status}.`);
  }

  const isMoney = MONEY_KINDS.includes(contribution.kind);
  if (status === "received" && isMoney) {
    if (receivedAmount === undefined) fail("receivedAmount is required for cash and sponsorship.");
    if (!paymentMethod) fail(`paymentMethod is required. Use one of: ${MANUAL_PAYMENT_METHODS.join(", ")}.`);
  }
  if (status === "received" && !isMoney && (receivedAmount !== undefined || paymentMethod)) {
    fail("receivedAmount and paymentMethod are not used for in_kind contributions.");
  }

  const set = { status };
  if (status === "received") {
    set.receivedAt = new Date();
    if (isMoney) Object.assign(set, { receivedAmount, paymentMethod });
  }
  if (status === "cancelled") set.cancellationReason = reason;
  if (note) set.note = note;

  // Only a still-pledged contribution can change, so it can never be received twice.
  const updated = await Contribution.findOneAndUpdate(
    { _id: contribution._id, status: "pledged" },
    { $set: set },
    { new: true, runValidators: true }
  );
  if (!updated) throw new ApiError(409, "STATUS_CHANGED", "This contribution was changed by another request. Try again.");

  const response = {
    success: true,
    message: status === "received" ? "Contribution marked as received." : "Pledge cancelled.",
    data: updated
  };
  if (status === "received" && isMoney) {
    response.pledgeCheck = {
      pledged: updated.pledgedAmount,
      received: updated.receivedAmount,
      difference: fromCents(toCents(updated.receivedAmount) - toCents(updated.pledgedAmount)),
      fullyReceived: toCents(updated.receivedAmount) >= toCents(updated.pledgedAmount)
    };
  }
  res.json(response);
}

// ---------- API 16 - POST /api/events/:id/contributions/:contributionId/checkout ----------
// No body. Starts the shared SSLCOMMERZ sandbox checkout (#78) for a pledged cash or sponsorship
// contribution and returns the payment page URL. The amount is the pledged amount from the
// database, never a number from the browser. The pledge becomes "received" only once the backend
// has validated the payment with SSLCOMMERZ (#79), by utils/contributionPayments.js.
async function startContributionCheckout(req, res) {
  if (req.body !== undefined && !(isPlainObject(req.body) && Object.keys(req.body).length === 0)) {
    fail("This request takes no body: the amount charged is always the pledged amount.");
  }
  const event = await findEvent(req.params.id);
  if (event.status === "cancelled") {
    throw new ApiError(409, "EVENT_CANCELLED", "Contributions to a cancelled event cannot be paid.");
  }
  if ((event.currency || "BDT") !== "BDT") {
    throw new ApiError(400, "CURRENCY_NOT_SUPPORTED", "Online payments are taken in BDT only.");
  }
  const contribution = await Contribution.findOne({ _id: req.params.contributionId, event: event._id });
  if (!contribution) throw new ApiError(404, "CONTRIBUTION_NOT_FOUND", "Contribution not found for this event.");
  if (!MONEY_KINDS.includes(contribution.kind)) {
    throw new ApiError(400, "NOT_A_MONEY_CONTRIBUTION", "Only cash and sponsorship pledges can be paid online. Mark in-kind contributions received instead.");
  }
  if (contribution.status !== "pledged") {
    throw new ApiError(409, "CONTRIBUTION_NOT_OPEN", `This contribution is already ${contribution.status}.`);
  }

  const { payment, url } = await checkout.startCheckout({
    user: req.user,
    purpose: "contribution",
    refId: contribution._id,
    amountBdt: contribution.pledgedAmount,
    productName: `Contribution from ${contribution.contributorName} to ${event.title}`.slice(0, 100)
  });
  res.status(201).json({
    success: true,
    message: "Payment page ready. The pledge counts as received once the payment is confirmed.",
    data: { url, payment: await checkout.toPublic(payment) }
  });
}

module.exports = {
  addExpense,
  listExpenses,
  getBalances,
  addContribution,
  listContributions,
  updateContribution,
  splitCents,
  computeBalances,
  budgetSummary,
  startContributionCheckout
};
