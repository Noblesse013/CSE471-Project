// Event reports (#100): one event's money and food outcomes, built from what is recorded.
//
//   money: the budget, expenses by category, CONFIRMED contributions (received; pledges are shown
//          apart and never counted as money in), what the organizers still carry, and the
//          outstanding balances between organizers (the same maths as GET /:id/balances).
//   food:  what happened to the event's leftover food (#20 listings -> #83 reservations -> #84
//          pickups -> deliveries). Food accepted by an ORPHANAGE and food handed out in aggregate
//          STREET distribution by an outreach coordinator are separate categories and are never
//          added together. Quantities are kept per unit (kg and plates can't be added).
//
// Plans decide how much a host gets (controllers/eventReportController.js): Starter on screen,
// Plus also downloadable (CSV), Pro detailed (every line), Enterprise consolidated across events.
//
// Each confirmed contribution is counted once: by its id, whatever happens to it later (an edit of
// its note, or a second "received" that the status rules already refuse).
const Expense = require("../models/Expense");
const Contribution = require("../models/Contribution");
const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const User = require("../models/User");
const { computeBalances, budgetSummary } = require("../controllers/eventFinanceController");
const { toCents, fromCents } = require("./eventHelpers");

const { MONEY_KINDS } = Contribution;
const IN_PROGRESS = ["pending", "assigned", "collected", "in_transit"];

// ---------- quantities per unit ----------
// [{ unit, quantity }] sorted by unit. Rounded to 3 decimals, so 0.1 + 0.2 stays 0.3.
function addQuantity(list, unit, quantity) {
  const row = list.find((r) => r.unit === unit);
  if (row) row.quantity = Math.round((row.quantity + quantity) * 1000) / 1000;
  else list.push({ unit, quantity: Math.round(quantity * 1000) / 1000 });
  list.sort((a, b) => a.unit.localeCompare(b.unit));
  return list;
}
const mergeQuantities = (into, from) => from.reduce((list, r) => addQuantity(list, r.unit, r.quantity), into);

// ---------- money ----------
async function moneyReport(event, { detailed }) {
  const [expenses, contributions, budget] = await Promise.all([
    Expense.find({ event: event._id }).sort({ incurredOn: 1, _id: 1 }),
    Contribution.find({ event: event._id }).sort({ pledgedAt: 1, _id: 1 }),
    budgetSummary(event)
  ]);
  const { totalSpent, balances, settlements } = computeBalances(event, expenses);

  // Each contribution once, by id.
  const seen = new Set();
  const unique = contributions.filter((c) => !seen.has(String(c._id)) && seen.add(String(c._id)));
  const confirmed = unique.filter((c) => c.status === "received");
  const confirmedMoney = confirmed.filter((c) => MONEY_KINDS.includes(c.kind));
  const confirmedInKind = confirmed.filter((c) => !MONEY_KINDS.includes(c.kind));
  const openPledges = unique.filter((c) => c.status === "pledged");
  const sum = (list, field) => fromCents(list.reduce((total, c) => total + toCents(c[field] || 0), 0));

  const received = sum(confirmedMoney, "receivedAmount");
  const outstanding = fromCents(settlements.reduce((total, s) => total + toCents(s.amount), 0));

  // Contributors recognised for what they actually gave: one row per contributor, each confirmed
  // contribution counted once.
  const contributors = new Map();
  for (const c of confirmed) {
    const key = `${c.contributorType}|${c.contributorName.trim().toLowerCase()}`;
    if (!contributors.has(key)) {
      contributors.set(key, { name: c.contributorName, type: c.contributorType, contributions: 0, receivedAmount: 0, inKind: [] });
    }
    const row = contributors.get(key);
    row.contributions += 1;
    if (MONEY_KINDS.includes(c.kind)) row.receivedAmount = fromCents(toCents(row.receivedAmount) + toCents(c.receivedAmount || 0));
    else row.inKind.push(c.itemDescription);
  }

  const money = {
    currency: event.currency || "BDT",
    budget: budget.budget,
    spent: totalSpent,
    remainingBudget: budget.remaining,
    overBudget: budget.overBudget,
    byCategory: budget.byCategory,
    contributions: {
      confirmed: { count: confirmedMoney.length, amount: received },
      confirmedInKind: { count: confirmedInKind.length, estimatedValue: sum(confirmedInKind, "estimatedValue") },
      // Promised but not received: shown, never counted as money in.
      openPledges: { count: openPledges.length, amount: sum(openPledges.filter((c) => MONEY_KINDS.includes(c.kind)), "pledgedAmount") },
      cancelled: { count: unique.filter((c) => c.status === "cancelled").length }
    },
    // What the organizers carry after confirmed contributions (negative: more came in than was spent).
    netCost: fromCents(toCents(totalSpent) - toCents(received)),
    balances,
    settlements,
    outstanding,
    contributors: [...contributors.values()].sort((a, b) => b.receivedAmount - a.receivedAmount || a.name.localeCompare(b.name))
  };
  if (detailed) {
    money.expenses = expenses.map((e) => ({
      title: e.title, category: e.category, amount: e.amount, paidBy: e.paidBy, splitType: e.splitType, incurredOn: e.incurredOn
    }));
    money.contributionLines = unique.map((c) => ({
      contributor: c.contributorName,
      type: c.contributorType,
      kind: c.kind,
      status: c.status,
      pledged: MONEY_KINDS.includes(c.kind) ? c.pledgedAmount : null,
      received: c.status === "received" && MONEY_KINDS.includes(c.kind) ? c.receivedAmount : null,
      item: c.itemDescription,
      paymentMethod: c.paymentMethod,
      receivedAt: c.receivedAt
    }));
  }
  return money;
}

// ---------- food ----------
const emptyFood = () => ({
  offered: [],
  orphanage: { deliveries: 0, received: [], accepted: [], disputed: [], awaitingConfirmation: [] },
  street: { deliveries: 0, distributed: [], disputed: [] },
  // Delivered to a coordinator whose type isn't known (old records): kept out of both categories.
  unclassified: { deliveries: 0, received: [] },
  inProgress: { pickups: 0, quantity: [] },
  cancelledPickups: 0
});

// Food outcomes of several events at once: Map(eventId -> food report).
async function foodReports(eventIds, { detailed }) {
  const reports = new Map(eventIds.map((id) => [String(id), { ...emptyFood(), ...(detailed ? { deliveries: [] } : {}) }]));
  const listings = await FoodListing.find({ eventId: { $in: eventIds } }).select("eventId title quantity unit");
  if (listings.length === 0) return reports;
  const reservations = await Reservation.find({ listing: { $in: listings.map((l) => l._id) } }).select("listing");
  const pickups = reservations.length
    ? await Pickup.find({ reservation: { $in: reservations.map((r) => r._id) } }).select("reservation coordinator foodName quantity unit status deliveredAt")
    : [];
  const [deliveries, coordinators] = await Promise.all([
    Delivery.find({ pickup: { $in: pickups.map((p) => p._id) } }).select("pickup acceptanceStatus receipt"),
    User.find({ _id: { $in: [...new Set(pickups.map((p) => String(p.coordinator)).filter((id) => id !== "undefined" && id !== "null"))] } }).select("coordinatorType")
  ]);

  const listingById = new Map(listings.map((l) => [String(l._id), l]));
  const eventOfReservation = new Map(reservations.map((r) => [String(r._id), String(listingById.get(String(r.listing)).eventId)]));
  const deliveryOf = new Map(deliveries.map((d) => [String(d.pickup), d]));
  const typeOf = new Map(coordinators.map((u) => [String(u._id), u.coordinatorType]));

  for (const listing of listings) addQuantity(reports.get(String(listing.eventId)).offered, listing.unit, listing.quantity);

  for (const pickup of pickups) {
    const report = reports.get(eventOfReservation.get(String(pickup.reservation)));
    if (!report) continue;
    if (pickup.status === "cancelled") { report.cancelledPickups += 1; continue; }
    if (IN_PROGRESS.includes(pickup.status)) {
      report.inProgress.pickups += 1;
      addQuantity(report.inProgress.quantity, pickup.unit, pickup.quantity);
      continue;
    }
    // Delivered: what the receiver recorded, or the pickup's quantity until they record it.
    const delivery = deliveryOf.get(String(pickup._id));
    const quantity = delivery && delivery.receipt ? delivery.receipt.receivedQuantity : pickup.quantity;
    const acceptance = delivery ? delivery.acceptanceStatus : "pending";
    const type = typeOf.get(String(pickup.coordinator)) || null;

    if (type === "orphanage") {
      const o = report.orphanage;
      o.deliveries += 1;
      addQuantity(o.received, pickup.unit, quantity);
      if (acceptance === "accepted") addQuantity(o.accepted, pickup.unit, quantity);
      else if (acceptance === "disputed") addQuantity(o.disputed, pickup.unit, quantity);
      else addQuantity(o.awaitingConfirmation, pickup.unit, quantity);
    } else if (type === "outreach") {
      const s = report.street;
      s.deliveries += 1;
      if (acceptance === "disputed") addQuantity(s.disputed, pickup.unit, quantity);
      else addQuantity(s.distributed, pickup.unit, quantity);
    } else {
      report.unclassified.deliveries += 1;
      addQuantity(report.unclassified.received, pickup.unit, quantity);
    }
    if (detailed) {
      // Aggregate only: no receiver names or recipient details.
      report.deliveries.push({
        food: pickup.foodName,
        quantity,
        unit: pickup.unit,
        outcome: type === "orphanage" ? "orphanage" : type === "outreach" ? "street" : "unclassified",
        acceptance,
        deliveredAt: pickup.deliveredAt
      });
    }
  }
  return reports;
}

// ---------- the report ----------
// access: { plan, level: "standard" | "detailed", canDownload, canConsolidate }
async function buildEventReport(event, access) {
  const detailed = access.level === "detailed";
  const [money, food] = await Promise.all([
    moneyReport(event, { detailed }),
    foodReports([event._id], { detailed }).then((reports) => reports.get(String(event._id)))
  ]);
  return {
    event: { _id: event._id, title: event.title, eventType: event.eventType, eventDate: event.eventDate, status: event.status },
    generatedAt: new Date(),
    access,
    money,
    food
  };
}

// Every event of the host, summed (Enterprise). Money in BDT adds up across events; food per unit
// and per outcome category, still never mixing orphanage and street.
async function buildConsolidatedReport(events, access) {
  const foods = await foodReports(events.map((e) => e._id), { detailed: false });
  const rows = [];
  const totals = { budget: 0, spent: 0, confirmedContributions: 0, openPledges: 0, netCost: 0, outstanding: 0 };
  const food = emptyFood();
  for (const event of events) {
    const money = await moneyReport(event, { detailed: false });
    const f = foods.get(String(event._id));
    rows.push({
      _id: event._id,
      title: event.title,
      eventDate: event.eventDate,
      status: event.status,
      budget: money.budget,
      spent: money.spent,
      confirmedContributions: money.contributions.confirmed.amount,
      openPledges: money.contributions.openPledges.amount,
      netCost: money.netCost,
      outstanding: money.outstanding,
      orphanageAccepted: f.orphanage.accepted,
      streetDistributed: f.street.distributed
    });
    for (const key of Object.keys(totals)) {
      const value = key === "confirmedContributions" ? money.contributions.confirmed.amount
        : key === "openPledges" ? money.contributions.openPledges.amount : money[key];
      totals[key] = fromCents(toCents(totals[key]) + toCents(value));
    }
    mergeQuantities(food.offered, f.offered);
    for (const part of ["received", "accepted", "disputed", "awaitingConfirmation"]) mergeQuantities(food.orphanage[part], f.orphanage[part]);
    food.orphanage.deliveries += f.orphanage.deliveries;
    for (const part of ["distributed", "disputed"]) mergeQuantities(food.street[part], f.street[part]);
    food.street.deliveries += f.street.deliveries;
    mergeQuantities(food.unclassified.received, f.unclassified.received);
    food.unclassified.deliveries += f.unclassified.deliveries;
    mergeQuantities(food.inProgress.quantity, f.inProgress.quantity);
    food.inProgress.pickups += f.inProgress.pickups;
    food.cancelledPickups += f.cancelledPickups;
  }
  return { generatedAt: new Date(), access, currency: "BDT", events: rows, totals, food };
}

// ---------- CSV ----------
// A cell as CSV text. Text starting with = + - @ is prefixed with ' so a spreadsheet never runs it
// as a formula (names and titles are typed by people).
function cell(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return cell(value.map((q) => (q && q.unit ? `${q.quantity} ${q.unit}` : String(q))).join("; "));
  if (typeof value === "number") return String(value);
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
const csvRows = (rows) => `${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;

function foodRows(food) {
  return [
    ["Food outcome", "Deliveries", "Quantity"],
    ["Food offered", "", food.offered],
    ["Orphanage: received", food.orphanage.deliveries, food.orphanage.received],
    ["Orphanage: accepted", "", food.orphanage.accepted],
    ["Orphanage: disputed", "", food.orphanage.disputed],
    ["Orphanage: awaiting confirmation", "", food.orphanage.awaitingConfirmation],
    ["Street distribution: distributed", food.street.deliveries, food.street.distributed],
    ["Street distribution: disputed", "", food.street.disputed],
    ["Delivered, destination type unknown", food.unclassified.deliveries, food.unclassified.received],
    ["Pickups in progress", food.inProgress.pickups, food.inProgress.quantity],
    ["Pickups cancelled", food.cancelledPickups, ""]
  ];
}

function eventReportCsv(report) {
  const { money, food, event } = report;
  const rows = [
    ["Event report", event.title],
    ["Event date", event.eventDate],
    ["Generated", report.generatedAt],
    [],
    ["Money", `Amount (${money.currency})`],
    ["Budget", money.budget],
    ["Spent", money.spent],
    ...Object.entries(money.byCategory).map(([category, amount]) => [`  Spent on ${category}`, amount]),
    ["Confirmed contributions (received)", money.contributions.confirmed.amount],
    ["Open pledges (not counted)", money.contributions.openPledges.amount],
    ["In-kind contributions received (estimated value)", money.contributions.confirmedInKind.estimatedValue],
    ["Net cost after contributions", money.netCost],
    ["Outstanding between organizers", money.outstanding],
    [],
    ["Organizer", "Paid", "Share", "Net", "Status"],
    ...money.balances.map((b) => [b.member, b.paid, b.share, b.net, b.status]),
    [],
    ["Settle up: from", "to", "amount"],
    ...money.settlements.map((s) => [s.from, s.to, s.amount]),
    [],
    ["Contributor", "Type", "Confirmed contributions", "Received", "In kind"],
    ...money.contributors.map((c) => [c.name, c.type, c.contributions, c.receivedAmount, c.inKind.join("; ")]),
    [],
    ...foodRows(food)
  ];
  if (money.expenses) {
    rows.push([], ["Expense", "Category", "Amount", "Paid by", "Split", "Date"],
      ...money.expenses.map((e) => [e.title, e.category, e.amount, e.paidBy, e.splitType, e.incurredOn]));
    rows.push([], ["Contribution", "Type", "Kind", "Status", "Pledged", "Received", "Item", "Payment", "Received at"],
      ...money.contributionLines.map((c) => [c.contributor, c.type, c.kind, c.status, c.pledged, c.received, c.item, c.paymentMethod, c.receivedAt]));
  }
  if (food.deliveries) {
    rows.push([], ["Delivered food", "Quantity", "Unit", "Outcome", "Acceptance", "Delivered at"],
      ...food.deliveries.map((d) => [d.food, d.quantity, d.unit, d.outcome, d.acceptance, d.deliveredAt]));
  }
  return csvRows(rows);
}

function consolidatedCsv(report) {
  const rows = [
    ["Consolidated report", `${report.events.length} events`],
    ["Generated", report.generatedAt],
    [],
    ["Event", "Date", "Status", "Budget", "Spent", "Confirmed contributions", "Open pledges (not counted)", "Net cost", "Outstanding", "Orphanage accepted", "Street distributed"],
    ...report.events.map((e) => [e.title, e.eventDate, e.status, e.budget, e.spent, e.confirmedContributions, e.openPledges, e.netCost, e.outstanding, e.orphanageAccepted, e.streetDistributed]),
    ["Total", "", "", report.totals.budget, report.totals.spent, report.totals.confirmedContributions, report.totals.openPledges, report.totals.netCost, report.totals.outstanding, report.food.orphanage.accepted, report.food.street.distributed],
    [],
    ...foodRows(report.food)
  ];
  return csvRows(rows);
}

module.exports = { buildEventReport, buildConsolidatedReport, eventReportCsv, consolidatedCsv, addQuantity, cell };
