# User Payout Management System

A backend service (Low-Level Design implementation) that manages affiliate **sales**, **advance payouts**, **reconciliation-based final payouts**, **withdrawals**, and **failed-payout recovery.**

> **Looking for the full LLD, database schema, class design, API reference, edge cases, and design trade-offs write-up?** See [DOCUMENTATION.md](./DOCUMENTATION.md), this README covers setup/run/quick reference; that file is the detailed technical documentation mapped directly to the assignment's deliverables list.

---

## Table of Contents
1. [Features](#features)
2. [Tech Stack](#tech-stack)
3. [Folder Structure](#folder-structure)
4. [Low-Level Design](#low-level-design)
5. [Database Schema](#database-schema)
6. [Getting Started (Clone & Run)](#getting-started-clone--run)
7. [Authentication & Roles](#authentication--roles)
8. [API Endpoints](#api-endpoints)
9. [Business Rules Implemented](#business-rules-implemented)
10. [Rate Limiting](#rate-limiting)
11. [Edge Cases & Failure Handling](#edge-cases--failure-handling)
12. [Key Design Decisions & Trade-offs](#key-design-decisions--trade-offs)
13. [Assignment Walkthrough Example](#assignment-walkthrough-example)

---

## Features

- **Sale management:** create/list/fetch affiliate sales (`pending → approved / rejected`).
- **Advance payout job:** pays 10% of earnings on every pending sale, exactly once per sale, safe to re-run any number of times.
- **Reconciliation & final payout:** admin marks a sale `approved`/`rejected`; the user's balance is adjusted for the remainder (approved) or clawed back (rejected), accounting for any advance already paid.
- **Withdrawals:** users withdraw from their balance, restricted to **one withdrawal every 24 hours**.
- **Failed payout recovery:** if a withdrawal is later `cancelled` / `rejected` / `failed`, the amount is credited back and the 24-hour cooldown is lifted immediately.
- **Immutable ledger:** every balance-changing event writes an audit-trail `Transaction` row, retrievable per user.
- **Idempotency & concurrency safety:** atomic, filter-guarded MongoDB updates prevent double advance-payouts, double reconciliation, and double recovery credits, even under concurrent/duplicate requests.
- **Consistent API contract:** every response follows `{ success, message, data }`; every error follows `{ success, message, details? }`.
- **Centralised validation & error handling:** Joi schemas + a single error-handling middleware.
- **JWT-based authentication & role-based access control:** register/login, signed tokens, admin-only endpoints, "own data only" ownership checks (see [Authentication & Roles](#authentication--roles)).
- **Rate limiting:** IP-based limits on every route, with stricter caps on money-moving and admin endpoints (see [Rate Limiting](#rate-limiting) below).

---

## Tech Stack

| Layer            | Choice                                   |
|------------------|-------------------------------------------|
| Runtime          | Node.js                                   |
| Web framework    | Express.js                                |
| Database         | MongoDB                                   |
| ODM              | Mongoose (with session-based transactions)|
| Validation       | Joi                                       |
| Authentication   | JSON Web Tokens (`jsonwebtoken`) + `bcryptjs` for password hashing |
| Rate limiting    | express-rate-limit                        |
| Config           | dotenv                                    |
| Dev tooling      | nodemon                                   |

---

## Folder Structure

```
payout-management-system/
├── src/
│   ├── config/
│   │   ├── db.js               # MongoDB connection
│   │   └── constants.js        # enums (statuses, transaction types), config values
│   ├── models/                 # Mongoose schemas
│   │   ├── User.js
│   │   ├── Sale.js
│   │   ├── Withdrawal.js
│   │   ├── RefreshToken.js      # server-side record of issued refresh tokens (revocation)
│   │   └── Transaction.js       # immutable ledger
│   ├── repositories/            # ONLY layer that talks to Mongoose/MongoDB
│   │   ├── user.repository.js
│   │   ├── sale.repository.js
│   │   ├── withdrawal.repository.js
│   │   ├── refreshToken.repository.js
│   │   └── transaction.repository.js
│   ├── services/                 # ALL business logic / rules live here
│   │   ├── auth.service.js        # registration, login, password hashing, JWT signing
│   │   ├── user.service.js         # read-only profile/ledger + admin role promotion
│   │   ├── sale.service.js
│   │   ├── payout.service.js      # advance payout job + reconciliation
│   │   └── withdrawal.service.js  # withdrawals + failed-payout recovery
│   ├── controllers/                # translate HTTP req/res <-> services
│   │   ├── auth.controller.js
│   │   ├── user.controller.js
│   │   ├── sale.controller.js
│   │   ├── payout.controller.js
│   │   └── withdrawal.controller.js
│   ├── routes/                    # Express routers, one file per resource
│   │   ├── auth.routes.js
│   │   ├── user.routes.js
│   │   ├── sale.routes.js
│   │   ├── payout.routes.js
│   │   ├── withdrawal.routes.js
│   │   └── index.js               # mounts all routers under /api
│   ├── middlewares/
│   │   ├── authenticate.js         # verifies JWT, attaches req.user = { userId, role }
│   │   ├── authorize.js            # role-based access control (e.g. authorize('admin'))
│   │   ├── requireSelfOrAdmin.js   # restricts a :userId param to its owner or an admin
│   │   ├── validateRequest.js     # generic Joi-based body validator
│   │   ├── rateLimiter.js          # IP-based rate limiters (see Rate Limiting section)
│   │   ├── errorHandler.js         # centralised error -> HTTP response
│   │   └── notFound.js             # 404 handler for unmatched routes
│   ├── utils/
│   │   ├── ApiError.js             # typed operational errors
│   │   ├── ApiResponse.js          # consistent success response shape
│   │   ├── asyncHandler.js         # removes repetitive try/catch
│   │   ├── jwt.js                  # sign/verify ACCESS tokens only ({ sub: userId, role })
│   │   ├── tokens.js               # generate/hash opaque REFRESH tokens
│   │   ├── withTransaction.js      # Mongo session helper (+ standalone fallback)
│   │   ├── money.js                # currency rounding helper
│   │   ├── schemas.js              # all Joi validation schemas
│   │   └── seed.js                 # bootstraps the first admin + seeds example data
│   └── index.js                    # app entry point
├── .env
├── DOCUMENTATION.md
├── .gitignore
├── package-lock.json
├── package.json
└── README.md
```

---

## Low-Level Design

### Entities
- **User:** an affiliate. Owns a `withdrawableBalance` and `lastWithdrawalAt`.
- **Sale:** a single affiliate sale, tied to a user and a brand. Carries its own advance-payout and reconciliation state.
- **Withdrawal:** a single withdrawal request, tied to a user.
- **Transaction:** an immutable ledger row, tied to either a Sale or a Withdrawal, representing one balance mutation.

### Class / Module Responsibilities (SRP)

| Class/Module | Responsibility |
|---|---|
| `UserService` | Create users, read balance/ledger. Never mutates balance directly. |
| `SaleService` | Create/read sales. |
| `PayoutService` | Run the advance-payout job; reconcile a sale into a final payout. **Only** place that computes advance %, and approved/rejected payout math. |
| `WithdrawalService` | Initiate withdrawals (balance + 24h check); handle status transitions and failed-payout recovery. **Only** place that enforces the withdrawal cooldown. |
| `*Repository` | Raw MongoDB access for one collection each. No business rules. |
| `withTransaction` | Cross-cutting concern: wraps multi-document writes (sale + user + ledger) in a MongoDB transaction so they succeed or fail together. |

---

## Database Schema

### `users`
| Field | Type | Notes |
|---|---|---|
| `userId` | String (unique) | External-facing user identifier |
| `name` | String | |
| `passwordHash` | String | bcrypt hash; excluded from all queries by default (`select: false`) |
| `role` | Enum: `user`, `admin` | Decided at registration/promotion time; embedded in the JWT after login |
| `withdrawableBalance` | Number | Current balance available to withdraw |
| `lastWithdrawalAt` | Date \| null | Used for the 24h cooldown; reset to `null` on recovery |

### `sales`
| Field | Type | Notes |
|---|---|---|
| `userId` | String | References `users.userId` |
| `brand` | String | |
| `earning` | Number | |
| `status` | Enum: `pending`, `approved`, `rejected` | |
| `advancePaid` | Number | Amount actually advanced (0 until job runs) |
| `advancePaidFlag` | Boolean | **Idempotency guard** - true once advance has been paid |
| `advancePaidAt` | Date \| null | |
| `isReconciled` | Boolean | **Idempotency guard** - true once reconciled |
| `finalAdjustment` | Number \| null | Signed amount applied to balance at reconciliation |
| `reconciledAt` | Date \| null | |

### `withdrawals`
| Field | Type | Notes |
|---|---|---|
| `userId` | String | |
| `amount` | Number | |
| `status` | Enum: `initiated`, `completed`, `cancelled`, `rejected`, `failed` | |
| `recoveredAt` | Date \| null | Set when the withdrawal leaves `initiated` |

### `transactions` (ledger, append-only)
| Field | Type | Notes |
|---|---|---|
| `userId` | String | |
| `type` | Enum: `ADVANCE_CREDIT`, `FINAL_ADJUSTMENT_CREDIT`, `FINAL_ADJUSTMENT_DEBIT`, `WITHDRAWAL_DEBIT`, `WITHDRAWAL_RECOVERY_CREDIT` | |
| `amount` | Number | Signed: +credit / -debit |
| `balanceAfter` | Number | Snapshot of balance after this entry |
| `referenceType` | Enum: `Sale`, `Withdrawal` | |
| `referenceId` | ObjectId | Points back to the Sale/Withdrawal |
| `description` | String | Human-readable note |

### `refreshtokens`
| Field | Type | Notes |
|---|---|---|
| `userId` | String | References `users.userId` |
| `tokenHash` | String (unique) | SHA-256 hash of the raw refresh token - the raw value is never stored |
| `expiresAt` | Date | Refresh tokens are long-lived (`REFRESH_TOKEN_EXPIRES_IN_DAYS`, default 7 days) |
| `revoked` | Boolean | Set on rotation (used once, replaced by a new token), logout, logout-all, or an admin role change on this user |
| `revokedAt` | Date \| null | |

### Relationships
```
User (1) ── (N) Sale            [via userId]
User (1) ── (N) Withdrawal      [via userId]
User (1) ── (N) Transaction     [via userId]
User (1) ── (N) RefreshToken    [via userId]
Sale (1) ── (N) Transaction     [via referenceId, referenceType='Sale']
Withdrawal (1) ── (N) Transaction [via referenceId, referenceType='Withdrawal']
```
`userId` (a string, not a Mongo `ObjectId`) is used as the join key across collections for simplicity and because it matches the assignment's reference data shape (`"userId": "john_doe"`). Indexes are added on `userId` on every collection for lookup performance.

---

## Getting Started (Clone & Run)

### Prerequisites
- Node.js v18+
- A running MongoDB instance 

### Steps

```bash
# 1. Clone the repo
git clone https://github.com/Deepesh-Gaharwar/User-Payout-Management-System.git
cd user-payout-management-system

# 2. Install dependencies
npm install


# edit .env and set MONGO_URI to your MongoDB connection string
# also set JWT_SECRET to a long random string
.env

# 4. Bootstrap the first admin account + seed the assignment's example data
npm run seed
# prints the seeded admin/user credentials to the console - see
# Authentication & Roles below for why this step exists

# 5. Start the server
npm run dev     # with nodemon (auto-restart)
# or
npm start        # plain node
```

The server starts on `http://localhost:5000` (or whatever `PORT` you set).

Verify it's up:
```bash
curl http://localhost:5000/api/health
```

---

## Authentication & Roles

The API uses **short-lived JWT access tokens + long-lived, revocable refresh tokens**. Every route except `/auth/*` and `/health` requires:
```
Authorization: Bearer <accessToken>
```

### Two kinds of token, two different trust models
| | Access token | Refresh token |
|---|---|---|
| Format | Signed JWT | Opaque random string (not a JWT) |
| Lifetime | Short (`ACCESS_TOKEN_EXPIRES_IN`, default **15 minutes**) | Long (`REFRESH_TOKEN_EXPIRES_IN_DAYS`, default **7 days**) |
| Where it's checked | Verified by signature + expiry only - **no database lookup**, which is what makes it fast to use on every request | Looked up by its SHA-256 hash in the `refreshtokens` collection on every use - **can be revoked** |
| Used for | `Authorization: Bearer` header on all protected routes | Only ever sent to `POST /auth/refresh` (or `/auth/logout`) |
| Revocable before expiry? | **No** - stateless by design | **Yes** - delete/flag its DB row and it stops working immediately |

This is the standard reason to split the two: a stateless token is cheap to verify on every request but can't be revoked; a stateful one can be revoked but costs a DB hit. Splitting them gets both - fast per-request checks most of the time, with a real revocation point every ~15 minutes at most.

**Rotation:** every call to `POST /auth/refresh` revokes the refresh token that was just used and issues a brand new access + refresh pair. A refresh token is therefore single-use - if the same one is presented twice (e.g. it was stolen and both the attacker and the real user try to use it), the second attempt is rejected outright.

### Roles: `user` and `admin`
- **`user`** (default for everyone who registers) - can manage their own sales/withdrawals/profile only.
- **`admin`** - can additionally reconcile any sale, run the advance payout job, update withdrawal statuses (failed-payout recovery), and view/act on any user's data.


### Endpoints
```bash
POST /api/auth/register     # create account (always role: 'user')
POST /api/auth/login        # -> { accessToken, refreshToken, user }
POST /api/auth/refresh      # -> { accessToken, refreshToken, user } (rotates the refresh token)
POST /api/auth/logout       # revoke ONE refresh token (end one session)
POST /api/auth/logout-all   # revoke ALL of the caller's refresh tokens (requires a valid access token)
```

### Typical flow
```bash
# 1. Register (always creates role: 'user')
curl -X POST http://localhost:5000/api/auth/register -H "Content-Type: application/json" \
  -d '{"userId":"jane_doe","name":"Jane Doe","password":"secret123"}'

# 2. Log in to get an access token + refresh token
curl -X POST http://localhost:5000/api/auth/login -H "Content-Type: application/json" \
  -d '{"userId":"jane_doe","password":"secret123"}'
# -> { "data": { "accessToken": "<jwt, ~15 min>", "refreshToken": "<opaque, ~7 days>", "user": { "userId": "jane_doe", "role": "user" } } }

# 3. Use the access token on subsequent requests
curl http://localhost:5000/api/users/jane_doe -H "Authorization: Bearer <accessToken>"

# 4. When the access token expires (~15 min), exchange the refresh token for a new pair
curl -X POST http://localhost:5000/api/auth/refresh -H "Content-Type: application/json" \
  -d '{"refreshToken":"<refreshToken from step 2>"}'
# -> a NEW accessToken + a NEW refreshToken; the old refreshToken is now revoked (single-use)

# 5. An admin promotes jane_doe (using the admin's own access token)
curl -X PATCH http://localhost:5000/api/users/jane_doe/role \
  -H "Authorization: Bearer <admin_accessToken>" -H "Content-Type: application/json" \
  -d '{"role":"admin"}'
# -> all of jane_doe's existing refresh tokens are revoked; her current access token
#    still says 'user' for up to 15 more minutes, then she must log in again to get 'admin'
```
---

## API Endpoints

Base URL: `http://localhost:5000/api`

Unless marked **Public**, every endpoint requires `Authorization: Bearer <token>` (see [Authentication & Roles](#authentication--roles)).

### Auth
| Method | Endpoint | Access | Description | Body |
|---|---|---|---|---|
| POST | `/auth/register` | Public | Create an account (always `role: 'user'`) | `{ "userId": "jane_doe", "name": "Jane Doe", "password": "secret123" }` |
| POST | `/auth/login` | Public | Log in → `{ accessToken, refreshToken, user }` | `{ "userId": "jane_doe", "password": "secret123" }` |
| POST | `/auth/refresh` | Public (requires a valid refresh token) | Rotate: exchange refresh token for a new access + refresh pair | `{ "refreshToken": "<token>" }` |
| POST | `/auth/logout` | Public (requires a valid refresh token) | Revoke one refresh token (end one session) | `{ "refreshToken": "<token>" }` |
| POST | `/auth/logout-all` | Any logged-in user | Revoke all of the caller's refresh tokens (all devices) | — |

### Users
| Method | Endpoint | Access | Description | Body |
|---|---|---|---|---|
| GET | `/users/:userId` | Self or admin | Get user profile + balance | — |
| GET | `/users/:userId/ledger` | Self or admin | Get full transaction history | — |
| PATCH | `/users/:userId/role` | **Admin only** | Promote/demote a user's role | `{ "role": "admin" }` or `{ "role": "user" }` |

### Sales
| Method | Endpoint | Access | Description | Body |
|---|---|---|---|---|
| POST | `/sales` | Any logged-in user | Create a sale (self only; admin may specify `userId`) | `{ "userId": "jane_doe" (admin only), "brand": "brand_1", "earning": 40 }` |
| GET | `/sales?status=` | Own sales; admin may add `?userId=` | List sales | — |
| GET | `/sales/:id` | Own sale, or admin | Get a sale by id | — |
| PATCH | `/sales/:id/reconcile` | **Admin only** | Reconcile a pending sale (final payout) | `{ "status": "approved" }` or `{ "status": "rejected" }` |

### Payouts
| Method | Endpoint | Access | Description | Body |
|---|---|---|---|---|
| POST | `/payouts/advance/run` | **Admin only** | Run the advance payout job across all eligible pending sales | — |

### Withdrawals
| Method | Endpoint | Access | Description | Body |
|---|---|---|---|---|
| POST | `/withdrawals` | Any logged-in user | Initiate a withdrawal (self only; admin may specify `userId`) | `{ "userId": "jane_doe" (admin only), "amount": 50 }` |
| GET | `/withdrawals/:userId` | Self or admin | List a user's withdrawals | — |
| PATCH | `/withdrawals/:id/status` | **Admin only** | Update status → `completed` \| `cancelled` \| `rejected` \| `failed` | `{ "status": "failed" }` |

### Response shape
Success:
```json
{ "success": true, "message": "...", "data": { } }
```
Error:
```json
{ "success": false, "message": "...", "details": ["optional validation details"] }
```

---

## Business Rules Implemented

1. **Advance payout (10%):** every `pending` sale is eligible once. `advancePaidFlag` guarantees a sale is never advanced twice, even if `/payouts/advance/run` is called repeatedly or concurrently.
2. **Final payout on reconciliation:**
   - **Approved:** `finalAdjustment = earning - advancePaid` (credited).
   - **Rejected:** `finalAdjustment = -advancePaid` (clawed back — 0 if no advance was ever paid).
   - A sale can be reconciled **exactly once** (`isReconciled` guard); re-reconciling returns a `409 Conflict`.
3. **Withdrawal cooldown:** a user may only initiate one withdrawal every 24 hours (`WITHDRAWAL_COOLDOWN_HOURS`, default 24), enforced against `lastWithdrawalAt`.
4. **Failed payout recovery:** when a withdrawal transitions to `cancelled` / `rejected` / `failed`:
   - The amount is credited back to `withdrawableBalance`.
   - `lastWithdrawalAt` is reset to `null`, so the cooldown does **not** block the user's next attempt, a failed withdrawal doesn't cost them a day.

---

## Rate Limiting

All limiting is **per IP address** (`req.ip`), since the app has no authentication layer yet, a real production version would key limits on the authenticated user/admin id instead of, or in addition to, IP. This is called out as a known limitation, not hidden.

| Limiter | Applied to | Limit | Why |
|---|---|---|---|
| **General** | Every `/api/*` route (baseline) | 100 req / 15 min per IP | Basic protection against scripted abuse on any endpoint, including plain reads. |
| **Withdrawal initiation** | `POST /withdrawals` | 10 req / 15 min per IP | This moves money out of a user's balance. The business rule already caps *successful* withdrawals to 1/24h, but nothing stops repeated failed/probing attempts, tightest limit in the app. |
| **Admin actions** | `PATCH /sales/:id/reconcile`, `PATCH /withdrawals/:id/status` | 20 req / 15 min per IP | These mutate final payouts / withdrawal state. Generous enough for legitimate bulk admin work, tight enough to block scripted mass-hits. |
| **Advance payout job** | `POST /payouts/advance/run` | 10 req / 60 min per IP | Meant to run occasionally (cron-like), not be hit repeatedly. |

Plain `GET` reads (balance checks, ledger views, listing sales/withdrawals) and the low-risk creation endpoints (`POST /users`, `POST /sales`) are covered only by the general baseline limiter, no reason to punish read/setup traffic further.

A limiter rejection returns the same JSON error shape as every other error in the app:
```json
{ "success": false, "message": "Too many withdrawal attempts from this IP. Please wait before trying again." }
```
with HTTP status `429` and standard `RateLimit-*` response headers indicating the limit, remaining count, and reset window.

---

## Edge Cases & Failure Handling

| Scenario | Handling |
|---|---|
| Advance payout job run twice (or concurrently) | Atomic `findOneAndUpdate` filtered on `advancePaidFlag: false` - second run matches 0 documents for already-paid sales; they're reported as `skipped`, not errored. |
| Reconciling an already-reconciled sale | `409 Conflict` - filtered atomic update on `status: pending, isReconciled: false` prevents a race from double-processing. |
| Reconciling a non-existent sale | `404 Not Found`. |
| Sale created for a non-existent user | `404 Not Found` - sales cannot be orphaned. |
| Withdrawal amount ≤ 0 | `400 Bad Request` (Joi + service-level check). |
| Withdrawal amount > available balance | `400 Bad Request` with current balance shown. |
| Withdrawal before 24h have elapsed | `409 Conflict` with minutes remaining until eligible. |
| Updating a withdrawal that's already in a terminal state | `409 Conflict`, a withdrawal can only leave `initiated` once. |
| Rejected sale where advance was already withdrawn by the user | Balance is allowed to go **negative** (the clawback is still applied), this correctly represents that the user owes money back; a subsequent withdrawal is blocked until balance ≥ requested amount. This is called out as a deliberate design choice, not a bug. |
| Duplicate `userId` on user creation | `409 Conflict`. |
| Invalid/malformed MongoDB ObjectId in a route param | `400 Bad Request` (instead of a raw 500). |
| Unknown route | `404 Not Found` via the `notFound` middleware. |
| Any unexpected/unhandled error | `500 Internal Server Error` via the centralised `errorHandler`, without leaking stack traces to the client. |
| Missing/malformed `Authorization` header | `401 Unauthorized`. |
| Expired or tampered access token | `401 Unauthorized`, signature/expiry check fails in `verifyAccessToken`. |
| Reused, revoked, or expired refresh token presented to `/auth/refresh` | `401 Unauthorized` with a generic "invalid, expired, or already-used" message, rotation makes a refresh token single-use, so replaying an old one (e.g. after it was already exchanged, or after logout) is rejected the same way as a token that never existed. |
| Refresh token belongs to a user that no longer exists | `401 Unauthorized`, "Account no longer exists. Please log in again." |
| Regular user calls an admin-only route (reconcile, advance-payout job, withdrawal status update, role update) | `403 Forbidden`. |
| Regular user requests another user's profile/ledger/sale/withdrawals by id | `403 Forbidden`, ownership check in `requireSelfOrAdmin` / the relevant controller. |
| Registering a `userId` that already exists | `409 Conflict`. |
| Login with wrong password or non-existent `userId` | `401 Unauthorized` with an identical, generic message for both cases (prevents user enumeration). |

---

## Key Design Decisions & Trade-offs

- **String `userId` as the join key instead of Mongo `ObjectId` refs** - matches the assignment's reference data (`"userId": "john_doe"`) and keeps the API human-readable. Trade-off: slightly less efficient joins than native `ObjectId` refs at very large scale; acceptable here since lookups are indexed and this is a payouts system, not a social graph.
- **Denormalised `withdrawableBalance` on `User` + an append-only `Transaction` ledger**, reads are O(1) (no need to sum a ledger on every balance check), while the ledger still gives a full audit trail. Trade-off: the two must be kept in sync, which is why every balance mutation happens inside a single service method, backed by a transaction (see below).
- **MongoDB transactions with a standalone-mode fallback** (`withTransaction.js`), real transactional atomicity (sale update + balance update + ledger write, all-or-nothing) is used whenever the MongoDB deployment supports it (replica set / Atlas). Since this assignment may be run against a bare local `mongod` (no replica set), the helper detects that specific unsupported-operation error and transparently falls back to sequential, non-transactional writes so the project still runs out of the box. This is flagged as a known trade-off rather than hidden.
- **Optimistic debit on withdrawal initiation**: the amount leaves `withdrawableBalance` the moment a withdrawal is `initiated`, not when it's `completed`. This matches how the assignment frames "Failed Payout Recovery" (money already left, then needs to be credited back on failure) rather than holding funds in escrow, which keeps the model simpler.
- **Negative balances are permitted**: if a sale's advance was already withdrawn and the sale is later rejected, the claw-back can drive `withdrawableBalance` negative. This is intentional: it correctly reflects that the user owes the platform money, rather than silently capping the adjustment at 0 (which would let users keep money they were never entitled to).
- **Repository layer added beyond the requested `controllers/middlewares/routes`**: done specifically to satisfy Single Responsibility Principle; see [Folder Structure](#folder-structure) for the reasoning.
- **Joi for validation** rather than hand-rolled `if` checks, centralises all input rules in `utils/schemas.js` and keeps controllers free of validation noise.
- **Access + refresh token split, with a bounded (not zero) revocation gap**: the access token is deliberately stateless (fast, no DB hit per request) and therefore *cannot* be forcibly invalidated before its own expiry; the refresh token is deliberately stateful (DB-backed, revocable, rotated on every use) so that anything requiring real revocation, logout, logout-all, or an admin changing someone's role-works by cutting off refresh tokens rather than trying to reach into an already-issued access token. The result: any revocation event takes effect within one access-token lifetime (`ACCESS_TOKEN_EXPIRES_IN`, default 15 minutes) rather than one refresh-token lifetime (7 days), which is a deliberate, tunable trade-off between "instant" revocation (would require a DB lookup on every single request, defeating the point of a stateless access token) and "eventually, soon" revocation.
- **Refresh tokens are opaque, not JWTs**: a signed refresh-JWT would still need a DB check to be revocable, at which point it gains none of a JWT's benefits (self-contained, no lookup) while adding all of its costs (bigger payload, signature verification) for no reason. A plain random string, hashed before storage, is simpler and just as secure for something that's looked up on every use anyway.
- **Admin bootstrap is a manual, out-of-band step**: the first admin is created by the seed script inserting a document directly into MongoDB, not through any API call. This is a deliberate design choice (see [Authentication & Roles](#authentication--roles)): the alternative, letting the API itself grant admin under some special condition (a secret header, a "first user is auto-admin" rule, etc.), is a much larger attack surface, since it means the app's own request-handling code contains a path to privilege escalation. Pushing that step outside the API entirely closes that hole, at the cost of needing one manual/ops step to get started.
- **Rate limiting remains IP-based even after adding auth**: it would be more precise to key limits on the authenticated `userId` now that one exists, but IP-based limiting still protects against pre-auth abuse (e.g. hammering `/auth/login`), so both `authLimiter` (pre-auth) and the existing IP-based limiters are kept as a defence-in-depth layer alongside auth, rather than being replaced by it.

---

## Assignment Walkthrough Example

Reproduces an example (`npm run seed` sets this up automatically, including a bootstrapped `admin` account and a `john_doe` user, see console output for the seeded passwords):

```bash
# 1. Seed the admin account, john_doe, and john_doe's 3 pending sales of ₹40 each (brand_1)
npm run seed

# 2. Log in as admin
curl -X POST http://localhost:5000/api/auth/login -H "Content-Type: application/json" \
  -d '{"userId":"admin","password":"<SEED_ADMIN_PASSWORD from .env>"}'
# -> copy the returned "accessToken" as $ADMIN_TOKEN

# 3. Run the advance payout job (admin only) -> each sale gets 10% = ₹4 (₹12 total)
curl -X POST http://localhost:5000/api/payouts/advance/run -H "Authorization: Bearer $ADMIN_TOKEN"

# 4. Reconcile (admin only): 1 sale rejected, 2 sales approved
curl -X PATCH http://localhost:5000/api/sales/<sale1_id>/reconcile -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"status":"rejected"}'
curl -X PATCH http://localhost:5000/api/sales/<sale2_id>/reconcile -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"status":"approved"}'
curl -X PATCH http://localhost:5000/api/sales/<sale3_id>/reconcile -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"status":"approved"}'

# 5. Log in as john_doe and check final balance -> ₹68
curl -X POST http://localhost:5000/api/auth/login -H "Content-Type: application/json" \
  -d '{"userId":"john_doe","password":"<SEED_USER_PASSWORD from .env>"}'
# -> copy the returned "accessToken" as $USER_TOKEN

curl http://localhost:5000/api/users/john_doe -H "Authorization: Bearer $USER_TOKEN"
```

| Sale | Earnings | Advance Paid | Status | Final Adjustment |
|---|---|---|---|---|
| 1 | ₹40 | ₹4 | Rejected | −₹4 |
| 2 | ₹40 | ₹4 | Approved | +₹36 |
| 3 | ₹40 | ₹4 | Approved | +₹36 |

**Total final payout = −₹4 + ₹36 + ₹36 = ₹68** matches the expected output.
