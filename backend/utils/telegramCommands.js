// Role-based bot commands (#86). Every command here only reads: it shows the linked user what the
// app already shows them, scoped exactly like the app does (a collector sees their own pickups, a
// coordinator the pickups they arranged, a donor the pickups of their own food). Changing anything
// (reporting a delay or a problem) stays in the app for now; that is Module 3 (#131).
//
// The controller (telegramLinkController.js) finds the linked user, then calls runCommand().
const Notification = require("../models/Notification");
const Pickup = require("../models/Pickup");
const Collector = require("../models/Collector");
const Reservation = require("../models/Reservation");
const FoodListing = require("../models/FoodListing");
const { callTelegram } = require("./telegram");
const { amountText } = require("./units");
const { todayInDhaka, addDays } = require("./availability");
const { STATUS_LABELS, dhakaTime, windowText, pickupLink } = require("./pickupNotify");

const { ACTIVE_STATUSES, isLate } = Pickup;
const OPEN_STATUSES = ["pending", ...ACTIVE_STATUSES];
const LIST_LIMIT = 10;
const UPDATES_LIMIT = 5;

// The menu and /help for each role. "everyone" comes first in every list.
const EVERYONE = [
  { command: "updates", description: "Your last 5 updates" },
  { command: "status", description: "Which account I'm linked to" },
  { command: "stop", description: "Pause reminders" },
  { command: "resume", description: "Turn reminders back on" },
  { command: "help", description: "What I can do" }
];
const ROLE_COMMANDS = {
  collector: [
    { command: "today", description: "Your pickups for today" },
    { command: "next", description: "Your next pickup" }
  ],
  coordinator: [
    { command: "pickups", description: "Pickups that are still open" },
    { command: "late", description: "Pickups that are late" },
    { command: "collectors", description: "Your collectors" }
  ],
  donor: [
    { command: "mypickups", description: "Pickups of your food" }
  ]
};
// Which role a role command belongs to, so a donor typing /late gets a friendly "not for you".
const COMMAND_ROLE = {};
for (const [role, list] of Object.entries(ROLE_COMMANDS)) {
  for (const { command } of list) COMMAND_ROLE[`/${command}`] = role;
}
const ROLE_PLURAL = { collector: "collectors", coordinator: "coordinators", donor: "donors" };

function commandsFor(role) {
  return [...(ROLE_COMMANDS[role] || []), ...EVERYONE];
}

function helpText(user) {
  const lines = ["Here's what I can do 🍱"];
  for (const { command, description } of commandsFor(user.role)) lines.push(`/${command} - ${description}`);
  lines.push("", "You can also just ask, like \"what's my update?\" 🙂");
  return lines.join("\n");
}

// Shows this chat only its own role's commands in Telegram's menu button. Best-effort: Telegram
// being down must never break linking or /help.
function setChatMenu(chatId, role) {
  return callTelegram("setMyCommands", {
    commands: commandsFor(role),
    scope: { type: "chat", chat_id: chatId }
  });
}

function clearChatMenu(chatId) {
  return callTelegram("deleteMyCommands", { scope: { type: "chat", chat_id: chatId } });
}

// Plain words -> a command, for people who type instead of tapping the menu. Checked in order, so
// "next pickup" is /next and "late pickups" is /late. Only read commands: /stop and /resume always
// need the slash, so a sentence like "don't stop" never turns reminders off.
const PLAIN_WORDS = [
  { pattern: /\b(update|updates|notification|notifications|news|what'?s new)\b/, command: "/updates" },
  { pattern: /\blate\b/, command: "/late" },
  { pattern: /\bnext\b/, command: "/next" },
  { pattern: /\btoday\b/, command: "/today" },
  { pattern: /\bcollectors?\b/, command: "/collectors" },
  { pattern: /\b(pickups?|pick ?ups?)\b/, command: "pickups" },
  { pattern: /\b(status|linked|who am i)\b/, command: "/status" },
  { pattern: /\b(help|commands|what can you do|hi|hello|hey)\b/, command: "/help" }
];
// "my pickups" means a different list for each role.
const PICKUPS_FOR_ROLE = { collector: "/today", coordinator: "/pickups", donor: "/mypickups" };

function matchPlainWords(text, role) {
  const words = String(text || "").toLowerCase().replace(/[’]/g, "'");
  const hit = PLAIN_WORDS.find(({ pattern }) => pattern.test(words));
  if (!hit) return null;
  if (hit.command === "pickups") return PICKUPS_FOR_ROLE[role] || null;
  return hit.command;
}

function pickupLine(pickup, { showCollector = false, now = new Date() } = {}) {
  const late = isLate(pickup, now) ? " ⏰ late" : "";
  const status = STATUS_LABELS[pickup.status] || pickup.status;
  const lines = [`• ${pickup.foodName} (${amountText(pickup.quantity, pickup.unit)}) - ${status}${late}`];
  lines.push(`  🕒 ${windowText(pickup)}`);
  lines.push(`  📍 ${pickup.pickupLocation} → ${pickup.destination}`);
  if (showCollector) {
    const name = pickup.collector && pickup.collector.name;
    lines.push(name ? `  🚴 ${name}` : "  🚴 No collector yet");
  }
  return lines.join("\n");
}

function pickupList(title, pickups, options) {
  const shown = pickups.slice(0, LIST_LIMIT);
  const lines = [title, ...shown.map((pickup) => pickupLine(pickup, options))];
  if (pickups.length > shown.length) lines.push(`…and ${pickups.length - shown.length} more in Utshob.`);
  return lines.join("\n");
}

async function updates(user) {
  const items = await Notification.find({ user: user._id })
    .sort({ createdAt: -1, _id: -1 })
    .limit(UPDATES_LIMIT)
    .select("message createdAt");
  if (!items.length) return "No updates yet 🌱 I'll let you know when something happens.";
  return [
    "Your latest updates 🔔",
    ...items.map((item) => `• ${dhakaTime(item.createdAt)}: ${item.message}`)
  ].join("\n");
}

async function collectorFor(user) {
  return Collector.findOne({ user: user._id }).select("name isActive");
}

const NO_COLLECTOR = "I couldn't find an active collector profile for you 🤔 Your coordinator can check it in Utshob.";

async function today(user) {
  const collector = await collectorFor(user);
  if (!collector || !collector.isActive) return NO_COLLECTOR;
  const day = todayInDhaka();
  const pickups = await Pickup.find({
    collector: collector._id,
    scheduledPickupTime: {
      $gte: new Date(`${day}T00:00:00+06:00`),
      $lt: new Date(`${addDays(day, 1)}T00:00:00+06:00`)
    }
  }).sort({ scheduledPickupTime: 1, _id: 1 });
  if (!pickups.length) return "No pickups for you today 🌤️ Enjoy the breather!";
  return pickupList(`Your pickups today (${pickups.length}) 🚴`, pickups);
}

async function next(user) {
  const collector = await collectorFor(user);
  if (!collector || !collector.isActive) return NO_COLLECTOR;
  const pickup = await Pickup.findOne({ collector: collector._id, status: { $in: ACTIVE_STATUSES } })
    .sort({ scheduledPickupTime: 1, _id: 1 });
  if (!pickup) return "Nothing on your list right now 🙌 I'll tell you as soon as you get a pickup.";
  const lines = ["Your next pickup 🚴", pickupLine(pickup)];
  if (pickup.instructions) lines.push(`  📝 ${pickup.instructions}`);
  const link = pickupLink(pickup);
  if (link) lines.push(`Open: ${link}`);
  return lines.join("\n");
}

const withCollectorName = (query) => query.populate({ path: "collector", select: "name" });

async function pickups(user) {
  const list = await withCollectorName(
    Pickup.find({ coordinator: user._id, status: { $in: OPEN_STATUSES } }).sort({ scheduledPickupTime: 1, _id: 1 })
  );
  if (!list.length) return "No open pickups right now ✅";
  return pickupList(`Open pickups (${list.length}) 📦`, list, { showCollector: true });
}

async function late(user) {
  const now = new Date();
  const candidates = await withCollectorName(
    Pickup.find({ coordinator: user._id, status: { $in: ["pending", "assigned"] } })
      .sort({ scheduledPickupTime: 1, _id: 1 })
  );
  const list = candidates.filter((pickup) => isLate(pickup, now));
  if (!list.length) return "Nothing is late 🎉 Every pickup is on time.";
  return pickupList(`Late pickups (${list.length}) ⏰`, list, { showCollector: true, now });
}

const AVAILABILITY_LABELS = { available: "🟢 available", busy: "🟠 busy", off_duty: "⚪ off duty" };

async function collectors(user) {
  const list = await Collector.find({ coordinator: user._id, isActive: true })
    .sort({ name: 1, _id: 1 })
    .select("name phone availability");
  if (!list.length) return "You don't have any active collectors yet. Add one in Utshob 🙂";
  const counts = await Pickup.aggregate([
    { $match: { collector: { $in: list.map((c) => c._id) }, status: { $in: ACTIVE_STATUSES } } },
    { $group: { _id: "$collector", count: { $sum: 1 } } }
  ]);
  const busy = new Map(counts.map((row) => [String(row._id), row.count]));
  const shown = list.slice(0, LIST_LIMIT);
  const lines = [`Your collectors (${list.length}) 🚴`];
  for (const collector of shown) {
    const count = busy.get(String(collector._id)) || 0;
    const work = count ? `, ${count} active pickup${count === 1 ? "" : "s"}` : "";
    lines.push(`• ${collector.name} - ${AVAILABILITY_LABELS[collector.availability] || collector.availability}${work}`);
    lines.push(`  📞 ${collector.phone}`);
  }
  if (list.length > shown.length) lines.push(`…and ${list.length - shown.length} more in Utshob.`);
  return lines.join("\n");
}

async function myPickups(user) {
  const listings = await FoodListing.find({ donor: user._id }).select("_id");
  const reservations = listings.length
    ? await Reservation.find({ listing: { $in: listings.map((l) => l._id) } }).select("_id")
    : [];
  const list = reservations.length
    ? await withCollectorName(
      Pickup.find({ reservation: { $in: reservations.map((r) => r._id) }, status: { $in: OPEN_STATUSES } })
        .sort({ scheduledPickupTime: 1, _id: 1 })
    )
    : [];
  if (!list.length) return "No pickups of your food are on the way right now 🌱";
  return pickupList(`Pickups of your food (${list.length}) 🍱`, list, { showCollector: true });
}

const HANDLERS = {
  "/updates": updates,
  "/today": today,
  "/next": next,
  "/pickups": pickups,
  "/late": late,
  "/collectors": collectors,
  "/mypickups": myPickups
};

const isCommand = (command) => Object.prototype.hasOwnProperty.call(HANDLERS, command);

// Runs a read command for a linked user. Returns the reply text, or null when `command` is not
// one of these (the controller handles /start, /stop, /resume, /status and /help itself).
async function runCommand(command, user) {
  const handler = HANDLERS[command];
  if (!handler) return null;
  const role = COMMAND_ROLE[command];
  if (role && role !== user.role) {
    return `That one's for ${ROLE_PLURAL[role]} 🙂 Send /help to see what I can do for you.`;
  }
  return handler(user);
}

module.exports = {
  ROLE_COMMANDS,
  EVERYONE,
  commandsFor,
  helpText,
  setChatMenu,
  clearChatMenu,
  matchPlainWords,
  isCommand,
  runCommand
};
