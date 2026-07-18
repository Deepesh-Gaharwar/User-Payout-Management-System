const ApiError = require("../utils/ApiError");

const errorHandler = (err, req, res, next) => {
  let error = err;

  // Mongoose validation errors -> 400
  if (err.name === "ValidationError") {
    error = ApiError.badRequest(err.message);
  }

  // Mongoose duplicate key error -> 409
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {}).join(", ");
    error = ApiError.conflict(`Duplicate value for field(s): ${field}`);
  }

  // Malformed ObjectId in a route param -> 400 instead of 500
  if (err.name === "CastError") {
    error = ApiError.badRequest(`Invalid identifier: ${err.value}`);
  }

  const statusCode = error instanceof ApiError ? error.statusCode : 500;
  const message =
    error instanceof ApiError ? error.message : "Internal server error";

  if (!(error instanceof ApiError)) {
    // Only log the stack trace for truly unexpected errors.
    console.error(err);
  }

  return res.status(statusCode).json({
    success: false,
    message,
    ...(error.details ? { details: error.details } : {}),
  });
};

module.exports = errorHandler;
