const rateLimit = require("express-rate-limit");
const ApiError = require("../utils/ApiError");

// Rate limiting
 
const buildLimiter = (windowMs, max, message) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true, // return rate limit info in RateLimit-* headers
    legacyHeaders: false,
    message,
    handler: (req, res, next, options) => {
      next(new ApiError(429, options.message));
    },
  });

// Baseline protection applied to every /api/* route.
const generalLimiter = buildLimiter(
  15 * 60 * 1000,
  100,
  "Too many requests from this IP, please try again after some time.",
);


const withdrawalInitiateLimiter = buildLimiter(
  15 * 60 * 1000,
  10,
  "Too many withdrawal attempts from this IP. Please wait before trying again.",
);


const adminActionLimiter = buildLimiter(
  15 * 60 * 1000,
  20,
  "Too many admin actions from this IP. Please slow down and try again shortly.",
);


const advancePayoutJobLimiter = buildLimiter(
  60 * 60 * 1000,
  10,
  "The advance payout job can only be triggered a limited number of times per hour.",
);


const authLimiter = buildLimiter(
  15 * 60 * 1000,
  20,
  "Too many auth attempts from this IP. Please wait before trying again.",
);

module.exports = {
  generalLimiter,
  authLimiter,
  withdrawalInitiateLimiter,
  adminActionLimiter,
  advancePayoutJobLimiter,
};
