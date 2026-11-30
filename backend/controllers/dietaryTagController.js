// GET /api/dietary-tags - the shared diet list from utils/dietaryTags.js, for the React pages (#11).
// No login needed: guests use it when they RSVP (#13), and donors and coordinators for food posts (#24, #26).
// Pages read the list from here instead of keeping their own copy, so they always match the backend.
const { DIETARY_TAGS, DIETARY_LABELS, ALLERGY_TAGS } = require("../utils/dietaryTags");

function listDietaryTags(req, res) {
  res.json({
    success: true,
    count: DIETARY_TAGS.length,
    data: DIETARY_TAGS.map((tag) => ({ tag, label: DIETARY_LABELS[tag], allergy: ALLERGY_TAGS.includes(tag) }))
  });
}

module.exports = { listDietaryTags };
