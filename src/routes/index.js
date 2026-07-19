const express = require("express");
const authRoutes = require("./auth.routes");
const userRoutes = require("./user.routes");
const saleRoutes = require("./sale.routes");
const payoutRoutes = require("./payout.routes");
const withdrawalRoutes = require("./withdrawal.routes");

/**
 * Root router - single responsibility: mount each feature's router under
 * its base path. Keeps index.js free of route-wiring details.
 */
const router = express.Router();

router.get("/health", (req, res) =>
  res.status(200).json({ success: true, message: "OK" }),
);

router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/sales", saleRoutes);
router.use("/payouts", payoutRoutes);
router.use("/withdrawals", withdrawalRoutes);

module.exports = router;
