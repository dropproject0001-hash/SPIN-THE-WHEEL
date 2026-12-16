# Security Specification — Malacañang Vices Purchase Rewards

## 1. Core Data Invariants
1. **Verified Identity Gate**: Every database read/write requires an authenticated user with `request.auth.token.email_verified == true` and an active role record (or bootstrapped Super Admin email).
2. **No Self-Privilege Escalation**: A newly authenticated user can only initialize their own `/users/{uid}` document with `role == 'viewer'` (except the bootstrapped Super Admin email). Only Super Admins can promote or deactivate users.
3. **Referential & Author Integrity**: Purchases require an existing `customerId` and `campaignId`, and `registeredBy` must match `request.auth.uid`. Audit logs require `actorUid == request.auth.uid`.
4. **Verification Authority**: Staff can encode purchases only in `verificationStatus == 'pending'`. Only Admins/Super Admins can mark purchases `verified`, `rejected`, `refunded`, or `cancelled`, or issue/revoke bonus slots.
5. **Temporal Integrity**: All `createdAt`, `updatedAt`, `executedAt`, `selectedAt`, and `lastCalculatedAt` fields must equal `request.time` (Firestore `serverTimestamp()`).
6. **Terminal Draw & Audit Immutability**: `draw_sessions`, `draw_entry_snapshots`, `draw_winners`, and `audit_logs` forbid all client updates (`allow update: if false`), and completed campaigns cannot alter rules or prizes.
7. **PII Isolation**: Customer phone numbers and emails in `/customers` and operator emails in `/users` are inaccessible to unauthenticated requests and restricted by role.

## 2. Adversarial Test Payloads ("Dirty Dozen")
1. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to create a customer -> `PERMISSION_DENIED`.
2. **Self-Admin Promotion**: Viewer attempts to create `/users/{uid}` with `role: 'super_admin'` -> `PERMISSION_DENIED`.
3. **Role Escalation Update**: Staff user updates their own `/users/{uid}` `role` to `'admin'` -> `PERMISSION_DENIED`.
4. **Staff Self-Verification**: Staff creates a purchase with `verificationStatus: 'verified'` -> `PERMISSION_DENIED`.
5. **Orphan Purchase Injection**: Admin creates a purchase referencing a non-existent `customerId` -> `PERMISSION_DENIED`.
6. **Identity Spoofing on Audit Log**: Admin creates an `audit_logs` entry with `actorUid: 'other_uid'` -> `PERMISSION_DENIED`.
7. **Client Timestamp Tampering**: Admin creates a purchase with a forged backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
8. **Shadow Field Injection**: Admin updates a customer adding an undeclared `vipOverride: true` field -> `PERMISSION_DENIED`.
9. **Completed Draw Mutation**: Super Admin attempts to update `customerId` on `/draw_winners/{winnerId}` -> `PERMISSION_DENIED`.
10. **Audit Log Deletion**: Super Admin attempts to delete a production (`isDemo: false`) audit log -> `PERMISSION_DENIED`.
11. **Path ID Poisoning**: User attempts to write to `/customers/` with an invalid 200-char or special-char document ID -> `PERMISSION_DENIED`.
12. **PII List Scraping**: Staff user attempts `list` on `/users` to enumerate operator emails -> `PERMISSION_DENIED`.
