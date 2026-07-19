const saleService = require("../services/sale.service");
const payoutService = require("../services/payout.service");
const asyncHandler = require("../utils/asyncHandler");
const ApiResponse = require("../utils/ApiResponse");
const ApiError = require("../utils/ApiError");
const { ROLES } = require("../config/constants");

// SaleController
 
// Create a new sale (defaults to status: pending)
const createSale = asyncHandler(async (req, res) => {
  const userId =
    req.user.role === ROLES.ADMIN && req.body.userId
      ? req.body.userId
      : req.user.userId;

  const sale = await saleService.createSale({ ...req.body, userId });
  return new ApiResponse(201, "Sale created successfully", sale).send(res);
});

// List sales, optionally filtered by ?status=. A regular user always
// sees only their own sales, regardless of any ?userId= query param they
// might pass - an admin may filter by any userId (or omit it to see all).
const listSales = asyncHandler(async (req, res) => {
  const { userId, status } = req.query;
  const effectiveUserId =
    req.user.role === ROLES.ADMIN ? userId : req.user.userId;

  const sales = await saleService.listSales({
    userId: effectiveUserId,
    status,
  });
  return new ApiResponse(200, "Sales fetched successfully", sales).send(res);
});

// Get a single sale by id. A regular user may only fetch their own sale.
const getSale = asyncHandler(async (req, res) => {
  const sale = await saleService.getSale(req.params.id);

  if (req.user.role !== ROLES.ADMIN && sale.userId !== req.user.userId) {
    throw ApiError.forbidden("You can only access your own sales");
  }

  return new ApiResponse(200, "Sale fetched successfully", sale).send(res);
});

// Admin reconciles a sale to 'approved' or 'rejected', triggering the
// final payout adjustment against the user's balance. 
const reconcileSale = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const result = await payoutService.reconcileSale(req.params.id, status);
  return new ApiResponse(200, "Sale reconciled successfully", result).send(res);
});

module.exports = { createSale, listSales, getSale, reconcileSale };
