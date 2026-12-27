const mongoose = require("mongoose");

const EVENT_TYPES = ["wedding", "birthday", "corporate", "religious", "community", "other"];
// How the event's pages look (frontend/src/lib/eventThemes.js has the colours and decorations).
// null means "the one that suits the event type".
const EVENT_THEMES = ["wedding", "holud", "mehendi", "walima", "aqiqah", "iftar", "eid", "boishakh", "birthday", "office", "festival"];
const DIVISIONS = ["Dhaka", "Chattogram", "Rajshahi", "Khulna", "Barishal", "Sylhet", "Rangpur", "Mymensingh"];
const EVENT_STATUSES = ["draft", "published", "completed", "cancelled"];
const LOCKED_STATUSES = ["completed", "cancelled"];

// draft -> published needs an invitation; published -> completed needs the event date to have passed.
const STATUS_TRANSITIONS = {
  draft: ["published", "cancelled"],
  published: ["completed", "cancelled"],
  completed: [],
  cancelled: []
};

const MENU_CATEGORIES = ["main", "side", "dessert", "drink", "snack"];
// The shared food unit list (also used by surplus food and pickups). See utils/units.js (#34).
// Weighed or poured units (kg, g, litre, ml) are planned in tenths; the rest are whole items.
const { UNITS: FOOD_UNITS, CONTINUOUS_UNITS, CONVERSIONS } = require("../utils/units");
// At most 10 kg, 10 litres or 10 items per guest, which is 10,000 g or 10,000 ml.
const MAX_PORTION_PER_GUEST = 10;
function maxPortionPerGuest(unit) {
  const conversion = CONVERSIONS[unit];
  return conversion ? Math.round(MAX_PORTION_PER_GUEST / conversion.factor) : MAX_PORTION_PER_GUEST;
}
// The shared food type list (also used by the surplus food feature). See utils/dietaryTags.js.
const { DIETARY_TAGS } = require("../utils/dietaryTags");
// Custom needs ("no shellfish") are short lower-case text, kept apart from the shared list (#11).
const MAX_CUSTOM_TAGS = 10;
const MAX_GUEST_CUSTOM_NEEDS = 5;
const MAX_CUSTOM_TAG_LENGTH = 40;

// The simple templates (#12), then the illustrated design collection, which opens with an animation
// on the guest's page (frontend/src/lib/invitationDesigns.js lists the same ids).
const INVITATION_TEMPLATES = [
  "classic", "floral", "modern", "minimal",
  "royal_red", "gaye_holud", "alpona_white", "mehndi_night", "balloon_party", "cake_candles",
  "rose_years", "eid_lanterns", "boishakh", "pitha_winter", "gala_night"
];
// Colours and font on top of the template (#74), from the app's own lists. null = the template's own.
const { PALETTE_IDS: INVITATION_PALETTES, FONT_IDS: INVITATION_FONTS } = require("../utils/invitationDesign");
const RSVP_RESPONSES = ["yes", "no", "maybe"];
const MAX_PARTY_SIZE = 10;

const HISTORY_TYPES = ["created", "updated", "status_changed", "invitation_updated", "food_plan_updated"];

const menuItemSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  category: { type: String, enum: MENU_CATEGORIES, default: "main" },
  unitPrice: {
    type: Number,
    required: true,
    default: 0,
    min: 0,
    max: 100000000
  },
  portionPerGuest: {
    type: Number,
    required: true,
    validate: {
      // `this` is the menu item, so the limit follows its unit.
      validator: function (v) { return v > 0 && v <= maxPortionPerGuest(this && this.unit); },
      message: "portionPerGuest must be more than 0 and at most 10 kg, 10 litres or 10 items (10,000 g or ml)."
    }
  },
  unit: { type: String, enum: FOOD_UNITS, required: true },
  dietaryTags: { type: [{ type: String, enum: DIETARY_TAGS }], default: [] },
  // How much the host currently plans to prepare. Updated by PATCH /api/events/:id/food-plan.
  plannedQuantity: { type: Number, min: 0, default: 0 }
});

const invitationSchema = new mongoose.Schema(
  {
    template: { type: String, enum: INVITATION_TEMPLATES, required: true },
    palette: { type: String, enum: [...INVITATION_PALETTES, null], default: null },
    font: { type: String, enum: [...INVITATION_FONTS, null], default: null },
    message: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
    rsvpDeadline: { type: Date, required: true },
    coverImage: { type: String, trim: true, maxlength: 2048, default: null },
    updatedAt: { type: Date, required: true }
  },
  { _id: false }
);

const rsvpSchema = new mongoose.Schema({
  guestName: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  // Lower-cased email or phone. One RSVP per contact per event; answering again updates it.
  contact: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
  response: { type: String, enum: RSVP_RESPONSES, required: true },
  // How many invited people this reply covers (the guest plus family), whatever the answer.
  partySize: { type: Number, min: 1, max: MAX_PARTY_SIZE, required: true },
  dietaryNeeds: { type: [{ type: String, enum: DIETARY_TAGS }], default: [] },
  // Needs that aren't on the shared list. Shown to the host, but matching (#27) ignores them.
  customDietaryNeeds: { type: [{ type: String, trim: true, lowercase: true, maxlength: MAX_CUSTOM_TAG_LENGTH }], default: [] },
  respondedAt: { type: Date, required: true },
  updatedAt: { type: Date, required: true }
});

const historySchema = new mongoose.Schema({
  type: { type: String, enum: HISTORY_TYPES, required: true },
  changes: { type: [{ field: String, from: mongoose.Schema.Types.Mixed, to: mongoose.Schema.Types.Mixed, _id: false }], default: [] },
  note: { type: String, trim: true, maxlength: 300 },
  at: { type: Date, default: Date.now, required: true }
});

const eventSchema = new mongoose.Schema(
  {
    // The account that created the event. Only this user can view, change or delete it.
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 120 },
    eventType: { type: String, enum: EVENT_TYPES, required: true },
    theme: { type: String, enum: [...EVENT_THEMES, null], default: null },
    eventDate: { type: Date, required: true },
    division: { type: String, enum: DIVISIONS, required: true },
    venue: { type: String, required: true, trim: true, maxlength: 200 },
    guestCount: { type: Number, required: true, min: 1, max: 5000 },
    budget: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "BDT" },
    // Names of the people sharing the costs (used by the expense split in Feature 2).
    organizers: {
      type: [{ type: String, trim: true, minlength: 2, maxlength: 80 }],
      validate: { validator: (v) => v.length >= 1 && v.length <= 10, message: "organizers must have 1 to 10 names." }
    },
    menu: { type: [menuItemSchema], default: [] },
    // Free-text notes for the caterer, e.g. "All meat must be halal".
    dietaryRequirements: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
    // Diets the host wants the whole event to cater for: keys from utils/dietaryTags.js (#11).
    dietaryTags: { type: [{ type: String, enum: DIETARY_TAGS }], default: [] },
    // The host's own needs that aren't on the shared list, e.g. "no shellfish". Never mixed into dietaryTags.
    customDietaryTags: { type: [{ type: String, trim: true, lowercase: true, maxlength: MAX_CUSTOM_TAG_LENGTH }], default: [] },
    status: { type: String, enum: EVENT_STATUSES, default: "draft" },
    cancellationReason: { type: String, trim: true, maxlength: 300, default: null },
    inviteToken: { type: String, unique: true, sparse: true, select: false },
    invitation: { type: invitationSchema, default: null },
    rsvps: { type: [rsvpSchema], default: [] },
    // Headcount the current plannedQuantity values were last calculated for.
    foodPlan: {
      headcount: { type: Number, min: 0, default: null },
      updatedAt: { type: Date, default: null }
    },
    history: { type: [historySchema], default: [] },
    seedKey: { type: String, unique: true, sparse: true }
  },
  // optimisticConcurrency: a save fails if another request changed the event after it was read.
  { timestamps: true, collection: "events", optimisticConcurrency: true }
);

// The "my events" list: one user's events by date.
eventSchema.index({ owner: 1, eventDate: 1 });
eventSchema.index({ status: 1, eventDate: 1 });
eventSchema.index({ division: 1 });

module.exports = mongoose.model("Event", eventSchema);
Object.assign(module.exports, {
  EVENT_TYPES,
  EVENT_THEMES,
  DIVISIONS,
  EVENT_STATUSES,
  LOCKED_STATUSES,
  STATUS_TRANSITIONS,
  MENU_CATEGORIES,
  FOOD_UNITS,
  CONTINUOUS_UNITS,
  maxPortionPerGuest,
  DIETARY_TAGS,
  MAX_CUSTOM_TAGS,
  MAX_GUEST_CUSTOM_NEEDS,
  MAX_CUSTOM_TAG_LENGTH,
  INVITATION_TEMPLATES,
  INVITATION_PALETTES,
  INVITATION_FONTS,
  RSVP_RESPONSES,
  MAX_PARTY_SIZE
});
