require("dotenv").config();

// More demo vendors, so the vendors page has plenty to browse: 12 venues, 14 restaurants and
// 10 caterers across Dhaka, Chattogram, Sylhet, Sreemangal, Rajshahi, Khulna and Barishal.
//
//   npm run seed:vendors              add the ones that are missing (safe to run again)
//   npm run seed:vendors -- --reset   put these 36 back to how this file describes them
//   npm run seed:vendors -- --remove  delete these 36 vendors and their accounts, nothing else
//
// The names, areas and what each place is known for are of real businesses, as Bangladeshi news
// and food guides describe them. Everything else is an example: the photos, packages and prices,
// and the example.com logins. Each one is marked isSample, so the site shows it as a "Sample
// listing" that is not run by that business, and gives no phone number. Prices follow what news
// and hotel offers reported in 2025: halls about ৳70,000 to ৳4.5 lakh, wedding meals about ৳650
// to ৳4,000 a guest, party menus ৳400 to ৳2,800.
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
  Dhaka: ["Dhaka", "Dhaka", 23.8103, 90.4125],
  Gulshan: ["Gulshan", "Dhaka", 23.7925, 90.4078],
  Banani: ["Banani", "Dhaka", 23.7937, 90.4066],
  Dhanmondi: ["Dhanmondi", "Dhaka", 23.7461, 90.3742],
  Mohammadpur: ["Mohammadpur", "Dhaka", 23.765, 90.358],
  Uttara: ["Uttara", "Dhaka", 23.8733, 90.3966],
  "Mohakhali DOHS": ["Mohakhali DOHS", "Dhaka", 23.7836, 90.3936],
  Eskaton: ["Eskaton", "Dhaka", 23.7486, 90.3985],
  Baridhara: ["Baridhara", "Dhaka", 23.7997, 90.4229],
  "Baily Road": ["Baily Road", "Dhaka", 23.7414, 90.4069],
  "North Matikata": ["Matikata", "Dhaka", 23.8222, 90.3911],
  "Joar Sahara": ["Joar Sahara", "Dhaka", 23.8228, 90.4335],
  "Nazira Bazar": ["Nazira Bazar", "Dhaka", 23.7183, 90.404],
  "Thatari Bazar": ["Thatari Bazar", "Dhaka", 23.7175, 90.413],
  "Old Dhaka": ["Old Dhaka", "Dhaka", 23.716, 90.399],
  Chattogram: ["Chattogram", "Chattogram", 22.3569, 91.7832],
  "Lalkhan Bazar": ["Lalkhan Bazar", "Chattogram", 22.346, 91.82],
  "GEC Circle": ["GEC Circle", "Chattogram", 22.359, 91.822],
  Sylhet: ["Sylhet", "Sylhet", 24.8949, 91.8687],
  Zindabazar: ["Zindabazar", "Sylhet", 24.8967, 91.8714],
  Sreemangal: ["Sreemangal", "Moulvibazar", 24.3065, 91.7296],
  "Shaheb Bazar": ["Shaheb Bazar", "Rajshahi", 24.364, 88.6],
  "KDA Avenue": ["KDA Avenue", "Khulna", 22.819, 89.556],
  Chuknagar: ["Chuknagar", "Khulna", 22.885, 89.381],
  Barishal: ["Barishal", "Barishal", 22.701, 90.3535]
};

// Every vendor: [slug, name, category, place, street, description, [min, max], outside catering
// fee (null = not allowed; venues and restaurants only), photos, packages, closed shifts].
// A package is [name, "per_guest" | "flat", price, min, max, inclusions, description].
const VENDORS = [
  // ---------- venues ----------
  ["iccb", "International Convention City Bashundhara (ICCB)", "venue", "Joar Sahara", "Purbachal Express Highway", "One of the largest event spaces in Bangladesh, with several halls for big weddings, receptions and corporate events.", [300, 3000], 40000,
    ["party-hall-chandelier", "stage-golden-drapes", "lit-entry-passage", "stage-flowers-marigold", "/images/event-decoration.webp"],
    [["Wedding night with dinner", "per_guest", 1850, 500, 3000, ["Hall", "Stage decoration", "Kacchi dinner", "Borhani and firni", "Waiters"], ""],
     ["Hall only, full evening", "flat", 450000, 300, 3000, ["Hall for 6 hours", "Stage", "Lights and sound"], ""]]],
  ["raowa-convention-hall", "RAOWA Convention Hall", "venue", "Mohakhali DOHS", "", "A convention hall with several halls, often booked for weddings and receptions.", [150, 800], 20000,
    ["stage-golden-drapes", "party-hall-chandelier", "/images/venue.webp", "stage-flowers-lights"],
    [["Evening hall rent", "flat", 150000, 150, 800, ["Hall for 6 hours", "Stage and lights", "Chairs and tables"], "The hall only; bring your own caterer."],
     ["Reception with dinner", "per_guest", 1500, 300, 800, ["Hall", "Stage decoration", "Dinner", "Waiters"], ""]]],
  ["police-convention-hall", "Police Convention Hall", "venue", "Eskaton", "", "A large convention hall in central Dhaka, used for weddings and receptions.", [200, 1000], 25000,
    ["stage-flowers-marigold", "party-hall-chandelier", "lit-entry-passage"],
    [["Wedding hall", "flat", 180000, 200, 1000, ["Hall for 6 hours", "Stage", "Lights and sound"], ""],
     ["Wedding with dinner", "per_guest", 1450, 300, 1000, ["Hall", "Decoration", "Mughlai dinner", "Waiters"], ""]]],
  ["intraco-convention-hall", "Intraco Convention Hall", "venue", "Baridhara", "Intraco Centre, Progoti Sarani", "Two halls on the first and second floors of the Intraco Centre, for weddings, parties and seminars.", [100, 600], 15000,
    ["party-hall-chandelier", "/images/office-buffet.webp", "stage-flowers-lights"],
    [["Corporate day", "per_guest", 1250, 100, 400, ["Hall from 9am to 5pm", "Projector", "Lunch and two tea breaks"], ""],
     ["Evening party", "flat", 110000, 100, 600, ["Hall for 5 hours", "Stage", "Lights and sound"], ""]]],
  ["tokyo-square-convention", "Tokyo Square Convention Centre", "venue", "Mohammadpur", "", "A convention centre in Mohammadpur for weddings, Holud and family events.", [100, 600], 15000,
    ["stage-flowers-lights", "pavilion-tables", "/images/gaye-holud.webp"],
    [["Day shift", "flat", 70000, 100, 600, ["Hall from 10am to 4pm", "Chairs and tables", "Stage"], ""],
     ["Evening shift", "flat", 95000, 100, 600, ["Hall from 6pm to 11pm", "Chairs and tables", "Stage"], ""]]],
  ["spectra-convention", "Spectra Convention Centre", "venue", "Dhaka", "", "A convention centre in Dhaka with halls for weddings, receptions and corporate events.", [100, 800], 20000,
    ["stage-golden-drapes", "night-stage-lights", "/images/alpona.webp"],
    [["Engagement evening", "flat", 90000, 100, 400, ["Hall for 4 hours", "Stage", "Sound system"], ""],
     ["Wedding with dinner", "per_guest", 1400, 200, 800, ["Hall", "Stage decoration", "Dinner buffet"], ""]]],
  ["officers-club-dhaka", "Officers' Club Dhaka", "venue", "Baily Road", "", "A club on Baily Road with halls and lawns that members book for weddings and receptions.", [100, 1000], 0,
    ["lawn-dinner-night", "round-tables-lawn", "pavilion-wide", "lawn-dinner-guests"],
    [["Lawn reception", "flat", 160000, 200, 1000, ["Lawn for the evening", "Stage", "Tables and chairs", "Lights"], ""],
     ["Hall evening", "flat", 95000, 100, 500, ["Hall for 5 hours", "Stage", "Lights and sound"], ""]]],
  ["radisson-blu-chattogram", "Radisson Blu Chattogram Bay View", "venue", "Lalkhan Bazar", "", "A hotel with pillar-free ballrooms of up to 1,500 guests, for weddings and big receptions.", [100, 1500], null,
    ["party-hall-chandelier", "dining-glassware", "stage-golden-drapes", "night-stage-lights"],
    [["Ballroom wedding dinner", "per_guest", 3900, 150, 1500, ["Ballroom", "Stage decoration", "Buffet dinner", "Waiters"], ""],
     ["Reception buffet", "per_guest", 3200, 100, 1000, ["Ballroom", "Buffet dinner", "Soft drinks"], ""]], ["morning"]],
  ["gec-convention-centre", "GEC Convention Centre", "venue", "GEC Circle", "", "A convention centre at GEC Circle for weddings, mezban and receptions.", [200, 1200], 25000,
    ["stage-golden-drapes", "pavilion-tables", "lit-entry-passage", "stage-flowers-marigold"],
    [["Mezban hall", "flat", 140000, 300, 1200, ["Hall for the day", "Two serving lines", "Chairs and tables"], ""],
     ["Reception with dinner", "per_guest", 1350, 200, 1200, ["Hall", "Stage decoration", "Dinner", "Waiters"], ""]]],
  ["kushiara-convention-hall", "Kushiara International Convention Hall", "venue", "Sylhet", "", "One of Sylhet's wedding venues, for weddings, Walima and family events.", [150, 800], 15000,
    ["stage-flowers-lights", "pavilion-wide", "/images/venue.webp"],
    [["Walima hall", "flat", 80000, 150, 800, ["Hall for 6 hours", "Stage", "Chairs and tables"], ""],
     ["Wedding with dinner", "per_guest", 1250, 200, 800, ["Hall", "Decoration", "Dinner"], ""]]],
  ["grand-sultan-resort", "Grand Sultan Tea Resort & Golf", "venue", "Sreemangal", "", "A resort among the tea gardens of Sreemangal, picked for destination weddings.", [50, 500], null,
    ["lawn-dinner-night", "round-tables-lawn", "lawn-mocktail-tables", "pavilion-wide"],
    [["Garden wedding dinner", "per_guest", 4200, 50, 500, ["Lawn or hall", "Decoration", "Buffet dinner", "Waiters"], ""]]],
  ["hotel-castle-salam", "Hotel Castle Salam", "venue", "KDA Avenue", "Taltola Lane", "A hotel on KDA Avenue in Khulna, with a restaurant and rooms for receptions and corporate dinners.", [50, 400], null,
    ["dining-long-hall", "party-hall-chandelier", "dining-glassware"],
    [["Reception night", "per_guest", 1600, 80, 400, ["Hall", "Stage", "Dinner", "Waiters"], ""],
     ["Corporate dinner", "per_guest", 1400, 50, 200, ["Private room", "Set dinner", "Soft drinks"], ""]]],

  // ---------- restaurants ----------
  ["izumi", "Izumi Japanese Kitchen", "restaurant", "Gulshan", "", "An upscale Japanese restaurant in Gulshan, for small celebrations and team dinners.", [10, 60], null,
    ["dining-glassware", "noodles-dinner", "dining-wood-table", "starter-platter"],
    [["Japanese set dinner", "per_guest", 2800, 10, 60, ["Starters", "Sushi platter", "Main course", "Dessert"], ""]], ["morning"]],
  ["picasso", "Picasso Rooftop", "restaurant", "Banani", "", "A rooftop restaurant near the Gulshan–Banani junction, with lake views and big indoor seating for groups.", [20, 150], null,
    ["rooftop-garden-dining", "pizza-table", "pasta-plate", "starter-platter"],
    [["Birthday set", "per_guest", 1300, 20, 150, ["Starters", "Pizza or pasta", "Mocktail", "Dessert"], ""],
     ["Group dinner buffet", "per_guest", 1700, 40, 150, ["Buffet with 10 items", "Reserved section"], ""]], ["morning"]],
  ["cilantro", "Cilantro", "restaurant", "Dhanmondi", "Satmasjid Road", "A restaurant on Satmasjid Road serving Latin American, Mediterranean and Asian-influenced food.", [15, 80], null,
    ["dining-wood-table", "pasta-plate", "shared-feast-spread", "dining-glassware"],
    [["Group set menu", "per_guest", 1500, 15, 80, ["Starter", "Main course", "Dessert", "Drink"], ""]]],
  ["haji-biryani", "Haji Biryani", "restaurant", "Nazira Bazar", "70 Kazi Alauddin Road", "Old Dhaka's famous biryani house, best known for its mutton biryani.", [20, 100], null,
    ["kacchi-dum-pot", "kacchi-serving", "borhani-glass", "dining-red-chairs"],
    [["Biryani dawat", "per_guest", 450, 20, 100, ["Mutton biryani", "Borhani", "Salad"], ""]]],
  ["star-kabab", "Star Kabab & Restaurant", "restaurant", "Thatari Bazar", "B.C.C. Road", "An Old Dhaka favourite for biryani, mutton leg roast, kebabs and faluda.", [20, 150], null,
    ["beef-kebab", "polao-kebab", "kacchi-plate-2", "dining-red-chairs"],
    [["Kebab and biryani set", "per_guest", 650, 20, 150, ["Kacchi biryani", "Mutton leg roast", "Kebab", "Faluda"], ""]]],
  ["nanna-biryani", "Nanna Biryani", "restaurant", "Old Dhaka", "", "One of Old Dhaka's best-known biryani houses, serving hundreds of guests a day.", [20, 120], null,
    ["kacchi-plate", "kacchi-serving", "borhani-glass"],
    [["Morog polao dawat", "per_guest", 420, 20, 120, ["Morog polao", "Borhani", "Firni"], ""]]],
  ["mezzan-haile-aaiun", "Mezzan Haile Aaiun", "restaurant", "Chattogram", "", "A Chattogram restaurant that serves mezbani food every day: mezban beef, nalla and chana dal.", [20, 200], null,
    ["chatgaiya-biryani", "beef-kebab", "dining-long-hall", "shared-feast-spread"],
    [["Mezban special", "per_guest", 750, 20, 200, ["Mezban beef", "Nalla curry", "Chana dal", "Rice"], ""],
     ["Party buffet", "per_guest", 1150, 40, 200, ["Buffet with 10 items", "Reserved floor"], ""]]],
  ["bir-chattala", "Bir Chattala", "restaurant", "Chattogram", "", "Traditional Bangla food, rice, dal and curries, served in a local-culture setting.", [20, 150], null,
    ["ilish-bhaat", "fish-fry", "dining-wood-table", "shared-feast-table"],
    [["Bangla lunch", "per_guest", 650, 20, 150, ["Rice", "Fish curry", "Bhorta", "Dal", "Doi"], ""]]],
  ["panshi", "Panshi Restaurant", "restaurant", "Zindabazar", "Jallarpar Road", "A long-running Sylheti home-style eatery, known for shatkora beef, boal fish and faluda.", [20, 120], null,
    ["dining-wood-table", "polao-kebab", "ilish-curry"],
    [["Sylheti dawat", "per_guest", 650, 20, 120, ["Rice", "Shatkora beef", "Boal fish", "Dal", "Faluda"], ""]]],
  ["pach-bhai", "Pach Bhai Restaurant", "restaurant", "Zindabazar", "", "One of Sylhet's first home-style restaurants, known for beef akhni and shatkora beef.", [20, 120], null,
    ["polao-dish", "dining-red-chairs", "iftar-platter"],
    [["Akhni lunch", "per_guest", 600, 20, 120, ["Beef akhni", "Shatkora beef", "Chicken khichuri", "Salad"], ""]]],
  ["woondaal", "Woondaal King Kebab", "restaurant", "Zindabazar", "", "A Sylhet kebab house for kebabs, biryani, naan and curries.", [20, 150], null,
    ["beef-kebab", "shami-kebab", "kacchi-plate-2", "dining-long-hall"],
    [["Kebab platter dinner", "per_guest", 850, 20, 150, ["Mixed kebab", "Naan", "Biryani", "Salad", "Soft drinks"], ""]]],
  ["chapai-kalai-ruti", "Chapai Kalai Ruti", "restaurant", "Shaheb Bazar", "Saheb Bazar Road", "Rajshahi's kalai ruti with duck bhuna and begun bhorta.", [10, 60], null,
    ["puri-plate", "shami-kebab", "dining-red-chairs"],
    [["Kalai ruti feast", "per_guest", 400, 10, 60, ["Kalai ruti", "Duck bhuna", "Begun bhorta", "Chilli and onion"], ""]]],
  ["abbas-hotel", "Abbas Hotel", "restaurant", "Chuknagar", "Chuknagar, Dumuria", "The best-known name for mutton cooked with chui jhal, near Khulna.", [20, 100], null,
    ["prawn-curry", "polao-dish", "dining-wood-table"],
    [["Chui jhal mutton lunch", "per_guest", 700, 20, 100, ["Rice", "Chui jhal mutton", "Dal", "Salad"], ""]]],
  ["tawa-barishal", "Tawa Restaurant & Bakery", "restaurant", "Barishal", "C & B Road", "A restaurant and bakery in Barishal, for birthdays and family get-togethers.", [15, 80], null,
    ["rosh-bora", "pizza-table", "shared-feast-table", "payesh-bowl"],
    [["Birthday party set", "per_guest", 600, 15, 80, ["Set menu", "Cake table", "Soft drinks"], ""],
     ["Ilish lunch", "per_guest", 750, 15, 80, ["Rice", "Ilish fry", "Bhorta", "Dal"], ""]]],

  // ---------- caterers ----------
  ["iqbal-catering", "Iqbal Catering", "caterer", "Mohammadpur", "", "Wedding and event catering since 1987, known for its Shahi Mutton Kacchi set menu.", [50, 3000], null,
    ["kacchi-plate", "kacchi-dum-pot", "kacchi-plate-2", "borhani-glass", "payesh-bowl"],
    [["Shahi mutton kacchi", "per_guest", 750, 50, 3000, ["Mutton kacchi", "Borhani", "Salad", "Firni"], ""],
     ["Kacchi, roast and kebab", "per_guest", 950, 100, 3000, ["Mutton kacchi", "Chicken roast", "Jali kebab", "Firni", "Borhani", "Waiters"], ""]]],
  ["paragon-catering", "Paragon Catering", "caterer", "Gulshan", "", "A Gulshan caterer with a wide menu, from Chinese and Thai to Indian, and mutton kacchi as its best-seller.", [50, 10000], null,
    ["kacchi-serving", "buffet-tray", "japchae-plate", "starter-platter"],
    [["Mutton kacchi", "per_guest", 780, 50, 10000, ["Mutton kacchi", "Borhani", "Salad"], ""],
     ["International buffet", "per_guest", 1350, 100, 5000, ["Buffet with 12 items", "Live station", "Dessert", "Waiters"], ""]]],
  ["masterchef-subrat-ali", "Masterchef Subrat Ali Catering", "caterer", "Dhaka", "", "Deshi and sub-continental food: kacchi and pakki biryani, pulaos and kebabs, with home delivery.", [20, 2000], null,
    ["kacchi-plate-2", "polao-kebab", "shami-kebab", "borhani-glass"],
    [["Kacchi package", "per_guest", 650, 20, 2000, ["Kacchi biryani", "Borhani", "Salad"], ""],
     ["Pakki and kebab", "per_guest", 800, 20, 2000, ["Pakki biryani", "Shami kebab", "Firni"], ""]]],
  ["alpha-catering", "Alpha Catering Service", "caterer", "Dhaka", "", "Weddings, corporate events and office lunches, with live food stations and catering plus decor.", [10, 2000], null,
    ["buffet-tray", "/images/office-buffet.webp", "starter-platter", "polao-dish"],
    [["Office lunch box", "per_guest", 320, 10, 2000, ["Polao", "Chicken roast", "Vegetable", "Water"], ""],
     ["Wedding buffet with live stations", "per_guest", 1250, 100, 2000, ["Buffet", "Fuchka station", "Kebab station", "Dessert", "Waiters"], ""]]],
  ["desh-catering", "Desh Catering Service", "caterer", "North Matikata", "", "Private and corporate catering, from birthdays and Gaye Holud to weddings.", [30, 1000], null,
    ["holud-sweets-spread", "holud-food-items", "holud-table", "pakon-pitha", "/images/gaye-holud.webp"],
    [["Holud snacks and sweets", "per_guest", 380, 30, 1000, ["Pitha", "Fuchka counter", "Jilapi", "Fruit", "Tea"], ""],
     ["Wedding classic", "per_guest", 780, 100, 1000, ["Polao", "Chicken roast", "Beef rezala", "Firni", "Borhani"], ""]]],
  ["salsa-catering", "Salsa Catering Service", "caterer", "Uttara", "", "Modern and international menus made to order, serving all of Dhaka.", [20, 800], null,
    ["starter-platter", "pasta-plate", "rice-cutlets", "buffet-tray"],
    [["Modern buffet", "per_guest", 1100, 20, 800, ["Buffet with 10 items", "Salad bar", "Dessert"], ""]]],
  ["monsoon-catering", "Monsoon Catering", "caterer", "Eskaton", "", "Corporate and home catering and weddings, working with Dhaka's convention centres.", [30, 1500], null,
    ["polao-dish", "polao-kebab", "shami-kebab", "buffet-tray"],
    [["Corporate lunch", "per_guest", 450, 30, 1500, ["Polao", "Chicken", "Vegetable", "Dessert"], ""],
     ["Wedding Mughlai", "per_guest", 1050, 150, 1500, ["Kacchi", "Roast", "Rezala", "Kebab", "Dessert", "Waiters"], ""]]],
  ["fakhruddin-biryani", "Fakhruddin's Biryani", "caterer", "Dhaka", "", "The family name behind Dhaka's wedding food, with outlets across the city and set wedding packages.", [50, 5000], null,
    ["kacchi-serving", "kacchi-dum-pot", "polao-kebab", "payesh-bowl"],
    [["Standard wedding package", "per_guest", 700, 50, 5000, ["Kacchi biryani", "Chicken roast", "Jali kebab", "Firni or zarda"], ""],
     ["Grand package", "per_guest", 1400, 100, 5000, ["Kacchi biryani", "Mutton roast", "Whole ilish", "Nargis kebab", "Dessert"], ""]]],
  ["ibrahim-catering", "Ibrahim Catering", "caterer", "Dhaka", "", "Traditional Dhakaiya (Old Dhaka) food for dawats and weddings, with home delivery.", [30, 1500], null,
    ["kacchi-plate", "bakorkhani", "reshmi-jilapi", "borhani-glass"],
    [["Dhakaiya dawat", "per_guest", 680, 30, 1500, ["Kacchi biryani", "Borhani", "Jali kebab", "Firni"], ""]]],
  ["premier-catering", "Premier Catering", "caterer", "Dhaka", "", "Multi-cuisine menus, Mughal, Chinese and Indian, with hilsa, pomfret and prawn on request.", [50, 3000], null,
    ["ilish-curry", "prawn-curry", "fish-fry", "ilish-rice-plate"],
    [["Bengali fish menu", "per_guest", 1100, 50, 3000, ["Rice", "Shorshe ilish", "Prawn malaikari", "Bhorta", "Doi"], ""],
     ["Mughal and Chinese buffet", "per_guest", 1300, 100, 3000, ["Buffet with 12 items", "Dessert", "Waiters"], ""]]]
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
      // No phone: a made-up number would send calls meant for a real business somewhere else.
      phone: "",
      isSample: true,
      description,
      // A city-wide business (no area in the sources) has its city only, not "Dhaka, Dhaka".
      location: { address: [street, area === city ? null : area, city].filter(Boolean).join(", "), area: area === city ? "" : area, city, lat, lon },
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
  // The writes above go around save(), so the profile addresses (/vendors/<slug>) are set here.
  log(`  profile addresses: ${await Provider.assignMissingSlugs()} set`);
  return summary;
}

// Deletes the vendors and accounts this file made, including ones an earlier version of the list
// made under other names: an id from this file's range AND its seedKey prefix (vendors) or a
// bookings@….example.com email (accounts). Nothing else matches both.
const ownIds = (from, to) => ({ $gte: oid(from), $lte: oid(to) });
async function removeMoreVendors({ log = console.log } = {}) {
  const p = await Provider.deleteMany({ _id: ownIds(1, 99), seedKey: { $regex: `^${SEED_PREFIX}` } });
  const u = await User.deleteMany({ _id: ownIds(101, 199), email: { $regex: "^bookings@[a-z0-9-]+\\.example\\.com$" } });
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
