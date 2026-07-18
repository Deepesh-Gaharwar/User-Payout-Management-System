const express = require("express");
const authController = require("../controllers/auth.controller");
const validateRequest = require("../middlewares/validateRequest");
const schemas = require("../utils/schemas");
const authenticate = require("../middlewares/authenticate");
const { authLimiter } = require("../middlewares/rateLimiter");

const router = express.Router();

// POST /api/auth/register
router.post(
  "/register",
  authLimiter,
  validateRequest(schemas.register),
  authController.register,
);

// POST /api/auth/login
router.post(
  "/login",
  authLimiter,
  validateRequest(schemas.login),
  authController.login,
);

// POST /api/auth/refresh
router.post(
  "/refresh",
  authLimiter,
  validateRequest(schemas.refreshToken),
  authController.refresh,
);

// POST /api/auth/logout
router.post(
  "/logout",
  authLimiter,
  validateRequest(schemas.refreshToken),
  authController.logout,
);

// POST /api/auth/logout-all
router.post("/logout-all", authenticate, authController.logoutAll);

module.exports = router;
