# User Payout Management System: Technical Documentation

This document is the detailed technical reference for the system, organised to directly answer every question that arises.

1. [Low-Level Design (LLD)](#1-low-level-design-lld)
2. [Database Schema(s) with Relationships](#2-database-schemas-with-relationships)
3. [Class Design](#3-class-design)
4. [APIs / Endpoints](#4-apis--endpoints)
5. [Handling of Edge Cases and Failure Scenarios](#5-handling-of-edge-cases-and-failure-scenarios)
6. [Working Implementation](#6-working-implementation)
7. [Key Design Decisions and Trade-offs](#7-key-design-decisions-and-trade-offs)

For clone/run/setup instructions, see [README.md](./README.md), this document assumes the system is already running and focuses on *how it's built and why*.

---

## 1. Low-Level Design (LLD)

### 1.1 Actors

| Actor | Can do |
|---|---|
| **Guest** (no token) | Register, log in |
| **User** (`role: user`) | Manage their own sales, withdrawals, profile, ledger |
| **Admin** (`role: admin`) | Everything a User can do, for **any** user, plus reconcile sales, run the advance-payout job, update withdrawal status (recovery), and promote/demote roles |

### 1.2 Core Entities

- **User**: an affiliate or an administrator. Holds `withdrawableBalance`, `role`, credentials.
- **Sale**: one affiliate sale, owned by a User, moving through `pending → approved | rejected`.
- **Withdrawal**: one withdrawal request against a User's balance, moving through `initiated → completed | cancelled | rejected | failed`.
- **Transaction**: one immutable ledger row recording a single balance mutation (audit trail).
- **RefreshToken**: one issued refresh token record (enables revocation; see §1.5).

### 1.3 Layered Architecture (why each layer exists)

```
HTTP request
   │
   ▼
routes/*.routes.js        — wires URL + HTTP verb → middleware chain → controller
   │
   ▼
middlewares/*             — cross-cutting concerns, run in this order per protected route:
   │   1. rate limiter        (is this IP making too many requests?)
   │   2. authenticate         (is there a valid access token? → req.user)
   │   3. authorize / requireSelfOrAdmin  (is req.user allowed to do this?)
   │   4. validateRequest      (is req.body shaped correctly?)
   ▼
controllers/*.controller.js — translates HTTP req/res <-> service calls.
   │                          Also resolves "which userId does this request act on"
   │                          (self vs. admin-specified) — this is a request-shaping
   │                          concern, not a business rule, so it lives here.
   ▼
services/*.service.js      — ALL business rules live here and ONLY here:
   │                          advance-payout math, reconciliation math, withdrawal
   │                          cooldown, failed-payout recovery, token issuance/rotation,
   │                          role-change side effects.
   ▼
repositories/*.repository.js — the ONLY files that import Mongoose models / run
   │                            queries. Services never touch Mongoose directly.
   ▼
models/*.js (Mongoose schemas) → MongoDB
```

### 1.4 Key Flows (sequence-level)

**A. Advance Payout Job** (`POST /payouts/advance/run`, admin only)
```
1. Fetch every Sale where status='pending' AND advancePaidFlag=false
2. For each sale:
   a. amount = round(earning * 10%)
   b. Atomically flip advancePaidFlag: false -> true (filtered update - see §5)
      - if 0 documents matched -> another run already paid it -> skip
   c. Increment User.withdrawableBalance by `amount`
   d. Write a Transaction row (type: ADVANCE_CREDIT)
   Steps b-d run inside one MongoDB transaction (see §7 - transaction fallback)
3. Return a summary: { totalEligible, totalProcessed, totalSkipped, processed[], skipped[] }
```

**B. Reconciliation / Final Payout** (`PATCH /sales/:id/reconcile`, admin only)
```
1. Fetch the Sale; verify status='pending' AND isReconciled=false (else 409)
2. finalAdjustment =
     status='approved' ? (earning - advancePaid)
                        : (-advancePaid)
3. Atomically flip isReconciled: false -> true + set status (filtered update)
   - if 0 documents matched -> already reconciled by someone else -> 409
4. Increment User.withdrawableBalance by finalAdjustment (can be negative)
5. Write a Transaction row (type: FINAL_ADJUSTMENT_CREDIT or _DEBIT)
   Steps 3-5 run inside one MongoDB transaction
```

**C. Withdrawal + Failed Payout Recovery**
```
Initiate (POST /withdrawals):
1. Validate: amount > 0, amount <= withdrawableBalance, 24h since lastWithdrawalAt
2. Create Withdrawal (status: initiated)
3. Decrement withdrawableBalance by amount (optimistic debit)
4. Set lastWithdrawalAt = now
5. Write a Transaction row (type: WITHDRAWAL_DEBIT)

Status update (PATCH /withdrawals/:id/status, admin only):
1. Verify withdrawal.status === 'initiated' (else 409 - already terminal)
2. Atomically flip status: initiated -> <new status> (filtered update)
3. If new status ∈ {cancelled, rejected, failed}:
     a. Increment withdrawableBalance by the withdrawal amount
     b. Reset lastWithdrawalAt = null (lifts the 24h cooldown early)
     c. Write a Transaction row (type: WITHDRAWAL_RECOVERY_CREDIT)
   If new status === 'completed': no balance change (money already left)
```

**D. Auth: Register → Login → Use → Refresh → Role Change**
```
Register:  password is bcrypt-hashed; role is ALWAYS 'user'; no field can change that.

Login:     verify password → issue accessToken (JWT, ~15 min) +
           refreshToken (opaque random string, ~7 days; SHA-256 hash stored in DB)

Use:       Authorization: Bearer <accessToken> → authenticate middleware verifies
           signature + expiry only (no DB hit) → req.user = { userId, role }

Refresh:   hash(refreshToken) looked up in DB → must be non-revoked, non-expired
           → re-read user's CURRENT role from DB → revoke the used refresh token
           → issue a brand new accessToken + refreshToken (rotation)

Role change (PATCH /users/:userId/role, admin only):
           update User.role → revoke EVERY refresh token for that user
           → their current accessToken still works until its own expiry (≤15 min),
             but their next refresh attempt fails, forcing a fresh login that
             picks up the new role
```

### 1.5 Idempotency & Concurrency Strategy

Every state transition that must happen **at most once** (advance payout per sale, reconciliation per sale, a withdrawal leaving `initiated`, a refresh token being used) is implemented as a single atomic MongoDB `findOneAndUpdate` whose **filter** includes the pre-condition, not just the document id:

```js
// Example: advance payout guard
Sale.findOneAndUpdate(
  { _id: saleId, advancePaidFlag: false },   // <- pre-condition in the filter
  { $set: { advancePaidFlag: true, ... } }
);
// If another request already flipped this to true, this matches 0 documents -
// there is no read-then-write race window because the DB checks the
// pre-condition and applies the write in one atomic operation.
```

This is what makes the advance-payout job safe to run repeatedly/concurrently, a sale impossible to reconcile twice, a withdrawal impossible to be "recovered" twice, and a refresh token impossible to be replayed.

---

## 2. Database Schema(s) with Relationships

MongoDB / Mongoose. `userId` (a string, e.g. `"john_doe"`) is used as the cross-collection join key instead of Mongo `ObjectId` refs.

### 2.1 `users`
| Field | Type | Constraints | Notes |
|---|---|---|---|
| `userId` | String | required, unique, indexed | External-facing identifier |
| `name` | String | required | |
| `passwordHash` | String | required, `select: false` | bcrypt hash; never returned by default queries |
| `role` | String enum | `user` \| `admin`, default `user` | Embedded into access tokens at login/refresh |
| `withdrawableBalance` | Number | default `0` | Denormalised running balance (see §7) |
| `lastWithdrawalAt` | Date \| null | default `null` | Drives the 24h withdrawal cooldown |
| `createdAt`, `updatedAt` | Date | auto (`timestamps: true`) | |

### 2.2 `sales`
| Field | Type | Constraints | Notes |
|---|---|---|---|
| `userId` | String | required, indexed | FK → `users.userId` |
| `brand` | String | required | |
| `earning` | Number | required, `min: 0` | |
| `status` | String enum | `pending` \| `approved` \| `rejected`, default `pending`, indexed | |
| `advancePaid` | Number | default `0` | Amount actually advanced |
| `advancePaidFlag` | Boolean | default `false` | **Idempotency guard** for the advance job |
| `advancePaidAt` | Date \| null | | |
| `isReconciled` | Boolean | default `false` | **Idempotency guard** for reconciliation |
| `finalAdjustment` | Number \| null | | Signed amount applied at reconciliation |
| `reconciledAt` | Date \| null | | |
| `createdAt`, `updatedAt` | Date | auto | |

### 2.3 `withdrawals`
| Field | Type | Constraints | Notes |
|---|---|---|---|
| `userId` | String | required, indexed | FK → `users.userId` |
| `amount` | Number | required, `min: 0` | |
| `status` | String enum | `initiated` \| `completed` \| `cancelled` \| `rejected` \| `failed`, default `initiated`, indexed | |
| `recoveredAt` | Date \| null | | Set when leaving `initiated` |
| `createdAt`, `updatedAt` | Date | auto | |

### 2.4 `transactions` (append-only ledger)
| Field | Type | Constraints | Notes |
|---|---|---|---|
| `userId` | String | required, indexed | FK → `users.userId` |
| `type` | String enum | `ADVANCE_CREDIT` \| `FINAL_ADJUSTMENT_CREDIT` \| `FINAL_ADJUSTMENT_DEBIT` \| `WITHDRAWAL_DEBIT` \| `WITHDRAWAL_RECOVERY_CREDIT` | |
| `amount` | Number | required (signed) | +credit / -debit |
| `balanceAfter` | Number | required | Snapshot after this entry |
| `referenceType` | String enum | `Sale` \| `Withdrawal` | |
| `referenceId` | ObjectId | required | FK → the Sale or Withdrawal document |
| `description` | String | default `''` | Human-readable note |
| `createdAt`, `updatedAt` | Date | auto | No update/delete method exists in the repository — writes are append-only by convention |

### 2.5 `refreshtokens`
| Field | Type | Constraints | Notes |
|---|---|---|---|
| `userId` | String | required, indexed | FK → `users.userId` |
| `tokenHash` | String | required, unique | SHA-256 of the raw token — raw value never stored |
| `expiresAt` | Date | required | ~7 days from issue |
| `revoked` | Boolean | default `false` | Set on rotation, logout, logout-all, or role change |
| `revokedAt` | Date \| null | | |
| `createdAt`, `updatedAt` | Date | auto | |

### 2.6 Entity-Relationship Diagram

```
                              ┌─────────────────┐
                              │      User        │
                              │  userId  (PK)     │
                              └─────────┬─────────┘
              ┌───────────────┬─────────┼─────────┬───────────────┐
              │ 1:N           │ 1:N     │ 1:N     │ 1:N           │
              ▼               ▼         │         ▼               │
        ┌───────────┐   ┌───────────┐   │   ┌─────────────┐        │
        │   Sale     │   │Withdrawal │   │   │RefreshToken │        │
        │ userId(FK) │   │userId(FK) │   │   │ userId(FK)  │        │
        └─────┬──────┘   └─────┬─────┘   │   └─────────────┘        │
              │ 1:N            │ 1:N     │                          │
              │ (referenceType │ (referenceType                     │
              │  = 'Sale')     │  = 'Withdrawal')                   │
              └────────────────┴─────────┼──────────────────────────┘
                                          ▼
                                 ┌──────────────────┐
                                 │   Transaction      │
                                 │  userId (FK)        │
                                 │  referenceId (FK)   │  → Sale._id or Withdrawal._id
                                 │  referenceType       │  → 'Sale' | 'Withdrawal'
                                 └──────────────────┘
```
Every foreign key is the plain string `userId` (or, for `Transaction.referenceId`, the Mongo `ObjectId` of the originating Sale/Withdrawal) rather than a populated Mongoose ref.

---

## 3. Class Design

The codebase is JavaScript (Node.js), organised as ES-style classes wrapping stateless singletons (one instance per module, exported via `module.exports = new X()`), except for Mongoose models which are schema-defined "entity classes." This section is the class-level equivalent of a UML diagram.

### 3.1 Repositories (data access: the only layer that imports Mongoose models)

| Class | Key methods |
|---|---|
| `UserRepository` | `create()`, `findByUserId()`, `findByUserIdWithPassword()`, `incrementBalance()`, `setLastWithdrawalAt()`, `updateRole()` |
| `SaleRepository` | `create()`, `findById()`, `findAll()`, `findPendingSalesWithoutAdvance()`, `markAdvancePaid()` *(atomic, guarded)*, `reconcile()` *(atomic, guarded)* |
| `WithdrawalRepository` | `create()`, `findById()`, `findByUserId()`, `updateStatus()` *(atomic, guarded)* |
| `TransactionRepository` | `record()`, `findByUserId()` — no update/delete (append-only) |
| `RefreshTokenRepository` | `create()`, `findValidByHash()`, `revokeByHash()`, `revokeAllForUser()` |

### 3.2 Services (business rules — the only layer that "knows" the assignment's rules)

| Class | Responsibility | Key methods |
|---|---|---|
| `AuthService` | Registration, login, access/refresh token issuance, rotation, revocation | `register()`, `login()`, `refresh()`, `logout()`, `logoutAll()`, `_issueTokenPair()` (private helper) |
| `UserService` | Read-only profile/ledger views; admin role promotion | `getUser()`, `getLedger()`, `updateRole()` |
| `SaleService` | Sale creation/reads | `createSale()`, `getSale()`, `listSales()` |
| `PayoutService` | **The core assignment logic**: advance payout job, reconciliation math | `runAdvancePayoutJob()`, `reconcileSale()` |
| `WithdrawalService` | Withdrawal initiation (cooldown, balance check), status transitions, failed-payout recovery | `initiateWithdrawal()`, `listWithdrawals()`, `updateWithdrawalStatus()` |

### 3.3 Controllers (HTTP translation + request-scoped ownership resolution)

| Class/module | Responsibility |
|---|---|
| `auth.controller.js` | `register`, `login`, `refresh`, `logout`, `logoutAll` |
| `user.controller.js` | `getUser`, `getLedger`, `updateRole` |
| `sale.controller.js` | `createSale`, `listSales`, `getSale`, `reconcileSale` — also resolves "which userId" (self vs. admin-specified) and enforces "own sale only unless admin" on reads |
| `payout.controller.js` | `runAdvancePayout` |
| `withdrawal.controller.js` | `initiateWithdrawal`, `listWithdrawals`, `updateWithdrawalStatus` — same ownership resolution as sales |

### 3.4 Middlewares (cross-cutting concerns)

| Middleware | Responsibility |
|---|---|
| `authenticate` | Verify access token, set `req.user = { userId, role }` |
| `authorize(...roles)` | Reject unless `req.user.role` is in the allowed list |
| `requireSelfOrAdmin(param)` | Reject unless `req.params[param] === req.user.userId` or admin |
| `validateRequest(schema)` | Validate `req.body` against a Joi schema |
| `rateLimiter.js` (exports 5 limiters) | `generalLimiter`, `authLimiter`, `withdrawalInitiateLimiter`, `adminActionLimiter`, `advancePayoutJobLimiter` |
| `errorHandler` | Centralised: turns any thrown error into a consistent `{ success, message, details? }` JSON response |
| `notFound` | 404 for unmatched routes |

### 3.5 Utility "classes"

| Module | Responsibility |
|---|---|
| `ApiError` (extends `Error`) | Typed operational errors with static factories: `badRequest`, `unauthorized`, `forbidden`, `notFound`, `conflict`, `unprocessable`, `internal` |
| `ApiResponse` | Wraps success responses: `{ success, statusCode, message, data }` |
| `asyncHandler` | Wraps async route handlers so rejected promises reach `errorHandler` |
| `withTransaction` | Runs a callback inside a Mongo session/transaction, with standalone-MongoDB fallback |
| `money.js` (`roundMoney`) | Rounds currency math to 2 decimals, avoiding floating-point drift |
| `jwt.js` (`signAccessToken`, `verifyAccessToken`) | Access-token signing/verification only |
| `tokens.js` (`generateRefreshTokenValue`, `hashToken`, `getRefreshTokenExpiry`) | Refresh-token generation/hashing |
| `schemas.js` | All Joi validation schemas in one place |

### 3.6 Models (Mongoose schema "entity classes")
`User`, `Sale`, `Withdrawal`, `Transaction`, `RefreshToken`.

---

## 4. APIs / Endpoints

Base URL: `http://localhost:5000/api`. Unless marked **Public**, every endpoint requires `Authorization: Bearer <accessToken>`.

### Auth
| Method | Endpoint | Access | Rate limit | Body | Success response |
|---|---|---|---|---|---|
| POST | `/auth/register` | Public | 20/15min (IP) | `{ userId, name, password }` | `201` `{ userId, name, role: 'user' }` |
| POST | `/auth/login` | Public | 20/15min (IP) | `{ userId, password }` | `200` `{ accessToken, refreshToken, user }` |
| POST | `/auth/refresh` | Public (valid refresh token) | 20/15min (IP) | `{ refreshToken }` | `200` `{ accessToken, refreshToken, user }` (old refresh token revoked) |
| POST | `/auth/logout` | Public (valid refresh token) | 20/15min (IP) | `{ refreshToken }` | `200` (that session ended) |
| POST | `/auth/logout-all` | Any logged-in user | 20/15min (IP) | — | `200` (all sessions ended) |

### Users
| Method | Endpoint | Access | Description | Body |
|---|---|---|---|---|
| GET | `/users/:userId` | Self or admin | Profile + balance | — |
| GET | `/users/:userId/ledger` | Self or admin | Full transaction history | — |
| PATCH | `/users/:userId/role` | **Admin only** (20/15min) | Promote/demote role; revokes that user's refresh tokens | `{ role: 'admin' \| 'user' }` |

### Sales
| Method | Endpoint | Access | Description | Body |
|---|---|---|---|---|
| POST | `/sales` | Any logged-in user | Create a sale (self; admin may set `userId`) | `{ userId? (admin), brand, earning }` |
| GET | `/sales?status=` | Own; admin may add `?userId=` | List sales | — |
| GET | `/sales/:id` | Own sale, or admin | Get one sale | — |
| PATCH | `/sales/:id/reconcile` | **Admin only** (20/15min) | Final payout; once per sale | `{ status: 'approved' \| 'rejected' }` |

### Payouts
| Method | Endpoint | Access | Description |
|---|---|---|---|
| POST | `/payouts/advance/run` | **Admin only** (10/60min) | Advance-pay every eligible pending sale |

### Withdrawals
| Method | Endpoint | Access | Description | Body |
|---|---|---|---|---|
| POST | `/withdrawals` | Any logged-in user (10/15min) | Initiate (self; admin may set `userId`) | `{ userId? (admin), amount }` |
| GET | `/withdrawals/:userId` | Self or admin | List withdrawals | — |
| PATCH | `/withdrawals/:id/status` | **Admin only** (20/15min) | Status transition + recovery | `{ status: completed\|cancelled\|rejected\|failed }` |

### Response envelope
```json
// success
{ "success": true, "message": "...", "data": { } }
// error
{ "success": false, "message": "...", "details": ["optional validation details"] }
```

---

## 5. Handling of Edge Cases and Failure Scenarios

### 5.1 Business-logic edge cases
| Scenario | Handling |
|---|---|
| Advance payout job run twice, or concurrently | Atomic filtered update (`advancePaidFlag: false` in the query) — the second attempt matches 0 documents; reported as `skipped`, not errored |
| Reconciling an already-reconciled sale | `409 Conflict` — atomic filtered update on `status: pending, isReconciled: false` |
| Reconciling a non-existent sale | `404 Not Found` |
| Sale created for a non-existent user | `404 Not Found` — sales cannot be orphaned |
| Withdrawal amount ≤ 0 | `400 Bad Request` (Joi + service check) |
| Withdrawal amount > available balance | `400 Bad Request`, current balance shown |
| Withdrawal before 24h have elapsed | `409 Conflict`, minutes remaining shown |
| Updating a withdrawal already in a terminal state | `409 Conflict` — can only leave `initiated` once |
| Rejected sale where the advance was already withdrawn | Balance is allowed to go **negative** — deliberate, see §7 |
| Duplicate `userId` on registration | `409 Conflict` |

### 5.2 Auth & access-control edge cases
| Scenario | Handling |
|---|---|
| Missing/malformed `Authorization` header | `401 Unauthorized` |
| Expired or tampered access token | `401 Unauthorized` |
| Reused, revoked, or expired refresh token | `401 Unauthorized`, generic message (doesn't reveal which condition failed) |
| Refresh token whose user no longer exists | `401 Unauthorized` — "Account no longer exists" |
| Login with wrong password or non-existent `userId` | `401 Unauthorized`, identical message for both (prevents user enumeration) |
| Regular user calls an admin-only route | `403 Forbidden` |
| Regular user requests another user's profile/ledger/sale/withdrawals | `403 Forbidden` (`requireSelfOrAdmin` / controller-level ownership check) |
| A caller tries to sneak `role`/`adminSecret`/etc. into a register request body | Silently stripped by Joi (`stripUnknown: true`) — role is hardcoded server-side to `user` regardless |

### 5.3 Infrastructure / generic edge cases
| Scenario | Handling |
|---|---|
| Invalid/malformed MongoDB ObjectId in a route param | `400 Bad Request` instead of a raw crash (`CastError` mapped in `errorHandler`) |
| Duplicate key at the DB level (e.g. race on unique `userId`) | `409 Conflict` (Mongo error code `11000` mapped) |
| Unknown route | `404 Not Found` via `notFound` middleware |
| Too many requests from one IP | `429 Too Many Requests`, JSON body, `RateLimit-*` headers |
| Any unexpected/unhandled error | `500 Internal Server Error`, no stack trace leaked to the client |
| MongoDB running as a standalone node (no replica set) | Multi-document transactions aren't supported there — `withTransaction.js` detects this specific error and falls back to sequential non-transactional writes so the app still runs (see §7) |

---

## 6. Working Implementation

- **Language / runtime:** JavaScript, Node.js (as permitted, "must be implemented in JavaScript or Python").
- **Framework:** Express.js.
- **Database:** MongoDB via Mongoose.
- **Location:** the full source lives under `src/`, structured exactly per §1.3 and §3.
- **Run it:** see [README.md → Getting Started](./README.md#getting-started-clone--run) for clone/install/env/seed/run steps, and [README.md → Assignment Walkthrough Example](./README.md#assignment-walkthrough-example) to reproduce the PDF's ₹68 example end-to-end via curl.
- **Verification performed during development:** every file was syntax-checked (`node --check`), all modules were require-checked for import/wiring errors, and the full HTTP layer (health check, 404s, Joi validation, rate limiting, JWT sign/verify/expiry, `authenticate`/`authorize`/`requireSelfOrAdmin` gating) was exercised live against a running Express instance. A live MongoDB round-trip could not be executed in the environment this was built in (no `mongod` available); this is flagged explicitly rather than glossed over — see the note in the README's Getting Started section, and re-run the walkthrough locally before relying on it.

---

## 7. Key Design Decisions and Trade-offs

- **String `userId` as the cross-collection join key, not Mongo `ObjectId` refs.** Matches the assignment's own reference data shape (`"userId": "john_doe"`) and keeps the API human-readable. Trade-off: marginally less efficient joins than native refs at very large scale, acceptable here since every lookup is indexed and this is a payouts system, not a large social graph.
- **Denormalised `withdrawableBalance` + an append-only `Transaction` ledger.** Reads are O(1) (no need to sum a ledger on every balance check) while the ledger still gives a full audit trail explaining *why* the balance is what it is. Trade-off: the two must be kept in sync, enforced by funnelling every balance mutation through one service method backed by a DB transaction.
- **MongoDB transactions with a standalone-mode fallback.** Real atomicity (sale/withdrawal update + balance update + ledger write, all-or-nothing) is used whenever available (replica set / Atlas). Since this may run against a bare local `mongod`, `withTransaction.js` detects that specific "transactions unsupported" error and transparently falls back to sequential writes, flagged as a known trade-off, not hidden.
- **Optimistic debit on withdrawal initiation.** The amount leaves the balance the moment a withdrawal is `initiated`, not when `completed`. This matches how the assignment frames "Failed Payout Recovery" (money already left, then credited back on failure) instead of modelling an escrow hold, which keeps the state machine simpler.
- **Negative balances are permitted.** If an advance was already withdrawn and the sale is later rejected, the claw-back can drive the balance negative. Deliberate: it correctly reflects that the user owes money back, rather than silently capping the adjustment at 0 (which would let a user keep money they were never entitled to).
- **Repository layer added on top of the requested `controllers/middlewares/routes`.** Done specifically so business logic (services), HTTP translation (controllers), and persistence (repositories) each have exactly one reason to change.
- **Joi for validation** instead of hand-rolled checks, centralises every input rule in `utils/schemas.js`, keeps controllers free of validation noise, and (as a side benefit) `stripUnknown: true` silently discards any fields a caller shouldn't be able to set (e.g. a sneaky `role` on registration).
- **Rate limiting is IP-based even though auth now exists.** More precise limiting would key on the authenticated `userId`, but IP-based limits still matter for pre-auth abuse (e.g. hammering `/auth/login`), so both remain as defence-in-depth rather than one replacing the other.
- **Admin bootstrap is a manual, out-of-band step (seed script), not an API path.** The alternative - an in-API "become admin" condition of any kind (secret header, "first user is auto-admin," etc.), is a larger attack surface, since it means the app's own request-handling code contains a privilege-escalation path. Pushing that step outside the API entirely closes the hole; every admin after the first is created by an existing admin via `PATCH /users/:userId/role`.
- **Access token + refresh token split, with a bounded (not zero) revocation gap.** The access token is stateless (fast, no DB hit per request) and therefore cannot be forcibly invalidated before its own expiry. The refresh token is stateful (DB-backed, revocable, single-use via rotation), so anything requiring real revocation: logout, logout-all, an admin changing someone's role, works by cutting off refresh tokens. Net effect: revocation events take effect within one access-token lifetime (default 15 minutes) rather than one refresh-token lifetime (7 days). Closing that remaining 15-minute gap entirely would require a DB lookup on every request, at which point the access token gains nothing from being a JWT in the first place, 15 minutes is a deliberate, configurable trade-off, not an oversight.
- **Refresh tokens are opaque strings, not JWTs.** A signed refresh-JWT would still need a DB check to be revocable, so it would carry a JWT's costs (larger payload, signature verification) with none of its benefits (self-contained, no lookup). A random string, hashed before storage, is simpler and equally secure for something that's looked up on every use regardless.
- **No refresh-token family tracking / theft detection beyond single-use rotation.** If a refresh token is stolen and used once by an attacker before the legitimate user uses it, whoever uses it *first* gets a valid new session and the other party's attempt is rejected as "already used", but the system doesn't currently distinguish *which* party was legitimate, nor auto-revoke the whole token family on detected reuse. A production system handling this threat model seriously would add that; noted here as a known, un-implemented extension rather than silently absent.
