// Event reports (#100): the money and food outcomes of a host's events. Built in utils/eventReport.js.
//
// What the host gets follows their plan (#75):
//   Starter     on-screen report                       GET /api/events/:id/report
//   Plus        + download it (CSV)                    GET /api/events/:id/report/download
//   Pro         + detailed: every expense, contribution and delivery line, on screen and in the file
//   Enterprise  + one consolidated report of all their events   GET /api/events/reports/consolidated[?format=csv]
//
// Hosts see only their own events: /:id routes go through requireEventOwner (someone else's event
// answers 404), and the consolidated report only reads events the host owns.
const Event = require("../models/Event");
const { findEvent, readQueryEnum, rejectUnknownFields } = require("../utils/eventHelpers");
const { checkLimit, hasBenefit, planLabel, planBenefitError } = require("../utils/planCheck");
const { buildEventReport, buildConsolidatedReport, eventReportCsv, consolidatedCsv } = require("../utils/eventReport");

const MAX_CONSOLIDATED_EVENTS = 200;
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

// What the host's plan allows. { plan, level, canDownload, canConsolidate }
async function reportAccess(user) {
  const [canDownload, detailed, canConsolidate, { plan }] = await Promise.all([
    hasBenefit(user, "downloadableReports"),
    hasBenefit(user, "detailedReports"),
    hasBenefit(user, "consolidatedReports"),
    checkLimit(user, "activeEvents")
  ]);
  return { plan: planLabel(plan), level: detailed ? "detailed" : "standard", canDownload, canConsolidate };
}

// "Rafi & Nabila's Wedding!" -> "rafi-nabila-s-wedding"
const fileSlug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "event";

function sendCsv(res, name, csv) {
  res.set("Content-Type", "text/csv; charset=utf-8");
  res.set("Content-Disposition", `attachment; filename="${name}.csv"`);
  res.set("Cache-Control", "no-store");
  // A byte-order mark, so spreadsheet apps read Bangla names correctly.
  res.send(`${BYTE_ORDER_MARK}${csv}`);
}

// ---------- GET /api/events/:id/report ----------
async function getEventReport(req, res) {
  rejectUnknownFields(req.query, []);
  const event = await findEvent(req.params.id);
  const access = await reportAccess(req.user);
  res.json({ success: true, data: await buildEventReport(event, access) });
}

// ---------- GET /api/events/:id/report/download (Plus and above) ----------
async function downloadEventReport(req, res) {
  rejectUnknownFields(req.query, []);
  const event = await findEvent(req.params.id);
  const access = await reportAccess(req.user);
  if (!access.canDownload) throw planBenefitError("Downloadable reports", "Plus");
  const report = await buildEventReport(event, access);
  sendCsv(res, `event-report-${fileSlug(event.title)}`, eventReportCsv(report));
}

// ---------- GET /api/events/reports/consolidated[?format=csv] (Enterprise) ----------
async function getConsolidatedReport(req, res) {
  rejectUnknownFields(req.query, ["format"]);
  const format = readQueryEnum(req.query, "format", ["json", "csv"]) || "json";
  const access = await reportAccess(req.user);
  if (!access.canConsolidate) throw planBenefitError("Consolidated reports across your events", "Enterprise");
  const events = await Event.find({ owner: req.user._id }).sort({ eventDate: -1, _id: -1 }).limit(MAX_CONSOLIDATED_EVENTS);
  const report = await buildConsolidatedReport(events, access);
  if (format === "csv") return sendCsv(res, "consolidated-event-report", consolidatedCsv(report));
  res.json({ success: true, data: report });
}

module.exports = { getEventReport, downloadEventReport, getConsolidatedReport, reportAccess };
