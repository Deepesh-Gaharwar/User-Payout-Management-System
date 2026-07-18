const { verifyAccessToken } = require("../utils/jwt");
const ApiError = require("../utils/ApiError");

// authenticate
const authenticate = (req, res, next) => {
  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");

  if (scheme !== "Bearer" || !token) {
    return next(
      ApiError.unauthorized(
        "Missing or malformed Authorization header. Expected: Bearer <accessToken>",
      ),
    );
  }

  try {
    const decoded = verifyAccessToken(token);
    req.user = { userId: decoded.sub, role: decoded.role };
    return next();
  } catch (err) {
    return next(ApiError.unauthorized("Invalid or expired access token"));
  }
};

module.exports = authenticate;
