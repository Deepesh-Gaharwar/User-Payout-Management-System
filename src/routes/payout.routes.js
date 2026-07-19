const express = require("express");
const payoutController = require("../controllers/payout.controller");
const authenticate = require("../middlewares/authenticate");
const authorize = require("../middlewares/authorize");
const { advancePayoutJobLimiter } = require("../middlewares/rateLimiter");
const { ROLES } = require("../config/constants");

const router = express.Router();

// POST /api/payouts/advance/run
router.post(
  "/advance/run",
  advancePayoutJobLimiter,
  authenticate,
  authorize(ROLES.ADMIN),
  payoutController.runAdvancePayout,
);

module.exports = router;
