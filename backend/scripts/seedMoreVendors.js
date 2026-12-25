require("dotenv").config();

// More demo vendors, so the vendors page has plenty to browse: 12 venues, 12 restaurants and
// 12 caterers across Dhaka, Chattogram, Sylhet, Rajshahi, Khulna and Barishal.
//
//   npm run seed:vendors              add the ones that are missing (safe to run again)
//   npm run seed:vendors -- --reset   put these 36 back to how this file describes them
//   npm run seed:vendors -- --remove  delete these 36 vendors and their accounts, nothing else
//
// The businesses are made up: real areas, but invented names, phone numbers and example.com
// emails, so no real business is shown as "Verified by Utshob" with prices it never set. Prices
// follow what Dhaka news and hotel offers reported in 2025: community centres about ৳25,000 to
// ৳80,000 a shift, wedding meals about ৳650 to ৳4,000 a guest, party menus ৳600 to ৳2,000.
// Photos are from Wikimedia Commons (frontend/public/images/vendors, credits in CREDITS.md there
// and in frontend/src/lib/vendorPhotoCredits.js, shown on each profile).
const mongoose = require("mongoose");
const Provider = require("../models/Provider");
const User = require("../models/User");
const { hashPassword } = require("../utils/password");
const { addDays, todayInDhaka } = require("../utils/availability");

const SEED_PASSWORD = process.env.SEED_USER_PASSWORD || "password123";
const SEED_PREFIX = "more-vendors-";

const { ObjectId } = mongoose.Types;
// Ids from this file's own prefix (a03a to a03f belong to the other seeds): providers 1 to 99,
// their vendor accounts 101 to 199, packages 1001 and up.
const oid = (n) => new ObjectId(`a04a${String(n).padStart(20, "0")}`);

// [name, file] -> a photo; files are in frontend/public/images (vendors/ unless a path is given).
const photo = (file) => {
  const url = file.startsWith("/") ? file : `/images/vendors/${file}.webp`;
  return { url, publicId: `seed-local/${url.replace(/^\/images\//, "").replace(/\.webp$/, "")}` };
};

// lat/lon of each area, roughly its centre, so distance search works.
const PLACES = {
  "Mirpur 10": ["Mirpur 10", "Dhaka", 23.8069, 90.3687],
  "Mirpur 1": ["Mirpur 1", "Dhaka", 23.7956, 90.3537],
  Banani: ["Banani", "Dhaka", 23.7937, 90.4066],
  "Gulshan 1": ["Gulshan 1", "Dhaka", 23.7806, 90.4163],
  Khilgaon: ["Khilgaon", "Dhaka", 23.7515, 90.426],
  "Uttara Sector 7": ["Uttara", "Dhaka", 23.8733, 90.3966],
  Purbachal: ["Purbachal", "Dhaka", 23.84, 90.52],
  Dhanmondi: ["Dhanmondi", "Dhaka", 23.7461, 90.3742],
  Tejgaon: ["Tejgaon", "Dhaka", 23.759, 90.392],
  "Bashundhara R/A": ["Bashundhara", "Dhaka", 23.8193, 90.4526],
  Wari: ["Wari", "Dhaka", 23.718, 90.4199],
  Bangshal: ["Bangshal", "Dhaka", 23.7173, 90.4062],
  Lalbagh: ["Lalbagh", "Dhaka", 23.7194, 90.3883],
  Mohammadpur: ["Mohammadpur", "Dhaka", 23.765, 90.358],
  Motijheel: ["Motijheel", "Dhaka", 23.733, 90.4172],
  Shyamoli: ["Shyamoli", "Dhaka", 23.774, 90.365],
  Agrabad: ["Agrabad", "Chattogram", 22.326, 91.812],
  Khulshi: ["Khulshi", "Chattogram", 22.362, 91.808],
  "GEC Circle": ["GEC Circle", "Chattogram", 22.359, 91.822],
  "Sylhet Uposhohor": ["Uposhohor", "Sylhet", 24.888, 91.879],
  Amberkhana: ["Amberkhana", "Sylhet", 24.905, 91.869],
  "Rajshahi Uposhohor": ["Uposhohor", "Rajshahi", 24.379, 88.605],
  "Shaheb Bazar": ["Shaheb Bazar", "Rajshahi", 24.364, 88.6],
  Sonadanga: ["Sonadanga", "Khulna", 22.815, 89.55],
  "KDA Avenue": ["KDA Avenue", "Khulna", 22.819, 89.556],
  "Sadar Road": ["Sadar Road", "Barishal", 22.701, 90.363]
};

// Every vendor: [slug, name, category, place, street, description, [min, max], outside catering
// fee (null = not allowed; venues and restaurants only), photos, packages, closed shifts].
// A package is [name, "per_guest" | "flat", price, min, max, inclusions, description].
const VENDORS = [
  // ---------- venues ----------
  ["shapla-kunja", "Shapla Kunja Convention Hall", "venue", "Mirpur 10", "Road 3, Section 10", "Two air-conditioned floors for weddings and receptions, with a bridal room, a generator and parking for 60 cars.", [150, 700], 20000,
    ["party-hall-chandelier", "stage-golden-drapes", "lit-entry-passage", "/images/venue.webp", "stage-flowers-marigold"],
    [["Evening hall rent", "flat", 85000, 150, 700, ["Hall for 6 hours", "Stage and lights", "Generator back-up", "Bridal room"], "The hall only; bring your own caterer."],
     ["Wedding night with dinner", "per_guest", 1450, 300, 700, ["Hall", "Stage decoration", "Kacchi dinner", "Borhani and firni", "Waiters"], ""]]],
  ["neel-akash-rooftop", "Neel Akash Rooftop", "venue", "Banani", "Road 11, Block H", "An open rooftop with fairy lights and a covered half, for engagements, birthdays and small receptions.", [40, 200], 0,
    ["rooftop-garden-dining", "night-stage-lights", "round-tables-lawn", "lawn-mocktail-tables"],
    [["Rooftop evening", "flat", 60000, 40, 200, ["Rooftop for 4 hours", "Fairy lights", "Sound system"], ""],
     ["Rooftop dinner party", "per_guest", 1600, 40, 150, ["Rooftop", "Buffet dinner", "Mocktail counter"], ""]], ["morning"]],
  ["bokul-tola", "Bokul Tola Community Centre", "venue", "Khilgaon", "Khilgaon Chowdhury Para", "A friendly neighbourhood community centre for Holud, Aqiqah and family dawats. Simple, clean and easy on the budget.", [100, 450], 0,
    ["pavilion-tables", "stage-flowers-lights", "/images/gaye-holud.webp"],
    [["Day shift", "flat", 30000, 100, 450, ["Hall from 10am to 4pm", "Chairs and tables", "Kitchen space"], ""],
     ["Evening shift", "flat", 42000, 100, 450, ["Hall from 6pm to 11pm", "Chairs and tables", "Kitchen space", "Stage"], ""]]],
  ["rajkonna-banquet", "Rajkonna Banquet", "venue", "Uttara Sector 7", "Sector 7, Road 15", "A grand banquet with chandeliers and a long walkway stage. Popular for big weddings in Uttara.", [200, 1000], 35000,
    ["stage-golden-drapes", "lit-entry-passage", "party-hall-chandelier", "/images/event-decoration.webp", "stage-flowers-marigold"],
    [["Royal wedding night", "per_guest", 1850, 300, 1000, ["Hall", "Walkway stage", "Floral decoration", "Mughlai dinner", "Photo corner"], ""],
     ["Hall only, full evening", "flat", 220000, 200, 1000, ["Hall for 6 hours", "Stage", "Lights and sound"], ""]]],
  ["shishir-garden", "Shishir Garden Lawn", "venue", "Purbachal", "Sector 4, Purbachal", "An open lawn with a pavilion, great for winter Holud and outdoor weddings. Bring any caterer.", [100, 1200], 0,
    ["lawn-dinner-night", "pavilion-wide", "lawn-mocktail-tables", "round-tables-lawn", "lawn-dinner-guests"],
    [["Garden Holud", "flat", 120000, 100, 600, ["Lawn for the day", "Holud stage", "Marigold decoration", "Lights"], ""],
     ["Lawn and pavilion wedding", "flat", 260000, 300, 1200, ["Lawn and pavilion", "Stage", "Tables and chairs", "Generator"], ""]]],
  ["joyoti-hall", "Joyoti Party Hall", "venue", "Dhanmondi", "Road 8A, Dhanmondi", "A cosy hall for birthdays, engagements and small receptions, with its own sound system.", [60, 300], 10000,
    ["party-hall-chandelier", "stage-flowers-lights", "/images/alpona.webp"],
    [["Birthday evening", "flat", 45000, 60, 200, ["Hall for 4 hours", "Balloon stage", "Sound system"], ""],
     ["Engagement package", "per_guest", 1300, 80, 300, ["Hall", "Stage decoration", "Dinner buffet"], ""]]],
  ["kashful-centre", "Kashful Conference & Party Centre", "venue", "Bashundhara R/A", "Block C, Bashundhara", "A modern hall that splits in two: conferences by day, parties at night. Projector and Wi-Fi included.", [50, 500], 15000,
    ["party-hall-chandelier", "/images/office-buffet.webp", "round-tables-lawn"],
    [["Corporate day", "per_guest", 1200, 50, 300, ["Hall from 9am to 5pm", "Projector", "Lunch and two tea breaks"], ""],
     ["Evening party", "flat", 90000, 100, 500, ["Hall for 5 hours", "Stage", "Lights and sound"], ""]]],
  ["moyurponkhi", "Moyurponkhi Convention Centre", "venue", "Agrabad", "Agrabad Access Road", "Chattogram's large wedding hall with two stages, ideal for mezban and big receptions.", [200, 900], 25000,
    ["stage-golden-drapes", "pavilion-tables", "lit-entry-passage", "stage-flowers-marigold"],
    [["Mezban hall", "flat", 140000, 300, 900, ["Hall for the day", "Two serving lines", "Generator"], ""],
     ["Reception with dinner", "per_guest", 1350, 200, 900, ["Hall", "Stage decoration", "Dinner", "Waiters"], ""]]],
  ["hilltop-pavilion", "Hilltop Pavilion", "venue", "Khulshi", "Khulshi Hill Road", "A pavilion on the hill with a view of the city, for intimate weddings and garden parties.", [80, 400], 0,
    ["round-tables-lawn", "lawn-dinner-night", "night-stage-lights"],
    [["Garden evening", "flat", 75000, 80, 400, ["Pavilion and lawn", "Lights", "Tables and chairs"], ""]]],
  ["surma-tara", "Surma Tara Hall", "venue", "Sylhet Uposhohor", "Block B, Uposhohor", "A bright hall in Sylhet for weddings, Walima and family events, with a separate ladies' area.", [150, 600], 15000,
    ["stage-flowers-lights", "pavilion-wide", "/images/venue.webp"],
    [["Walima hall", "flat", 70000, 150, 600, ["Hall for 6 hours", "Separate ladies' area", "Stage"], ""],
     ["Wedding with dinner", "per_guest", 1250, 200, 600, ["Hall", "Decoration", "Dinner"], ""]]],
  ["padma-paar", "Padma Paar Community Hall", "venue", "Rajshahi Uposhohor", "Sector 2, Uposhohor", "A spacious community hall near the river, for weddings and Aqiqah at a fair price.", [100, 500], 0,
    ["pavilion-tables", "stage-flowers-marigold", "lawn-dinner-guests"],
    [["Day shift", "flat", 25000, 100, 500, ["Hall from 10am to 4pm", "Chairs and tables"], ""],
     ["Evening shift", "flat", 35000, 100, 500, ["Hall from 6pm to 11pm", "Chairs and tables", "Stage"], ""]]],
  ["rupsha-banquet", "Rupsha Banquet", "venue", "Sonadanga", "Sonadanga Main Road", "Khulna's banquet hall for receptions and corporate dinners, with a lift and generator.", [120, 600], 20000,
    ["party-hall-chandelier", "stage-golden-drapes", "night-stage-lights"],
    [["Reception night", "per_guest", 1200, 150, 600, ["Hall", "Stage", "Dinner", "Waiters"], ""],
     ["Hall only", "flat", 65000, 120, 600, ["Hall for 6 hours", "Lights and sound"], ""]]],

  // ---------- restaurants ----------
  ["jharokha-dining", "Jharokha Dining", "restaurant", "Gulshan 1", "Gulshan Avenue", "Mughlai and North Indian food with a private dining floor for parties of up to 120.", [20, 120], null,
    ["dining-glassware", "shared-feast-spread", "beef-kebab", "dining-long-hall"],
    [["Mughlai party set", "per_guest", 1350, 20, 120, ["Starter", "Kacchi or polao", "Chicken tikka", "Dessert", "Soft drinks"], ""],
     ["Corporate buffet", "per_guest", 1650, 30, 120, ["Buffet with 12 items", "Private floor", "Projector"], ""]]],
  ["mohona-restaurant", "Mohona Restaurant & Party Floor", "restaurant", "Mirpur 1", "Mirpur 1 Main Road", "Home-style Bangladeshi food and a party floor that fits 150, close to the zoo.", [30, 150], null,
    ["dining-red-chairs", "polao-dish", "shared-feast-table", "ilish-bhaat"],
    [["Family dawat", "per_guest", 750, 30, 150, ["Polao", "Chicken roast", "Beef rezala", "Salad", "Firni"], ""],
     ["Birthday party set", "per_guest", 950, 30, 120, ["Party floor for 3 hours", "Set menu", "Cake table"], ""]]],
  ["chhad-garden-cafe", "Chhad Garden Café", "restaurant", "Dhanmondi", "Road 27, Dhanmondi", "A rooftop café with plants and string lights, for birthdays, small engagements and get-togethers.", [15, 80], null,
    ["rooftop-garden-dining", "pizza-table", "pasta-plate", "starter-platter"],
    [["Birthday set", "per_guest", 900, 15, 80, ["Pizza or pasta", "Starters", "Mocktail", "Decoration corner"], ""]], ["morning"]],
  ["ilish-ghat", "Ilish Ghat", "restaurant", "Wari", "Rankin Street, Wari", "Riverside Bengali food: shorshe ilish, bhorta and fish fries, cooked the Old Dhaka way.", [25, 100], null,
    ["ilish-curry", "ilish-rice-plate", "fish-fry", "dining-wood-table"],
    [["Ilish lunch", "per_guest", 850, 25, 100, ["Rice", "Shorshe ilish", "Three bhortas", "Dal", "Doi"], ""]]],
  ["kolorob-kitchen", "Kolorob Kitchen", "restaurant", "Bashundhara R/A", "Block D, Bashundhara", "Chinese and Thai food in a big, bright dining hall that families book for parties.", [20, 150], null,
    ["japchae-plate", "noodles-dinner", "dining-long-hall", "starter-platter"],
    [["Chinese party set", "per_guest", 800, 20, 150, ["Soup", "Fried rice", "Chilli chicken", "Vegetables", "Soft drinks"], ""],
     ["Thai dinner buffet", "per_guest", 1100, 40, 150, ["Buffet with 10 items", "Dessert", "Private corner"], ""]]],
  ["pinewood-grill", "Pinewood Grill", "restaurant", "Banani", "Road 17, Banani", "Grills and continental food in a quiet dining room, for team dinners and anniversaries.", [15, 60], null,
    ["dining-wood-table", "dining-glassware", "beef-kebab"],
    [["Grill night", "per_guest", 1900, 15, 60, ["Soup", "Mixed grill", "Two sides", "Dessert"], ""]], ["morning"]],
  ["nodir-dhare", "Nodir Dhare Floating Restaurant", "restaurant", "Purbachal", "Purbachal Lake Road", "A floating pavilion on the lake: Bangladeshi lunch and sunset tea for small groups.", [20, 90], null,
    ["floating-pavilion", "ilish-bhaat", "prawn-curry"],
    [["Lake lunch", "per_guest", 1200, 20, 90, ["Boat-side table", "Rice", "Prawn malaikari", "Fish fry", "Tea"], ""]]],
  ["shonali-biryani", "Shonali Biryani House", "restaurant", "Lalbagh", "Lalbagh Road", "Old Dhaka biryani house with a first floor for dawats. Kacchi cooked in a dum pot every day.", [30, 200], null,
    ["kacchi-dum-pot", "kacchi-serving", "borhani-glass", "dining-red-chairs"],
    [["Kacchi dawat", "per_guest", 600, 30, 200, ["Basmati kacchi", "Borhani", "Firni"], ""]]],
  ["pitha-ghor-uttara", "Teatime Pitha Ghor", "restaurant", "Uttara Sector 7", "Sector 7, Road 7", "Winter pitha, tea and snacks; a lovely place for a small Holud or a pitha party.", [15, 80], null,
    ["jhinuk-pitha", "khejur-pitha", "puli-pitha", "rosh-bora"],
    [["Pitha party", "per_guest", 450, 15, 80, ["Six kinds of pitha", "Tea", "Decorated corner"], ""]]],
  ["bay-view-dining", "Bay View Dining", "restaurant", "GEC Circle", "CDA Avenue, GEC Circle", "Chattogram favourites, from mezban beef to kala bhuna, with a party hall upstairs.", [25, 180], null,
    ["chatgaiya-biryani", "beef-kebab", "dining-long-hall", "shared-feast-spread"],
    [["Mezban special", "per_guest", 950, 25, 180, ["Mezban beef", "Chana dal", "Rice", "Dessert"], ""],
     ["Party buffet", "per_guest", 1250, 40, 180, ["Buffet with 10 items", "Party hall"], ""]]],
  ["cha-bagan-kitchen", "Cha Bagan Kitchen", "restaurant", "Amberkhana", "Amberkhana Point", "Sylheti home cooking with shatkora beef and seven-layer tea, and a room for 120.", [20, 120], null,
    ["dining-wood-table", "polao-kebab", "iftar-platter"],
    [["Sylheti dawat", "per_guest", 800, 20, 120, ["Polao", "Shatkora beef", "Chicken roast", "Seven-layer tea"], ""]]],
  ["mango-tree", "Mango Tree Restaurant", "restaurant", "Shaheb Bazar", "Shaheb Bazar Zero Point", "Rajshahi's family restaurant with kalai ruti, kebabs and a party floor.", [20, 100], null,
    ["shami-kebab", "dining-red-chairs", "puri-plate"],
    [["Family party set", "per_guest", 700, 20, 100, ["Kalai ruti", "Beef kebab", "Polao", "Doi"], ""]]],

  // ---------- caterers ----------
  ["puran-dhaka-kacchi", "Puran Dhaka Kacchi House", "caterer", "Bangshal", "Bangshal Road", "Basmati kacchi cooked in big dum pots by Old Dhaka bawarchis, delivered hot to any venue.", [50, 2000], null,
    ["kacchi-plate", "kacchi-dum-pot", "kacchi-plate-2", "borhani-glass", "payesh-bowl"],
    [["Basmati kacchi", "per_guest", 650, 50, 2000, ["Kacchi biryani", "Borhani", "Salad"], ""],
     ["Kacchi, roast and firni", "per_guest", 880, 100, 2000, ["Kacchi biryani", "Chicken roast", "Jali kebab", "Firni", "Borhani", "Waiters"], ""]]],
  ["mezban-bari", "Mezban Bari Caterers", "caterer", "Agrabad", "Agrabad Commercial Area", "Chattogram-style mezban for 100 to 3,000 guests: beef, nalla and chana dal, cooked on site.", [100, 3000], null,
    ["chatgaiya-biryani", "beef-kebab", "buffet-tray"],
    [["Chattogram mezban", "per_guest", 520, 100, 3000, ["Mezban beef", "Nalla curry", "Chana dal", "Rice"], ""],
     ["Mezban with biryani", "per_guest", 720, 200, 3000, ["Mezban beef", "Chattogram biryani", "Chana dal", "Firni"], ""]]],
  ["holud-pitha-caterers", "Holud Pitha Ghor Caterers", "caterer", "Mohammadpur", "Tajmahal Road", "Pitha, sweets and snacks dressed up for Gaye Holud, with the trays and alpona decoration.", [50, 600], null,
    ["holud-sweets-spread", "holud-food-items", "holud-table", "pakon-pitha", "/images/gaye-holud.webp"],
    [["Holud pitha platter", "per_guest", 220, 50, 600, ["Six kinds of pitha", "Decorated trays", "Mishti"], ""],
     ["Holud snacks and sweets", "per_guest", 380, 50, 600, ["Pitha", "Fuchka counter", "Jilapi", "Fruit", "Tea"], ""]]],
  ["shorshe-ilish-catering", "Shorshe Ilish Catering", "caterer", "Khilgaon", "Khilgaon Taltola", "A fully Bengali fish menu: shorshe ilish, prawn malaikari and bhortas, for dawats and weddings.", [40, 800], null,
    ["ilish-curry", "prawn-curry", "fish-fry", "ilish-rice-plate"],
    [["Bengali fish menu", "per_guest", 950, 40, 800, ["Rice", "Shorshe ilish", "Prawn malaikari", "Bhorta", "Doi"], ""]]],
  ["royal-rezala", "Royal Rezala Caterers", "caterer", "Shyamoli", "Ring Road, Shyamoli", "Mughlai wedding catering with rezala, roast and kebab, and waiters in uniform.", [100, 2500], null,
    ["polao-dish", "polao-kebab", "shami-kebab", "buffet-tray"],
    [["Wedding classic", "per_guest", 780, 100, 2500, ["Polao", "Chicken roast", "Beef rezala", "Firni", "Borhani"], ""],
     ["Royal Mughlai", "per_guest", 1100, 150, 2500, ["Kacchi", "Roast", "Rezala", "Kebab", "Dessert", "Waiters"], ""]]],
  ["iftar-dastarkhan", "Iftar Dastarkhan Caterers", "caterer", "Motijheel", "Dilkusha C/A", "Iftar boxes and iftar mahfil buffets for offices, mosques and families.", [30, 1500], null,
    ["iftar-platter", "reshmi-jilapi", "buffet-tray"],
    [["Iftar box", "per_guest", 450, 30, 1500, ["Chola", "Piyaju", "Beguni", "Jilapi", "Dates", "Juice"], ""],
     ["Iftar mahfil buffet", "per_guest", 750, 50, 1000, ["Iftar items", "Haleem", "Biryani", "Serving staff"], ""]]],
  ["green-leaf-catering", "Green Leaf Healthy Catering", "caterer", "Gulshan 1", "Road 32, Gulshan 1", "Vegetarian, diabetic-friendly and low-oil menus, so every guest has something to eat.", [20, 400], null,
    ["rice-cutlets", "puri-plate", "shemai-bowl"],
    [["Healthy buffet", "per_guest", 900, 20, 400, ["Brown rice", "Vegetable curry", "Grilled chicken", "Salad bar", "Sugar-free dessert"], ""]]],
  ["office-lunch-box", "Office Lunch Box Co.", "caterer", "Tejgaon", "Tejgaon Industrial Area", "Lunch boxes and buffets for offices, seminars and trainings, delivered on time.", [20, 1000], null,
    ["/images/office-buffet.webp", "polao-kebab", "rice-cutlets"],
    [["Lunch box", "per_guest", 280, 20, 1000, ["Rice or polao", "Chicken", "Vegetable", "Water"], ""],
     ["Premium lunch box", "per_guest", 380, 20, 1000, ["Polao", "Chicken roast", "Egg", "Dessert", "Water"], ""]]],
  ["shatkora-caterers", "Sylheti Shatkora Caterers", "caterer", "Sylhet Uposhohor", "Block D, Uposhohor", "Sylheti wedding food with shatkora beef, akhni and seven-layer tea.", [50, 1200], null,
    ["polao-dish", "beef-kebab", "iftar-platter"],
    [["Sylheti wedding menu", "per_guest", 700, 50, 1200, ["Akhni", "Shatkora beef", "Chicken roast", "Firni"], ""]]],
  ["kalai-kebab", "Rajshahi Kalai & Kebab Caterers", "caterer", "Rajshahi Uposhohor", "Sector 3, Uposhohor", "Kalai ruti, kebabs and mango desserts in season, for any event in Rajshahi.", [30, 800], null,
    ["shami-kebab", "beef-kebab", "bakorkhani"],
    [["Kalai ruti feast", "per_guest", 480, 30, 800, ["Kalai ruti", "Beef bhuna", "Begun bhorta", "Kebab"], ""]]],
  ["sundarban-caterers", "Sundarban Caterers", "caterer", "KDA Avenue", "KDA Avenue, Khulna", "Khulna's chingri malaikari and chui jhal, cooked for weddings of up to 1,500.", [50, 1500], null,
    ["prawn-curry", "polao-dish", "fish-fry"],
    [["Khulna wedding menu", "per_guest", 680, 50, 1500, ["Polao", "Chingri malaikari", "Chui jhal beef", "Doi"], ""]]],
  ["barishal-feast", "Barishal Sweet & Feast", "caterer", "Sadar Road", "Sadar Road, Barishal", "Wedding food and sweets from Barishal: ilish, polao and roshmalai.", [40, 1000], null,
    ["ilish-bhaat", "rosh-bora", "payesh-bowl", "polao-dish"],
    [["Barishal wedding menu", "per_guest", 620, 40, 1000, ["Polao", "Ilish fry", "Chicken roast", "Roshmalai"], ""]]]
];

const shifts = (closed = []) => Provider.DEFAULT_SHIFTS.map((s) => ({ ...s, isAvailable: !closed.includes(s.name) }));

function buildVendors(now = new Date(), passwordHash = "") {
  const at = (days) => new Date(now.getTime() + days * 86400000);
  const day = (n) => addDays(todayInDhaka(now), n);
  let pkgNo = 1000;
  const users = [];
  const providers = VENDORS.map(([slug, name, category, place, street, description, [minGuests, maxGuests], fee, photos, packages, closed = []], i) => {
    const [area, city, lat, lon] = PLACES[place];
    const n = i + 1;
    const email = `bookings@${slug}.example.com`;
    // Joined between 3 and 14 months ago, so "On Utshob since" differs from vendor to vendor.
    const joined = at(-(90 + ((i * 37) % 330)));
    users.push({
      _id: oid(100 + n), name: `${name} Owner`, email, passwordHash, role: "vendor", coordinatorType: null,
      sessionVersion: 0, status: "active", createdAt: joined, updatedAt: joined
    });
    const docType = category === "venue" ? "venue_permit" : "food_safety_license";
    return {
      _id: oid(n),
      seedKey: `${SEED_PREFIX}${slug}`,
      owner: oid(100 + n),
      name,
      category,
      email,
      phone: `+8801712${String(400000 + n).padStart(6, "0")}`,
      description,
      location: { address: `${street}, ${area === city ? city : `${area}, ${city}`}`, area, city, lat, lon },
      capacity: { minGuests, maxGuests },
      outsideCatering: fee === null ? { allowed: false, fee: 0 } : { allowed: true, fee },
      photos: photos.map(photo),
      packages: packages.map(([pName, pricingType, price, min, max, inclusions, pDescription]) => {
        pkgNo += 1;
        return { _id: oid(pkgNo), name: pName, description: pDescription, pricingType, price, minGuests: min, maxGuests: max, inclusions, isActive: true, createdAt: joined, updatedAt: joined };
      }),
      // A busy day or two ahead for some, so the calendar isn't empty everywhere.
      blackoutDates: i % 3 === 0 ? [{ date: day(6 + (i % 9)), reason: "Booked for a private event" }] : [],
      shifts: shifts(closed),
      notifications: [],
      credential: {
        status: "approved",
        documents: [
          { _id: oid(5000 + n * 2), type: "trade_license", url: `https://files.example.com/${slug}/trade-license.pdf`, fileName: "trade-license.pdf", uploadedAt: joined },
          { _id: oid(5001 + n * 2), type: docType, url: `https://files.example.com/${slug}/${docType}.pdf`, fileName: `${docType}.pdf`, uploadedAt: joined }
        ],
        submittedAt: joined, reviewedAt: at(-80), reviewedBy: "admin", reviewNote: "", rejectionReason: ""
      },
      isActive: true,
      createdAt: joined,
      updatedAt: joined
    };
  });
  return { users, providers };
}

// Same rules as seedProvider.js: only records this file owns (by _id and seedKey, or email) are
// ever written or reset, and a clash with someone else's record is skipped, not overwritten.
async function writeAll(Model, docs, reset, ownedBy) {
  const counts = { inserted: 0, reset: 0, skipped: 0, blocked: 0 };
  for (const doc of docs) {
    try {
      if (reset) {
        const r = await Model.replaceOne({ _id: doc._id, [ownedBy]: doc[ownedBy] }, doc, { upsert: true, timestamps: false });
        counts[r.upsertedCount ? "inserted" : "reset"] += 1;
      } else {
        const { _id, ...fields } = doc;
        const r = await Model.updateOne({ _id }, { $setOnInsert: fields }, { upsert: true, timestamps: false });
        counts[r.upsertedCount ? "inserted" : "skipped"] += 1;
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
      counts.blocked += 1;
      console.warn(`  ! ${Model.modelName} ${doc._id} not written: a record with the same email or key exists that this seed does not own.`);
    }
  }
  return counts;
}

async function seedMoreVendors({ reset = false, now = new Date(), log = console.log } = {}) {
  await Promise.all([Provider.init(), User.init()]);
  const data = buildVendors(now, await hashPassword(SEED_PASSWORD));
  const summary = { users: await writeAll(User, data.users, reset, "email"), providers: await writeAll(Provider, data.providers, reset, "seedKey") };
  for (const [name, c] of Object.entries(summary)) {
    log(`  ${name}: ${c.inserted} inserted, ${c.reset} reset, ${c.skipped} already present (left unchanged), ${c.blocked} blocked`);
  }
  return summary;
}

// Deletes exactly the vendors and accounts this file made: matched by id AND seedKey or email.
async function removeMoreVendors({ log = console.log } = {}) {
  const { users, providers } = buildVendors();
  const p = await Provider.deleteMany({ $or: providers.map((v) => ({ _id: v._id, seedKey: v.seedKey })) });
  const u = await User.deleteMany({ $or: users.map((v) => ({ _id: v._id, email: v.email })) });
  log(`  removed ${p.deletedCount} vendors and ${u.deletedCount} vendor accounts`);
  return { providers: p.deletedCount, users: u.deletedCount };
}

async function main() {
  const reset = process.argv.includes("--reset");
  const remove = process.argv.includes("--remove");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to database '${mongoose.connection.name}'.`);
  if (remove) {
    await removeMoreVendors();
  } else {
    console.log(reset ? "Mode: --reset (restores ONLY these 36 vendors and their accounts)" : "Mode: add missing vendors only (existing records are left unchanged)");
    await seedMoreVendors({ reset });
    console.log(`\nEach vendor logs in with bookings@<name>.example.com, e.g. bookings@${VENDORS[0][0]}.example.com,`);
    console.log(process.env.SEED_USER_PASSWORD ? "and the password set in SEED_USER_PASSWORD." : "and the default demo password.");
  }
  await mongoose.disconnect();
}

if (require.main === module) {
  require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
  main().catch(async (error) => {
    console.error(`Seeding failed: ${error.message}`);
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}

module.exports = { VENDORS, PLACES, buildVendors, seedMoreVendors, removeMoreVendors, SEED_PREFIX };
