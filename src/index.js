require("dotenv").config();
const express = require("express");
const connectDB = require("./config/db");
const routes = require("./routes");
const notFound = require("./middlewares/notFound");
const errorHandler = require("./middlewares/errorHandler");
const { generalLimiter } = require("./middlewares/rateLimiter");

const app = express();

app.use(express.json());

// Baseline rate limiting for every route under /api 
app.use('/api', generalLimiter);

// All feature routes are mounted under /api
app.use('/api', routes);

// 404 handler for unmatched routes - must come after all routes
app.use(notFound);

// Centralised error handler - must be registered last
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

const start = async () => {
  try {
    await connectDB();
    app.listen(PORT, () => {
      console.log(
        `[Server] Payout Management System listening on port ${PORT}`,
      );
    });
  } catch (err) {
    console.error("[Server] Failed to start:", err.message);
    process.exit(1);
  }
};

start();

module.exports = app;