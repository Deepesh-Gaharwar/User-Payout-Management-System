const express = require("express");
const withdrawalController = require("../controllers/withdrawal.controller");
const validateRequest = require("../middlewares/validateRequest");
const schemas = require("../utils/schemas");
const authenticate = require("../middlewares/authenticate");
const authorize = require("../middlewares/authorize");
const requireSelfOrAdmin = require("../middlewares/requireSelfOrAdmin");
const {
  withdrawalInitiateLimiter,
  adminActionLimiter,
} = require("../middlewares/rateLimiter");
const { ROLES } = require("../config/constants");

const router = express.Router();

// All withdrawal routes require a logged-in caller.
router.use(authenticate);

// POST /api/withdrawals
router.post(
  "/",
  withdrawalInitiateLimiter,
  validateRequest(schemas.initiateWithdrawal),
  withdrawalController.initiateWithdrawal,
);

// GET /api/withdrawals/:userId
router.get(
  "/:userId",
  requireSelfOrAdmin("userId"),
  withdrawalController.listWithdrawals,
);

// PATCH /api/withdrawals/:id/status
router.patch(
  "/:id/status",
  adminActionLimiter,
  authorize(ROLES.ADMIN),
  validateRequest(schemas.updateWithdrawalStatus),
  withdrawalController.updateWithdrawalStatus,
);

module.exports = router;
