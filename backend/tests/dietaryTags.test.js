const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const {
  DIETARY_TAGS, DIETARY_LABELS, ALLERGY_TAGS, normalizeDietaryTag, normalizeDietaryTags
} = require("../utils/dietaryTags");
const Event = require("../models/Event");

// The tags saved data may already use. Adding new tags is fine; changing these breaks saved events
// and food posts. If this test fails, put the old tag back and add the new one at the end instead.
const SAVED_TAGS = ["vegetarian", "vegan", "halal", "gluten_free", "nut_free", "dairy_free", "diabetic"];

describe("shared dietary tag list (utils/dietaryTags.js)", () => {
  test("existing tags are never renamed, removed or reordered (only add new ones at the end)", () => {
    assert.deepEqual(DIETARY_TAGS.slice(0, SAVED_TAGS.length), SAVED_TAGS);
  });

  test("keys are lowercase with underscores, and every tag has a label", () => {
    for (const tag of DIETARY_TAGS) {
      assert.match(tag, /^[a-z]+(_[a-z]+)*$/);
      assert.equal(typeof DIETARY_LABELS[tag], "string", `label for ${tag}`);
    }
    assert.deepEqual(Object.keys(DIETARY_LABELS).sort(), [...DIETARY_TAGS].sort());
    assert.equal(new Set(DIETARY_TAGS).size, DIETARY_TAGS.length);
    assert.ok(ALLERGY_TAGS.every((tag) => DIETARY_TAGS.includes(tag)));
  });

  test("the list can't be changed by code that imports it", () => {
    assert.throws(() => DIETARY_TAGS.push("keto"));
    assert.throws(() => { "use strict"; DIETARY_LABELS.halal = "x"; });
  });

  test("events use exactly the shared list", () => {
    assert.equal(Event.DIETARY_TAGS, DIETARY_TAGS);
    assert.deepEqual(Event.schema.path("rsvps").schema.path("dietaryNeeds").caster.enumValues, [...DIETARY_TAGS]);
    assert.deepEqual(Event.schema.path("menu").schema.path("dietaryTags").caster.enumValues, [...DIETARY_TAGS]);
  });
});

describe("normalizing tags from requests", () => {
  test("case, spaces and hyphens don't matter", () => {
    for (const [input, key] of [
      ["halal", "halal"], ["Halal", "halal"], ["  HALAL ", "halal"],
      ["gluten_free", "gluten_free"], ["Gluten-free", "gluten_free"], ["gluten free", "gluten_free"],
      ["NUT-FREE", "nut_free"], ["dairy  free", "dairy_free"]
    ]) {
      assert.equal(normalizeDietaryTag(input), key, JSON.stringify(input));
    }
  });

  test("anything not on the list is null", () => {
    for (const input of ["keto", "", "   ", "halal!", "gluten__free", null, undefined, 5, ["halal"], { tag: "halal" }]) {
      assert.equal(normalizeDietaryTag(input), null, JSON.stringify(input));
    }
  });

  test("lists drop repeats, keep list order and report unknown values", () => {
    assert.deepEqual(
      normalizeDietaryTags(["Vegan", "halal", "HALAL", "no shellfish", "vegetarian", 7]),
      { tags: ["vegetarian", "vegan", "halal"], unknown: ["no shellfish", 7] }
    );
    assert.deepEqual(normalizeDietaryTags([]), { tags: [], unknown: [] });
    assert.deepEqual(normalizeDietaryTags(undefined), { tags: [], unknown: [] });
  });
});
