# RiseUp Security Specification

## 1. Data Invariants
1. **Owner-Only Profile & PII Isolation**: `users/{userId}` stores private PII (`email`, `displayName`, `goals`, `selectedHabits`). Only the authenticated, verified owner (`request.auth.uid == userId`) can read or write it. Collection listing is forbidden.
2. **Relational Ownership for Alarms & Logs**: Every document under `users/{userId}/alarms/{alarmId}`, `users/{userId}/stats/{statId}`, and `users/{userId}/wakeLogs/{logId}` must have `userId == request.auth.uid` and require the parent `users/{userId}` document to exist on create.
3. **Immutable Outcomes**: `wakeLogs/{logId}` documents represent terminal wake-up outcomes (`success` or `missed`). Once created, they cannot be updated or deleted by clients.
4. **Strict Timestamps & Schema Keys**: All `createdAt` and `updatedAt` timestamps must match `request.time`. All documents reject unknown ("shadow") keys on create and restrict updates to explicit allowlists per action.
5. **Bounded Sizes & Format Checks**: Alarm times must match `^([01][0-9]|2[0-3]):[0-5][0-9]$`. IDs must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars. Strings and arrays carry hard length limits.
6. **Verified Accounts Only**: All writes require `request.auth.token.email_verified == true`.
7. **Partner Privacy Isolation**: Accountability partners have zero access to `/users/{userId}`, `settings`, `customHabits`, `alarms`, `wakeLogs`, or `email`. They can only read `/partnerSummaries/{ownerId}` and `/partnerSummaries/{ownerId}/days/{dateKey}` while `partnerSummaries/{ownerId}.partnerId == request.auth.uid`.
8. **Single-Use, 7-Day Expiring Invites**: `/partnerInvites/{token}` requires an unguessable 24–128 char token, forbids collection listing, enforces server-time expiry (`request.time <= existing().expiresAt`), locks out all updates once status leaves `pending`, forbids self-invites, and requires atomic batch acceptance linking `partnerSummaries/{ownerId}` and `partnerInvites/{token}` simultaneously.
9. **Mutual Instant Revocation**: Either the owner (remove partner) or the active partner (leave) can clear `partnerId`, `partnerName`, and `activeInviteToken` to `''`, immediately blocking further reads on both the summary and daily results.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Profile**: User A creates `/users/userB` with `userId: "userA"` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection on Profile**: Create profile with extra `isAdmin: true` -> `PERMISSION_DENIED`.
3. **Unverified Email Spoof**: Write profile with `email_verified: false` -> `PERMISSION_DENIED`.
4. **Blanket User List Scrape**: Authenticated user attempts `list` on `/users` -> `PERMISSION_DENIED`.
5. **Cross-User Alarm Read**: User A attempts `get` on `/users/userB/alarms/a1` -> `PERMISSION_DENIED`.
6. **Invalid Alarm Time Format**: Create alarm with `time: "25:99"` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Create alarm with 200-char ID or invalid characters (`../hack`) -> `PERMISSION_DENIED`.
8. **Client Timestamp Forgery**: Create alarm with `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
9. **Value Poisoning on Update**: Update alarm `label` to a 500-char string -> `PERMISSION_DENIED`.
10. **Immutable Field Hijack**: Update alarm to change `userId` or `createdAt` -> `PERMISSION_DENIED`.
11. **WakeLog Tampering**: Attempt to `update` or `delete` an existing `wakeLogs` entry -> `PERMISSION_DENIED`.
12. **Array Bloat / Invalid Habit**: Create alarm with `days: [0,1,2,3,4,5,6,7,8]` or `habit: "sleep"` -> `PERMISSION_DENIED`.

### Accountability Partner Adversarial Payloads
1. **Invite Enumeration**: Signed-in user runs `list` on `/partnerInvites` -> `PERMISSION_DENIED`.
2. **Expired Invite Accept**: Partner accepts invite after `request.time > expiresAt` -> `PERMISSION_DENIED`.
3. **Reused Invite Accept**: Partner accepts an invite whose status is `accepted`, `declined`, or `revoked` -> `PERMISSION_DENIED`.
4. **Self-Invite Accept**: Owner attempts to accept their own invite token -> `PERMISSION_DENIED`.
5. **Bypass Batch Accept**: Partner updates `partnerSummaries/{ownerId}` without marking the invite `accepted` in the same batch -> `PERMISSION_DENIED`.
6. **Hijack Existing Partnership**: Third user attempts to overwrite `partnerSummaries/{ownerId}.partnerId` when already linked -> `PERMISSION_DENIED`.
7. **Partner Reads Private Data**: Active partner tries `get`/`list` on `/users/{ownerId}`, `/alarms`, `/customHabits`, `/settings`, or `/wakeLogs` -> `PERMISSION_DENIED`.
8. **Partner Forges Day Result**: Active partner tries to create/update `/partnerSummaries/{ownerId}/days/2026-12-23` -> `PERMISSION_DENIED`.
9. **Unrelated User Reads Summary or Days**: Random signed-in user tries `get` on `/partnerSummaries/{ownerId}` or `list` without `partnerId == auth.uid` -> `PERMISSION_DENIED`.
10. **Revoked Partner Re-Reads**: Removed partner tries to read `/partnerSummaries/{ownerId}` or `/days` after removal -> `PERMISSION_DENIED`.
11. **Third Party Forces Leave**: Random user tries to clear someone else's `partnerId` -> `PERMISSION_DENIED`.
12. **Invalid Date Key / Result**: Owner writes `/days/not-a-date` or `result: "cheated"` -> `PERMISSION_DENIED`.

## 3. Verification Strategy
All rules are validated with `@firebase/eslint-plugin-security-rules`, audited against every payload above with `tests/partner-rules-audit.mjs`, and deployed to Firestore. Full Firebase Emulator unit tests require Java/local emulator tooling.

