// The invitation designs the app allows (#74): colour palettes and fonts a host (or AI) can pick for
// an invitation, on top of its template (#12). Only these ids are ever stored; the page draws them
// from its own copy of this list (frontend/src/lib/events.js), so no colour or style text from a
// person or from AI reaches the page.
//
// Every palette keeps text readable: the heading, message and accent (date/venue line) colours each
// have a contrast ratio of at least 4.5:1 with the background (WCAG AA for normal text). The modern
// template draws its band in the heading colour with background-coloured text: the same pair.
// tests/aiDesign.test.js and frontend/src/lib/events.test.js check this for every palette.

const MIN_CONTRAST = 4.5;

const PALETTES = Object.freeze({
  gold: { label: "Gold", description: "Warm cream with gold-brown text", background: "#FFFBEB", heading: "#78350F", text: "#1F2937", accent: "#92400E" },
  rose: { label: "Rose", description: "Soft pink with deep rose text", background: "#FFF1F2", heading: "#9F1239", text: "#1F2937", accent: "#9F1239" },
  emerald: { label: "Emerald", description: "Fresh mint with deep green text", background: "#ECFDF5", heading: "#065F46", text: "#1F2937", accent: "#047857" },
  royal: { label: "Royal", description: "Pale lavender-blue with indigo text", background: "#EEF2FF", heading: "#3730A3", text: "#1F2937", accent: "#4338CA" },
  mehndi: { label: "Mehndi", description: "Light leaf green with olive text, for holud and mehndi nights", background: "#F7FEE7", heading: "#365314", text: "#1F2937", accent: "#3F6212" },
  sky: { label: "Sky", description: "Light sky blue with sea-blue text", background: "#F0F9FF", heading: "#075985", text: "#1F2937", accent: "#0369A1" },
  plum: { label: "Plum", description: "Light lilac with purple text", background: "#FAF5FF", heading: "#6B21A8", text: "#1F2937", accent: "#7E22CE" },
  midnight: { label: "Midnight", description: "Dark navy with gold and white text, for evening events", background: "#111827", heading: "#FDE68A", text: "#F9FAFB", accent: "#FCD34D" },
  slate: { label: "Slate", description: "White with dark grey text, plain and calm", background: "#FFFFFF", heading: "#111827", text: "#374151", accent: "#4B5563" }
});

// Fonts already on people's devices (nothing is downloaded), all easy to read.
const FONTS = Object.freeze({
  serif: { label: "Classic serif", description: "Traditional, like a printed card" },
  sans: { label: "Clean sans-serif", description: "Simple and modern" },
  elegant: { label: "Elegant serif", description: "Graceful book-style letters" },
  rounded: { label: "Friendly rounded", description: "Soft and informal" }
});

const PALETTE_IDS = Object.freeze(Object.keys(PALETTES));
const FONT_IDS = Object.freeze(Object.keys(FONTS));

// WCAG 2 relative luminance and contrast ratio of two #RRGGBB colours.
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrastRatio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

module.exports = { PALETTES, FONTS, PALETTE_IDS, FONT_IDS, MIN_CONTRAST, contrastRatio };
