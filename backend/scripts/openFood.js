// Open surplus food for the demo accounts that stays usable for at least two weeks.
// Used by `npm run seed:all` and `npm run seed:showcase`.
//
// Everything is made the way the app itself allows, so every record can then be read, edited,
// reserved or deleted in the app like anything a user made:
//   - A food post's pickup window is at most 72 hours (FoodListing.MAX_PICKUP_WINDOW_HOURS), so one
//     post can't last two weeks. Instead the donor has a ROTA: one post after another, each with a
//     72-hour window, so there is always open food for the next OPEN_DAYS days.
//   - A food request's deadline is at most 30 days away (FoodRequest.MAX_DEADLINE_DAYS), so a request
//     simply lasts a day longer than the food.
// Nothing is reserved, so the donor can still edit or delete every post, and each coordinator can
// still edit or cancel their request.
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// At least two weeks, with a day to spare.
const OPEN_DAYS = 15;
const SLOT_HOURS = FoodListing.MAX_PICKUP_WINDOW_HOURS;
// The rota's windows start at fixed times: every 72 hours from midnight on 1 Jan 2026 in Dhaka.
// Running the seed again therefore finds the same posts instead of adding new ones.
const ROTA_START = Date.UTC(2025, 11, 31, 18);

const MIRPUR_2 = { address: "Community Centre, Road 7, Mirpur 2, Dhaka", lat: 23.8103, lon: 90.355 };
const MIRPUR_1 = { address: "Section 1, Mirpur 1, Dhaka", lat: 23.7956, lon: 90.3537 };
const PALLABI = { address: "Pallabi Community Kitchen, Mirpur 12, Dhaka", lat: 23.8256, lon: 90.3655 };

// Matches Hope Orphanage's request (kg, halal). The titles take turns.
const KG_POSTS = [
  { title: "Chicken biryani", description: "Left over from a wedding lunch, packed in foil trays.", pickupLocation: MIRPUR_2 },
  { title: "Beef tehari", description: "Cooked for a holud night, kept in sealed pots.", pickupLocation: PALLABI },
  { title: "Chicken polao", description: "Extra from a community iftar, still in the serving trays.", pickupLocation: MIRPUR_2 }
].map((post) => ({ ...post, quantity: 30, unit: "kg", dietaryTags: ["halal"] }));

// Matches Street Meals Dhaka's request (meal boxes). Never suggested for a request in kg.
const BOX_POSTS = [
  { title: "Vegetable pulao meal boxes", description: "Packed meal boxes from a corporate lunch.", pickupLocation: MIRPUR_1 },
  { title: "Khichuri and egg meal boxes", description: "Boxed lunch from a school event.", pickupLocation: MIRPUR_1 }
].map((post) => ({ ...post, quantity: 25, unit: "meal_box", dietaryTags: ["vegetarian", "halal"] }));

// The rota's windows that cover now until at least OPEN_DAYS from now: [{ slot, start, end }].
// The first one is open now (it may have started earlier).
function rotaWindows(now = new Date(), days = OPEN_DAYS) {
  const length = SLOT_HOURS * HOUR;
  const until = now.getTime() + days * DAY;
  const windows = [];
  for (let slot = Math.floor((now.getTime() - ROTA_START) / length); ROTA_START + slot * length < until; slot += 1) {
    const start = ROTA_START + slot * length;
    windows.push({ slot, start: new Date(start), end: new Date(start + length) });
  }
  return windows;
}

// One post per window, taking turns through `posts`. A window that already has a post of this unit is
// kept as it is, even if the post was reserved or edited in the app since, so running the seed again
// adds nothing. A post deleted in the app is made again on the next run.
async function seedRota(donor, posts, now) {
  const results = [];
  for (const { slot, start, end } of rotaWindows(now)) {
    const fields = posts[slot % posts.length];
    const existing = await FoodListing.findOne({ donor: donor._id, unit: fields.unit, pickupStart: start });
    if (existing) {
      results.push({ listing: existing, created: false });
      continue;
    }
    const listing = await FoodListing.create({
      donor: donor._id, ...fields, remainingQuantity: fields.quantity, pickupStart: start, pickupEnd: end
    });
    results.push({ listing, created: true });
  }
  return results;
}

// An open request that lasts a day longer than the food. An open one that lasts long enough is kept.
async function seedOpenRequest(coordinator, fields, now) {
  const days = Math.min(OPEN_DAYS + 1, FoodRequest.MAX_DEADLINE_DAYS);
  const deadline = new Date(now.getTime() + days * DAY);
  const existing = await FoodRequest.findOne({
    coordinator: coordinator._id, unit: fields.unit, status: { $in: FoodRequest.OPEN_STATUSES },
    deadline: { $gte: new Date(deadline.getTime() - DAY) }
  });
  if (existing) return { request: existing, created: false };
  const request = await FoodRequest.create({ coordinator: coordinator._id, ...fields, deadline });
  return { request, created: true };
}

// The donor's two rotas, and a request from each coordinator that the rotas match.
async function seedOpenFood({ donor, hope, street, now = new Date() }) {
  const kgPosts = await seedRota(donor, KG_POSTS, now);
  const boxPosts = await seedRota(donor, BOX_POSTS, now);
  const hopeRequest = hope && await seedOpenRequest(hope, {
    quantity: 20, unit: "kg", dietaryNeeds: ["halal"], peopleToServe: 60,
    location: { address: "Hope Orphanage, Road 3, Mirpur 10, Dhaka", lat: 23.8069, lon: 90.3687 },
    notes: "Dinner for the children. We can pick up by van."
  }, now);
  const streetRequest = street && await seedOpenRequest(street, {
    quantity: 10, unit: "meal_box", peopleToServe: 10,
    location: { address: "Kamalapur Railway Station, Dhaka", lat: 23.7322, lon: 90.4256 },
    notes: "Evening round at the station."
  }, now);
  return { kgPosts, boxPosts, hopeRequest, streetRequest };
}

// One line for the seed's summary, e.g. "6 posts of 30 kg halal (3 new), open until 12 Jan 2027".
function rotaSummary(results, what) {
  const added = results.filter((r) => r.created).length;
  const last = results.reduce((max, r) => Math.max(max, r.listing.pickupEnd.getTime()), 0);
  const until = new Date(last).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" });
  return `${results.length} food posts of ${what} (${added} new), one after another, open until ${until}`;
}

module.exports = { OPEN_DAYS, KG_POSTS, BOX_POSTS, rotaWindows, seedRota, seedOpenRequest, seedOpenFood, rotaSummary };
