# RouteGuard Ops — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default-Deny Catch-All**: Every document path not explicitly matched under `/databases/{database}/documents` rejects all reads and writes.
2. **Verified Identity & Zero Client-Claim Trust**: All application reads/writes require `request.auth != null && request.auth.token.email_verified == true`. Admin status is strictly derived from the bootstrapped verified admin email (`davey.king254@gmail.com`) or a trusted `/admins/{uid}` document—never from client-submitted role fields.
3. **PII Isolation & Query Enforcement**: `/users/{userId}` and `/verificationRuns/{runId}` store user emails and must only be fetched (`get`) or queried (`list`) by their `ownerId`/`uid` or a verified Admin.
4. **Admin-Only Policy Mutation**: `/suppliers/{supplierId}`, `/ruleConfigs/{configId}`, and `/admins/{userId}` can only be created, updated, or deleted by verified Admins.
5. **Immutable Audit Trail & Terminal State Locking**: Decision logs under `/verificationRuns/{runId}/decisionLogs/{logId}` require parent run ownership or Admin role via `get()`, enforce `actorUid == request.auth.uid` and `createdAt == request.time`, and disallow updates or deletes. Non-admin operators cannot overwrite a `VERIFIED` run once finalized.
6. **Strict Schema & Size Bounds**: Every create and update invokes a standalone `isValid[Entity]()` blueprint checking required keys, `hasOnly` allowed keys, data types, bounded list lengths, ID regex `^[a-zA-Z0-9_\-]+$`, and server timestamps (`request.time`).

## 2. The "Dirty Dozen" Adversarial Test Payloads (Expected: `PERMISSION_DENIED`)
1. **Unverified Email Spoofing**: Authenticated token with `email: "davey.king254@gmail.com"` and `email_verified: false` attempts to write `/ruleConfigs/active`.
2. **Self-Privilege Escalation on Signup**: Non-admin user creates `/users/{uid}` with `role: "ADMIN"`.
3. **Self-Privilege Escalation on Profile Update**: Existing `OPERATOR` updates `/users/{uid}` affecting `["role", "updatedAt"]`.
4. **Shadow / Ghost Field Injection**: User creates `/verificationRuns/{runId}` adding unexpected key `bypassHitl: true`.
5. **Identity Spoofing on Run Creation**: Operator A creates `/verificationRuns/RG-999` setting `ownerId: "operator-b-uid"`.
6. **Cross-Tenant PII List Scraping**: Operator A runs `collection('verificationRuns')` without scoping `ownerId == uid` (or attempts `get` on Operator B's run).
7. **Unauthorized Supplier Tariff Tampering**: Non-admin `OPERATOR` updates `/suppliers/SUP_MARA_RIVER` with `rateUsd: 1`.
8. **Unauthorized Rule Threshold Tampering**: Non-admin `OPERATOR` sets `/ruleConfigs/active` with `criticalWeight: 1`.
9. **Terminal State Overwrite**: Non-admin owner attempts to update a `VERIFIED` document in `/verificationRuns/{runId}` back to `DRAFT`.
10. **Path ID Poisoning**: Caller attempts to create `/suppliers/../../bad id!!` or a 500-character ID.
11. **Client Timestamp Forgery**: Caller passes backdated `createdAt` or `updatedAt` instead of `request.time`.
12. **Audit Log Tampering / Orphaned Decision Log**: User attempts `update` or `delete` on `/verificationRuns/{runId}/decisionLogs/{logId}`, or `create` for a non-existent `runId`.
