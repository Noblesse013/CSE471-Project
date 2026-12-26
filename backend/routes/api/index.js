const express = require("express");
const pickupCoordinationRoutes = require("./pickupCoordinationRoutes");
const foodOutcomeRoutes = require("./foodOutcomeRoutes");
const foodHistoryRoutes = require("./foodHistoryRoutes");
const donorImpactRoutes = require("./donorImpactRoutes");
const outcomeRequestRoutes = require("./outcomeRequestRoutes");
const collectorRoutes = require("./collectorRoutes");
const deliveryRoutes = require("./deliveryRoutes");
const providerRoutes = require("./providerRoutes");
const eventRoutes = require("./eventRoutes");
const authRoutes = require("./authRoutes");
const accountRoutes = require("./accountRoutes");
const foodListingRoutes = require("./foodListingRoutes");
const verificationRoutes = require("./verificationRoutes");
const foodRequestRoutes = require("./foodRequestRoutes");
const reservationRoutes = require("./reservationRoutes");
const adminRoutes = require("./adminRoutes");
const aiRoutes = require("./aiRoutes");
const telegramRoutes = require("./telegramRoutes");
const cronRoutes = require("./cronRoutes");
const planExpiryRoutes = require("./planExpiryRoutes");
const paymentRoutes = require("./paymentRoutes");
const exchangeRateRoutes = require("./exchangeRateRoutes");
const planRoutes = require("./planRoutes");
const quotationRoutes = require("./quotationRoutes");
const bookingRoutes = require("./bookingRoutes");
const subscriptionRoutes = require("./subscriptionRoutes");
// Every feature that takes money registers its payment purpose here, before any gateway callback.
require("../../utils/paymentPurposes");
const { listDietaryTags } = require("../../controllers/dietaryTagController");
const { listFoodUnits } = require("../../controllers/foodUnitController");
const events = require("../../controllers/eventController");
const { asyncHandler } = require("../../utils/apiResponse");

const router = express.Router();

router.use("/auth", authRoutes);
router.use("/account", accountRoutes); // the logged-in person's own profile
router.use(pickupCoordinationRoutes);
router.use(foodOutcomeRoutes); // /pickups/:id/outcome: what happened to delivered food (#99)
router.use(foodHistoryRoutes); // /food-history: scoped donation and waste history (#99)
router.use(donorImpactRoutes); // /impact/mine: what a donor's shared food has done
router.use(outcomeRequestRoutes); // /outcome-requests: corrections and destination changes (#99)
router.use("/collectors", collectorRoutes);
router.use("/deliveries", deliveryRoutes);
router.use(providerRoutes); // /providers, /admin/credentials, /locations, /search
router.use("/events", eventRoutes);
router.use("/food-listings", foodListingRoutes);
router.use(verificationRoutes); // /coordinator/credential, /notifications (#20)
router.use("/food-requests", foodRequestRoutes);
router.use("/reservations", reservationRoutes);
router.use("/admin", adminRoutes); // /admin/overview
router.use("/ai", aiRoutes); // AI help for hosts (#88)
router.use("/telegram", telegramRoutes); // Telegram linking and webhook (#86)
router.use("/cron", cronRoutes); // scheduled pickup reminders (#87)
router.use("/cron", planExpiryRoutes); // daily plan expiry and end reminders (#81)
router.use("/payments", paymentRoutes); // the shared SSLCOMMERZ sandbox checkout (#78)
router.use(exchangeRateRoutes); // /exchange-rate, /admin/exchange-rate: USD -> BDT rate (#77)
router.use(planRoutes); // /plans and /subscriptions/me (#75)
router.use("/quotations", quotationRoutes); // provider quotations and revisions (#101)
router.use("/bookings", bookingRoutes); // bookings with overlap prevention and history (#101)
router.use(subscriptionRoutes); // /subscriptions/checkout: buy a plan (#80)
router.get("/dietary-tags", listDietaryTags); // the shared diet list, no login needed (#11)
router.get("/food-units", listFoodUnits); // the shared unit list, no login needed (#24)
router.get("/invitations/:token", asyncHandler(events.getPublicInvitation));
router.post("/invitations/:token/rsvp", asyncHandler(events.submitInvitationRsvp));

module.exports = router;
