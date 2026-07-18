const mongoose = require("mongoose");

const connectDB = async () => {
  const mongoUri = process.env.MONGO_URI;

  if (!mongoUri) {
    throw new Error("MONGO_URI is not defined in environment variables");
  }

  await mongoose.connect(mongoUri);
  console.log(
    `[MongoDB] Connected: ${mongoose.connection.host}/${mongoose.connection.name}`,
  );
};

module.exports = connectDB;