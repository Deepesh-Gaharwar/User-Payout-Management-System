const mongoose = require("mongoose");
const { SALE_STATUS } = require("../config/constants");

// Sale

const saleSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    brand: {
      type: String,
      required: true,
      trim: true,
    },
    earning: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: Object.values(SALE_STATUS),
      default: SALE_STATUS.PENDING,
      index: true,
    },
    advancePaid: {
      type: Number,
      default: 0,
    },
    advancePaidFlag: {
      type: Boolean,
      default: false,
    },
    advancePaidAt: {
      type: Date,
      default: null,
    },
    isReconciled: {
      type: Boolean,
      default: false,
    },
    finalAdjustment: {
      type: Number,
      default: null,
    },
    reconciledAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Sale", saleSchema);
