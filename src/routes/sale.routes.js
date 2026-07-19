const express = require("express");
const saleController = require("../controllers/sale.controller");
const validateRequest = require("../middlewares/validateRequest");
const schemas = require("../utils/schemas");
const authenticate = require("../middlewares/authenticate");
const authorize = require("../middlewares/authorize");
const { adminActionLimiter } = require("../middlewares/rateLimiter");
const { ROLES } = require("../config/constants");

const router = express.Router();


router.use(authenticate);

// POST /api/sales
router.post(
  "/",
  validateRequest(schemas.createSale),
  saleController.createSale,
);

// GET /api/sales?status=
router.get("/", saleController.listSales);

// GET /api/sales/:id
router.get("/:id", saleController.getSale);

// PATCH /api/sales/:id/reconcile
router.patch(
  "/:id/reconcile",
  adminActionLimiter,
  authorize(ROLES.ADMIN),
  validateRequest(schemas.reconcileSale),
  saleController.reconcileSale,
);

module.exports = router;
