require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const connectDB = require('../config/db');
const User = require('../models/User');
const Sale = require('../models/Sale');
const { ROLES } = require('../config/constants');

const SALT_ROUNDS = 10;


const seed = async () => {
  await connectDB();

  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'Admin@123';
  const userPassword = process.env.SEED_USER_PASSWORD || 'Password@123';

  // --- Bootstrap the first admin ---
  await User.deleteMany({ userId: 'admin' });
  const adminPasswordHash = await bcrypt.hash(adminPassword, SALT_ROUNDS);
  const admin = await User.create({
    userId: 'admin',
    name: 'System Admin',
    passwordHash: adminPasswordHash,
    role: ROLES.ADMIN,
  });

  //Seed the assignment's example user + sales
  await User.deleteMany({ userId: 'john_doe' });
  await Sale.deleteMany({ userId: 'john_doe' });

  const userPasswordHash = await bcrypt.hash(userPassword, SALT_ROUNDS);
  const user = await User.create({
    userId: 'john_doe',
    name: 'John Doe',
    passwordHash: userPasswordHash,
    role: ROLES.USER,
  });

  const sales = await Sale.insertMany([
    { userId: 'john_doe', brand: 'brand_1', earning: 40 },
    { userId: 'john_doe', brand: 'brand_1', earning: 40 },
    { userId: 'john_doe', brand: 'brand_1', earning: 40 },
  ]);

  console.log('[Seed] Bootstrapped admin account:');
  console.log(`         userId: ${admin.userId}  password: ${adminPassword}  (CHANGE THIS)`);
  console.log('[Seed] Created example user:');
  console.log(`         userId: ${user.userId}  password: ${userPassword}  (CHANGE THIS)`);
  console.log(`[Seed] Created ${sales.length} pending sales of ₹40 each for john_doe`);
  console.log('[Seed] Next steps to reproduce the assignment example:');
  console.log('  1. POST /api/auth/login as "admin"    -> get an admin accessToken');
  console.log('  2. POST /api/payouts/advance/run       -> advances ₹4 per sale (₹12 total)');
  console.log('  3. PATCH /api/sales/:id/reconcile { status: "rejected" }  -> for 1 sale');
  console.log('  4. PATCH /api/sales/:id/reconcile { status: "approved" } -> for the other 2 sales');
  console.log('  5. POST /api/auth/login as "john_doe"  -> get a user accessToken');
  console.log('  6. GET /api/users/john_doe (as john_doe or admin) -> final withdrawableBalance should be ₹68');

  await mongoose.connection.close();
  process.exit(0);
};

seed().catch((err) => {
  console.error('[Seed] Failed:', err);
  process.exit(1);
});
