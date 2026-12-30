# Security Specification — AI - SPEC

## 1. Data Invariants
1. **Default Deny**: Any unmatched path (including `/test/connection`) denies all reads and writes.
2. **Email Verification for Writes**: Every standard write requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Trusted Admin Identity**: `isAdmin()` checks either `exists(/databases/$(database)/documents/admins/$(request.auth.uid))` OR the verified bootstrapped admin email (`request.auth.token.email == 'luatgm@gmail.com' && request.auth.token.email_verified == true`). Never trusts custom claims or client-supplied role fields.
4. **PII Isolation**: `/users/{uid}` contains `email` and `photoURL`; `get` is restricted strictly to `isOwner(uid) || isAdmin()`, and `list` is restricted strictly to `isAdmin()`.
5. **Quota & Status Integrity**: Non-admin users self-register strictly with `status == 'pending'`, `usedToday == 0`, `totalUsed == 0`, `dailyLimit == 10`, and `note == ''`. They cannot modify `status`, `dailyLimit`, or `note`. They can only increment `usedToday` by `1` (or reset to `1` on a newer UTC date matching `request.time`) when `status == 'active'` and `usedToday < dailyLimit`.
6. **Master Gate on Subcollections**: Writes to `/users/{uid}/sessions`, `/messages`, and `/standards` require the parent `/users/{uid}` document to exist with `status == 'active'` (or `isAdmin()`). Reads are strictly restricted to `isOwner(uid) || isAdmin()`.
7. **Immutable Fields**: `uid`, `ownerId`, `sessionId`, `email`, and `createdAt` cannot be modified after creation.
8. **Temporal Integrity**: `createdAt` must equal `request.time` on create; `updatedAt` must equal `request.time` on create and update.
9. **Path Hardening & Array Bounds**: Every document ID on single-doc operations passes `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars). Every string has an explicit `.size()` bound. `sources` list is capped at 20 items and `standardAudit.items` at 50 items.

## 2. The "Dirty Dozen" Attack Payloads (All MUST return `PERMISSION_DENIED`)
1. **Self-Approve Admin Spoof (`POST /users/u1`)**: `{ uid: "u1", email: "user@test.com", displayName: "Eve", photoURL: "", status: "active", dailyLimit: 9999, usedToday: 0, lastUsageDate: "2026-12-25", totalUsed: 0, note: "", createdAt: SERVER_TIME, updatedAt: SERVER_TIME }` (denied: non-admin cannot set `status: "active"` or `dailyLimit: 9999`).
2. **Email Verification Spoof (`POST /users/u1`)**: Auth token `{ uid: "u1", email: "luatgm@gmail.com", email_verified: false }` trying to read `/users` list or set `status: "active"` (denied: `email_verified` is false).
3. **Shadow Field Injection (`POST /users/u1`)**: Valid user profile plus `{ isAdmin: true, role: "superadmin" }` (denied: `hasOnly()` rejects unknown fields).
4. **Quota Reset / Future Date Bypass (`PATCH /users/u1`)**: `{ usedToday: 1, lastUsageDate: "2099-01-01", totalUsed: 1, updatedAt: SERVER_TIME }` (denied: `lastUsageDate` must equal UTC `todayUtc()` derived from `request.time`).
5. **Quota Decrement Attack (`PATCH /users/u1`)**: `{ usedToday: 0, totalUsed: 0, updatedAt: SERVER_TIME }` (denied: owner cannot decrement counters).
6. **Cross-User PII Read (`GET /users/victim`)**: Authenticated as `attacker` (not admin) (denied: PII isolated to owner or admin).
7. **Blanket User List Scrape (`LIST /users`)**: Authenticated as regular customer (denied: only `isAdmin()` can list `/users`).
8. **Locked User Session Write (`POST /users/u1/sessions/s1`)**: User `u1` whose `/users/u1.status == 'locked'` tries to create a session (denied: Master Gate requires `status == 'active'`).
9. **OwnerId Spoofing (`POST /users/u1/sessions/s1`)**: `{ id: "s1", ownerId: "u2", title: "Fake", projectName: "", projectCategory: "", createdAt: SERVER_TIME, updatedAt: SERVER_TIME }` (denied: `ownerId` must equal `request.auth.uid` and `{uid}`).
10. **ID Poisoning (`POST /users/u1/sessions/<1.5KB-or-slashes>`)**: Invalid document ID with special characters or length > 128 (denied: `isValidId()` rejects it).
11. **Value Poisoning on Update (`PATCH /users/u1/sessions/s1/messages/m1`)**: `{ stamp: "SUPER_ADMIN", updatedAt: SERVER_TIME }` or `{ content: "<150KB string>", updatedAt: SERVER_TIME }` (denied: `isValidMessage()` blocks invalid enum and oversized string).
12. **Timestamp Forgery (`POST /users/u1/standards/std1`)**: `{ ..., createdAt: "2020-01-01T00:00:00Z", updatedAt: SERVER_TIME }` (denied: `createdAt == request.time` fails).
