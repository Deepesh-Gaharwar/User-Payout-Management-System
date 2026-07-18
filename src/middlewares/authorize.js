const ApiError = require("../utils/ApiError");

// authorize(...allowedRoles)

const authorize =
  (...allowedRoles) =>
  (req, res, next) => {
    if (!req.user) {
      // Defensive check - indicates authorize() was wired without authenticate()
      return next(ApiError.unauthorized("Authentication required"));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        ApiError.forbidden(
          `This action requires one of the following roles: ${allowedRoles.join(", ")}`,
        ),
      );
    }

    return next();
  };

module.exports = authorize;
