# BriefReady Security Specification & Data Invariants

## 1. Data Invariants
1. **User Profile Isolation**: A user document at `/users/{userId}` can only be created, read, or updated by the verified authenticated user whose `request.auth.uid == userId`, with `role` fixed to `'freelancer'`.
2. **Project Ownership**: Every `/projects/{projectId}` document must have `ownerId == request.auth.uid`, immutable `ownerId` and `createdAt`, and server-enforced timestamps (`request.time`).
3. **Subcollection Master Gate**: Tasks, feedback items, scope versions, and activity records under `/projects/{projectId}/...` must verify parent project existence and ownership via `get(/databases/$(database)/documents/projects/$(projectId)).data.ownerId == request.auth.uid`.
4. **Immutable Audit & Scope History**: `/projects/{projectId}/scopeVersions/{versionId}` and `/projects/{projectId}/activity/{activityId}` are append-only (`allow update, delete: if false`).
5. **Terminal State Locking**: Once a project reaches `status == 'Completed'`, no further mutations are permitted. Once a feedback item reaches a resolved approval state (`'Approved In-Scope'`, `'Approved Scope Change'`, `'Declined'`), its decision cannot be silently overwritten.
6. **Passcode-Gated Client Feedback Portal**: `/feedbackPortals/{portalId}` never stores the portal passcode (`accessCode`). The secret passcode lives exclusively in `/feedbackPortals/{portalId}/secrets/config`, readable only by the project owner. External client submissions at `/feedbackPortals/{portalId}/submissions/{submissionId}` must match the secret `accessCode` via server-side `get()` verification and cannot overwrite or list other submissions.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Project Create**: Creating `/projects/p1` with `ownerId: "other-user-uid"` instead of `request.auth.uid`.
2. **Privilege Escalation on User Create**: Creating `/users/{uid}` with `role: "admin"` instead of `"freelancer"`.
3. **Unverified Email Write**: Attempting any write when `request.auth.token.email_verified == false`.
4. **Shadow Field Injection on Update**: Updating `/projects/p1` with an extra unlisted key `{ isVerified: true }`.
5. **Orphaned Task Creation**: Creating `/projects/nonexistent/tasks/t1` referencing a project that does not exist or belongs to another user.
6. **ID Poisoning**: Creating `/projects/../../etc/passwd` or a 500-character ID violating `^[a-zA-Z0-9_\-]+$`.
7. **Timestamp Forgery**: Creating a project with `createdAt` set to a client-chosen past date instead of `request.time`.
8. **Scope History Tampering**: Calling `updateDoc` or `deleteDoc` on `/projects/p1/scopeVersions/v1`.
9. **Terminal Project Mutation**: Updating `title` or `budgetSummary` after project `status` is `'Completed'`.
10. **Blanket List Scraping**: Querying `/projects` without `where('ownerId', '==', uid)` or listing `/feedbackPortals` as another user.
11. **Portal Secret Exfiltration**: Reading `/feedbackPortals/{portalId}/secrets/config` as a non-owner or anonymous client.
12. **Unauthorized Client Submission**: Writing to `/feedbackPortals/{portalId}/submissions/s1` with an invalid or missing `accessCode`.
