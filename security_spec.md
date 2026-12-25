# AurumRoad Firestore Security Specification

## Data Invariants
1. **Owner-Isolated Profiles & Bookmarks**: Only the authenticated owner (`request.auth.uid == userId`) can read or write `/users/{userId}` and `/users/{userId}/expeditionRefs/{expeditionId}`.
2. **Stealth 2-Role Room Architecture (Master vs Normal Scout)**:
   - **Normal Scout (`scout` role)**: Inside a shared expedition room `/expeditions/{expeditionId}`, Scouts can create, update, or delete ONLY their own `zones`, `portals`, and `huntLogs` where `createdBy == request.auth.uid` (and portals must connect two zones owned by that Scout). Scouts can read their own maps PLUS any maps/portals where Master explicitly added the Scout's UID to `sharedWithUids` (for Master-controlled `+0..+10` small-merge reveals). Scouts cannot list the member roster, cannot modify `sharedWithUids` or `revealLimit`, and never see Master indicators or other Scouts' private groups.
   - **Master (`owner` role / verified app master)**: Stealthily oversees ALL rooms in the system and ALL Scouts' Jump Groups (`zones`, `portals`, `huntLogs`, `members`), sees live Scout locations/paths and Team Path Convergence predictions, and grants `+0..+10` controlled small-merge reveals per Scout via `sharedWithUids` and `revealLimit`.
3. **No Self-Privilege Escalation**: Joining an `isJoinable` expedition forces `role == 'scout'` unless the joiner is already the expedition `ownerId` or verified app master. Only Master can list `members` or update `revealLimit`; Scouts can only update their own lightweight presence fields (`lastSeenMs`, `activeZoneName`, `mappedCount`).
4. **Immutable Audit Fields & Server Timestamps**: `createdAt`, `updatedAt`, `joinedAt` must equal `request.time`. `ownerId`, `createdBy`, and `createdAt` cannot be modified on update.
5. **Strict Key, Array & Size Bounds**: Every write validates exact allowed keys (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update), enforces bounded array checks (`sharedWithUids.size() <= 20`), and enforces string length and enum bounds matching `firebase-blueprint.json`.

## Dirty Dozen + RBAC Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read or write on `/expeditions/{id}/zones/{zoneId}`.
2. Unverified email user attempting to create an expedition or zone.
3. User A reading User B's `/users/{userB}` PII document (`email`).
4. Non-master User A listing `/expeditions` without `where('ownerId', '==', uid)` filter.
5. Shadow field injection (`isAdmin: true`) when creating a zone, member, or expedition.
6. Joining a non-joinable (`isJoinable: false`) expedition as a non-member.
7. Self-joining an expedition with `role: 'owner'` or non-zero `revealLimit` instead of `role: 'scout'`.
8. Scout A listing or reading Scout B's private `/zones` or `/portals` when Scout A is neither `createdBy` nor in `sharedWithUids`.
9. Scout A updating, moving, or deleting Scout B's zone (even if revealed via `sharedWithUids`) or modifying `sharedWithUids` / `revealLimit`.
10. Scout A changing `createdBy` to Scout B's UID on update, or forging `createdAt`/`updatedAt` != `request.time`.
11. Scout A listing `/expeditions/{id}/members`.
12. Modifying an immutable `huntLogs` entry after creation.
