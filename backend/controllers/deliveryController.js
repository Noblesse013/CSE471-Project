const Delivery = require("../models/Delivery");
const { ApiError } = require("../utils/apiResponse");

const { DELIVERY_STATUS_BY_PICKUP_STATUS, DELIVERY_STATUSES, DISPUTE_REASONS } = Delivery;

// Adds deliveryStatus, worked out from the pickup's status.
function withStatus(delivery) {
  const data = delivery.toObject();
  data.deliveryStatus = DELIVERY_STATUS_BY_PICKUP_STATUS[delivery.pickup.status];
  return data;
}

async function findDelivery(id) {
  const delivery = await Delivery.findById(id).populate("pickup");
  if (!delivery) throw new ApiError(404, "DELIVERY_NOT_FOUND", "Delivery not found.");
  return delivery;
}

// API 8 - GET /api/deliveries?deliveryStatus=delivered
async function listDeliveries(req, res) {
  const { deliveryStatus, acceptanceStatus } = req.query;
  if (deliveryStatus && !DELIVERY_STATUSES.includes(deliveryStatus)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid deliveryStatus.");
  }

  const filter = acceptanceStatus ? { acceptanceStatus } : {};
  const deliveries = await Delivery.find(filter).populate("pickup");
  let data = deliveries.map(withStatus);
  if (deliveryStatus) data = data.filter((d) => d.deliveryStatus === deliveryStatus);

  res.json({ success: true, count: data.length, data });
}

// API 9 - GET /api/deliveries/:id
async function getDelivery(req, res) {
  const delivery = await findDelivery(req.params.id);
  res.json({ success: true, data: withStatus(delivery) });
}

// API 10 - POST /api/deliveries/:id/receipt   body: { receivedQuantity, receiverName, notes }
async function confirmReceipt(req, res) {
  const { receivedQuantity, receiverName, notes } = req.body;
  if (!(receivedQuantity > 0)) throw new ApiError(400, "VALIDATION_ERROR", "receivedQuantity must be more than 0.");
  if (!receiverName) throw new ApiError(400, "VALIDATION_ERROR", "receiverName is required.");

  const delivery = await findDelivery(req.params.id);
  if (delivery.pickup.status !== "delivered") {
    throw new ApiError(409, "NOT_DELIVERED_YET", "Food has not been delivered yet.");
  }
  if (delivery.receipt) throw new ApiError(409, "RECEIPT_ALREADY_CONFIRMED", "Receipt was already confirmed.");

  const now = new Date();
  delivery.receipt = { receivedQuantity, receiverName, notes, unit: delivery.pickup.unit, receivedAt: now, recordedAt: now };
  if (delivery.acceptanceStatus !== "disputed") delivery.acceptanceStatus = "accepted";
  await delivery.save();

  res.status(201).json({
    success: true,
    message: "Receipt confirmed.",
    quantityCheck: { expected: delivery.pickup.quantity, received: receivedQuantity, matches: delivery.pickup.quantity === receivedQuantity },
    data: withStatus(delivery)
  });
}

// API 11 - POST /api/deliveries/:id/disputes   body: { reason, description }
async function raiseDispute(req, res) {
  const { reason, description } = req.body;
  if (!DISPUTE_REASONS.includes(reason)) throw new ApiError(400, "VALIDATION_ERROR", "Invalid reason.");
  if (!description || description.length < 10) {
    throw new ApiError(400, "VALIDATION_ERROR", "description must be at least 10 characters.");
  }

  const delivery = await findDelivery(req.params.id);
  if (delivery.pickup.status !== "delivered") {
    throw new ApiError(409, "NOT_DELIVERED_YET", "Food has not been delivered yet.");
  }
  if (delivery.disputes.some((d) => d.status === "open")) {
    throw new ApiError(409, "DISPUTE_ALREADY_OPEN", "This delivery already has an open dispute.");
  }

  delivery.disputes.push({ reason, description });
  delivery.acceptanceStatus = "disputed";
  await delivery.save();

  res.status(201).json({ success: true, message: "Dispute recorded.", data: withStatus(delivery) });
}

module.exports = { listDeliveries, getDelivery, confirmReceipt, raiseDispute };
