// AI invitation designs (#74): AI suggests a template, colour palette and font for the invitation,
// chosen to fit the event. The facts sent to Gemini, the prompt, and the check of its answer.
// The route is POST /api/events/:id/ai/invitation-design (controllers/aiHelpController.js).
//
// AI only picks ids from the app's own lists (models/Event.js, utils/invitationDesign.js). Anything
// else in its answer (HTML, CSS, colour codes) is never read, stored or shown.
const { INVITATION_TEMPLATES } = require("../models/Event");
const { PALETTES, FONTS, PALETTE_IDS, FONT_IDS } = require("./invitationDesign");
const { partOfDay } = require("./aiWording");
const { checkChanges } = require("./aiSuggestions");

const MAX_REASON = 200;

// What each template looks like (the same words as the invitation editor, frontend/src/lib/events.js).
const TEMPLATE_DESCRIPTIONS = Object.freeze({
  classic: "Centered, elegant serif text with a double border",
  floral: "Soft colours with a flower trim",
  modern: "Bold heading on a dark band",
  minimal: "Plain and simple",
  // The illustrated collection: each has its own colours and lettering, so palette and font don't change it.
  royal_red: "Illustrated wedding card: deep red with marigold garlands and gold mandalas",
  gaye_holud: "Illustrated gaye holud card: turmeric yellow with marigold strings and banana leaves",
  alpona_white: "Illustrated card: clean white with a red alpona, for a bou-bhat or walima",
  mehndi_night: "Illustrated mehndi night card: deep henna green with paisleys and oil lamps",
  balloon_party: "Illustrated birthday card: butter yellow with balloons, bunting and confetti",
  cake_candles: "Illustrated birthday card: soft pink with a layered cake and candles",
  rose_years: "Illustrated anniversary card: rose blush with a bouquet and two rings",
  eid_lanterns: "Illustrated card: night blue with a crescent moon and lanterns, for Eid or iftar",
  boishakh: "Illustrated festival card: white and red with a sun, kites and mango leaves",
  pitha_winter: "Illustrated winter festival card: cream with mustard flowers and pitha",
  gala_night: "Illustrated formal card: midnight with gold art-deco fans, for corporate evenings"
});

// What Gemini is told: the kind of event and its current design. Never the title, venue, guests or text.
function designFacts(event) {
  const invitation = event.invitation || {};
  return {
    eventType: event.eventType,
    division: event.division,
    expectedGuests: event.guestCount,
    partOfDay: partOfDay(event.eventDate),
    hasCoverPicture: Boolean(invitation.coverImage),
    current: { template: invitation.template || null, palette: invitation.palette || null, font: invitation.font || null }
  };
}

function designPrompt(facts) {
  const options = {
    templates: INVITATION_TEMPLATES.map((id) => ({ id, looks: TEMPLATE_DESCRIPTIONS[id] })),
    palettes: PALETTE_IDS.map((id) => ({ id, looks: PALETTES[id].description })),
    fonts: FONT_IDS.map((id) => ({ id, looks: FONTS[id].description }))
  };
  const shape = { template: "floral", palette: "rose", font: "elegant", reason: "Soft rose and a graceful font suit an evening wedding." };
  return [
    "You suggest a design for an event invitation in Bangladesh.",
    `Event facts (JSON): ${JSON.stringify(facts)}`,
    `The only designs the app has (JSON): ${JSON.stringify(options)}`,
    "Pick one template, one palette and one font by id from these lists, to fit the kind of event and its part of the day.",
    `Answer with JSON only, in this shape: ${JSON.stringify(shape)}`,
    `reason: one plain sentence under ${MAX_REASON} characters. Do not send HTML, CSS or colour codes.`
  ].join("\n");
}

// Checks Gemini's answer. Returns { design: { template, palette, font, reason } } or { problem }.
// Only the three ids and the reason are kept.
function parseDesign(json) {
  if (json === null || typeof json !== "object" || Array.isArray(json)) return { problem: "the answer must be an object" };
  const { template, palette, font } = json;
  if (!INVITATION_TEMPLATES.includes(template)) return { problem: `template "${template}" isn't one of the app's templates` };
  if (!PALETTE_IDS.includes(palette)) return { problem: `palette "${palette}" isn't one of the app's palettes` };
  if (!FONT_IDS.includes(font)) return { problem: `font "${font}" isn't one of the app's fonts` };
  const reason = typeof json.reason === "string" ? json.reason.trim().replace(/\s+/g, " ") : "";
  if (reason.length < 3) return { problem: "reason is missing" };
  if (/[<>{}]|#[0-9a-f]{3,8}\b|rgb\(/i.test(reason)) return { problem: "reason has HTML, CSS or colour codes" };
  const problem = checkChanges("template", { template, palette, font });
  if (problem) return { problem };
  return { design: { template, palette, font, reason: reason.slice(0, MAX_REASON) } };
}

module.exports = { TEMPLATE_DESCRIPTIONS, designFacts, designPrompt, parseDesign };
