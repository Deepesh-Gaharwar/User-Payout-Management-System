const express = require("express");
const userController = require("../controllers/user.controller");
const validateRequest = require("../middlewares/validateRequest");
const schemas = require("../utils/schemas");
const authenticate = require("../middlewares/authenticate");
const authorize = require("../middlewares/authorize");
const requireSelfOrAdmin = require("../middlewares/requireSelfOrAdmin");
const { adminActionLimiter } = require("../middlewares/rateLimiter");
const { ROLES } = require("../config/constants");

const router = express.Router();

// Account creation now lives at POST /api/auth/ 
router.get(
  "/:userId",
  authenticate,
  requireSelfOrAdmin("userId"),
  userController.getUser,
);

// GET /api/users/:userId/ledger
router.get(
  "/:userId/ledger",
  authenticate,
  requireSelfOrAdmin("userId"),
  userController.getLedger,
);

// PATCH /api/users/:userId/role
router.patch(
  "/:userId/role",
  adminActionLimiter,
  authenticate,
  authorize(ROLES.ADMIN),
  validateRequest(schemas.updateUserRole),
  userController.updateRole,
);

module.exports = router;
