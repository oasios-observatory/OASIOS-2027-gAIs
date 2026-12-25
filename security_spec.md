# OASIOS Observatory Firestore Security Specification

## 1. Data Invariants
1. **Strict User Ownership**: Every workspace document under `/users/{userId}/...` belongs exclusively to `userId == request.auth.uid` with `request.auth.token.email_verified == true`.
2. **Identity Integrity**: Incoming `ownerId` must equal `request.auth.uid` on every create and update, and `id` must match the Firestore document ID (`experimentId`, `scenarioId`, etc.).
3. **Referential Integrity**:
   - `ParameterSet` cannot be created without an existing parent `Experiment` owned by the user (`existsAfter(/databases/$(database)/documents/users/$(userId)/experiments/$(incoming().experiment_id))`).
   - `Scenario` cannot be created without existing `Experiment` and `ParameterSet` in the same user workspace (`existsAfter(...)`).
   - `ValidationRecord` cannot be created without an existing `Scenario` (`existsAfter(...)`).
4. **Immutable Execution History & Temporal Integrity**:
   - `createdAt` / `updatedAt` must equal `request.time`.
   - `Experiment` created with `status == 'completed'` or `'failed'` is terminal and cannot be modified via `update`.
5. **Strict Key & Size Enforcement**:
   - All collections enforce `data.keys().hasAll(...)` and `data.keys().hasOnly(...)` inside dedicated `isValid<Entity>` helpers.
   - Every `string` and `list` has an explicit `.size()` bound.
   - `generation_method` across `Experiment`, `ParameterSet`, and `Scenario` is strictly constrained to `['speculative', 'evidence_based', 'genetic', 'multi_asi', 'controlled']`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read**: `GET /users/uid_a/experiments/exp1` with `auth == null` -> `PERMISSION_DENIED`.
2. **Cross-Tenant Read**: `GET /users/uid_a/experiments/exp1` with `auth.uid == 'uid_b'` -> `PERMISSION_DENIED`.
3. **Unverified Email Write**: `CREATE /users/uid_a/signals/sig1` with `email_verified == false` -> `PERMISSION_DENIED`.
4. **Owner Spoofing**: `CREATE /users/uid_a/experiments/exp1` with `ownerId: 'uid_b'` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: `CREATE /users/uid_a/experiments/exp1` including `isAdmin: true` -> `PERMISSION_DENIED`.
6. **ID Poisoning**: `CREATE /users/uid_a/experiments/../../../etc` or >128 char ID -> `PERMISSION_DENIED`.
7. **Orphaned Scenario Creation**: `CREATE /users/uid_a/scenarios/sc1` referencing non-existent `experiment_id` -> `PERMISSION_DENIED`.
8. **Terminal State Mutation**: `UPDATE /users/uid_a/experiments/exp1` when existing `status == 'completed'` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: `CREATE /users/uid_a/experiments/exp1` with `createdAt` != `request.time` -> `PERMISSION_DENIED`.
10. **Oversized String DoW Attack**: `CREATE /users/uid_a/signals/sig1` with 20KB `title` -> `PERMISSION_DENIED`.
11. **Unbounded Array Injection**: `CREATE /users/uid_a/scenarios/sc1` with 50 `linked_signals` items (`> 20`) -> `PERMISSION_DENIED`.
12. **Blanket Collection List**: `LIST /users/uid_a/experiments` by `auth.uid == 'uid_b'` -> `PERMISSION_DENIED`.
