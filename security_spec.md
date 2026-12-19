# INSIDEX Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: `/users/{userId}` contains PII (`email`, `displayName`, `photoURL`) and can only be read or written by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. **Exploration Ownership**: Every document in `/users/{userId}/explorations/{explorationId}` must have `data.userId == userId` and `request.auth.uid == userId`. Parent user path ownership is enforced directly on `get`, `list`, `create`, `update`, and `delete`.
3. **Strict Schema Keys**: All creates enforce `hasAll` and `hasOnly` to block shadow fields. Updates enforce `affectedKeys().hasOnly(...)` and preserve immutable fields (`id`, `userId`, `createdAt`).
4. **Path ID & Payload Size Bounds**: All path IDs (`userId`, `explorationId`) match `^[a-zA-Z0-9_\-]+$` and `.size() <= 128`. All strings enforce explicit `.size()` ceilings (`thumbnailDataUrl <= 150000` bytes).
5. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update; `createdAt` immutable on update.

## 2. The Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read of `/users/userA`.
2. Unauthenticated list of `/users/userA/explorations`.
3. Cross-user read: `userB` reading `/users/userA/explorations/exp1`.
4. Cross-user write: `userB` creating `/users/userA/explorations/exp1`.
5. Identity spoofing: `userA` creating `/users/userA/explorations/exp1` with `userId: "userB"`.
6. Unverified email write: user with `email_verified: false` creating a profile or exploration.
7. Shadow field injection: `userA` creating exploration with extra key `isAdmin: true`.
8. Path ID poisoning: `userA` writing `/users/userA/explorations/bad$id!with/slashes`.
9. Denial-of-Wallet oversized payload: `userA` writing `objectName` with > 200 chars or `thumbnailDataUrl` > 150,000 chars.
10. Timestamp forgery: `userA` setting `createdAt` to a client-chosen past timestamp instead of `request.time`.
11. Immutable field mutation: `userA` updating `createdAt` or `userId` on an existing exploration.
12. Wrong data type: `userA` setting `confidence: "certain"` (not in `['high', 'medium', 'low']`) or `imageQuality: "not-a-map"`.
