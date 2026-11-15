const mongoose = require("mongoose");

const EXPENSE_CATEGORIES = ["food", "venue", "decoration", "transport", "entertainment", "other"];
const SPLIT_TYPES = ["equal", "custom", "percentage"];

// Each share is the exact amount (in BDT) one organizer owes for this expense.
// For percentage splits the requested percent is kept next to the worked-out amount.
const shareSchema = new mongoose.Schema(
  {
    member: { type: String, required: true, trim: true },
    amount: { type: Number, required: true, min: 0 },
    percent: { type: Number, min: 0, max: 100 }
  },
  { _id: false }
);

const expenseSchema = new mongoose.Schema(
  {
    event: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
    title: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    category: { type: String, enum: EXPENSE_CATEGORIES, required: true },
    amount: {
      type: Number,
      required: true,
      validate: { validator: (v) => v > 0, message: "amount must be greater than 0." }
    },
    paidBy: { type: String, required: true, trim: true },
    splitType: { type: String, enum: SPLIT_TYPES, required: true },
    shares: { type: [shareSchema], required: true },
    incurredOn: { type: Date, required: true },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true, collection: "eventexpenses" }
);

expenseSchema.index({ event: 1, category: 1 });

module.exports = mongoose.model("Expense", expenseSchema);
Object.assign(module.exports, { EXPENSE_CATEGORIES, SPLIT_TYPES });
