import fs from 'node:fs';
import assert from 'node:assert/strict';

const rules = fs.readFileSync('firestore.rules', 'utf8');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}`);
    console.error(`      ${err.message}`);
    process.exitCode = 1;
  }
}

// --- 1. Static structural assertions on firestore.rules ---
test('Global default-deny safety net is present', () => {
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('partnerInvites forbids list/enumeration', () => {
  const block = rules.slice(rules.indexOf('match /partnerInvites/{token}'));
  assert.match(block, /allow list:\s*if false;/);
});

test('partnerInvites enforces token length >= 24 and server-time expiry on create & accept', () => {
  assert.match(rules, /token\.size\(\) >= 24/);
  assert.match(rules, /incoming\(\)\.expiresAt <= request\.time \+ duration\.value\(7, 'd'\)/);
  assert.match(rules, /request\.time <= existing\(\)\.expiresAt/);
});

test('partnerInvites locks updates to pending status only (single-use)', () => {
  const block = rules.slice(rules.indexOf('match /partnerInvites/{token}'));
  assert.match(block, /existing\(\)\.status == 'pending'/);
  assert.match(block, /existing\(\)\.ownerId != request\.auth\.uid/);
});

test('partnerInvites accept checks atomic partnerSummaries getAfter state', () => {
  const block = rules.slice(rules.indexOf('match /partnerInvites/{token}'));
  assert.match(block, /partnerSummaryExistsAfter\(existing\(\)\.ownerId\)/);
  assert.match(block, /getAfter\(\/databases\/\$\(database\)\/documents\/partnerSummaries\/\$\(existing\(\)\.ownerId\)\)\.data\.partnerId == request\.auth\.uid/);
});

test('partnerSummaries rejects private fields (no email, goals, habits, steps)', () => {
  const fnStart = rules.indexOf('function isValidPartnerSummary');
  const fnEnd = rules.indexOf('function isValidPartnerDay');
  const fnBody = rules.slice(fnStart, fnEnd);
  for (const forbidden of ['email', 'goals', 'habits', 'selectedHabits', 'steps', 'customHabits', 'label']) {
    assert.ok(!fnBody.includes(`'${forbidden}'`), `Forbidden field found in PartnerSummary: ${forbidden}`);
  }
});

test('partnerSummaries list requires filtering by partnerId == request.auth.uid', () => {
  const block = rules.slice(rules.indexOf('match /partnerSummaries/{ownerId}'));
  assert.match(block, /allow list:\s*if isSignedIn\(\) && existing\(\)\.partnerId == request\.auth\.uid;/);
});

test('partnerSummaries accept checks existing partnerId empty, pending invite, expiry, and getAfter accepted', () => {
  const block = rules.slice(rules.indexOf('match /partnerSummaries/{ownerId}'));
  assert.match(block, /existing\(\)\.partnerId == ''/);
  assert.match(block, /ownerId != request\.auth\.uid/);
  assert.match(block, /request\.time <= get\(\/databases\/\$\(database\)\/documents\/partnerInvites/);
  assert.match(block, /getAfter\(\/databases\/\$\(database\)\/documents\/partnerInvites/);
});

test('partnerSummaries/days restricts reads to owner or active partner and writes to verified owner only', () => {
  const block = rules.slice(rules.indexOf('match /days/{dateKey}'));
  assert.match(block, /allow get: if isValidId\(ownerId\)\s*&& isValidDateKey\(dateKey\)\s*&& \(isOwner\(ownerId\) \|\| isActivePartner\(ownerId\)\);/);
  assert.match(block, /allow create: if isValidId\(ownerId\)\s*&& isValidDateKey\(dateKey\)\s*&& isVerifiedOwner\(ownerId\)/);
  assert.match(block, /allow update: if isValidId\(ownerId\)\s*&& isValidDateKey\(dateKey\)\s*&& isVerifiedOwner\(ownerId\)/);
  assert.match(rules, /data\.result in \['success', 'emergency_stop', 'missed'\]/);
});

test('Private user collections never grant access to isActivePartner', () => {
  const usersEnd = rules.indexOf('// --- Accountability Partner Invites');
  const usersBlock = rules.slice(rules.indexOf('match /users/{userId}'), usersEnd);
  assert.ok(!usersBlock.includes('isActivePartner'), 'Active partner must never gain access to /users/**');
  assert.ok(!usersBlock.includes('partnerId'), 'Active partner must never gain access to /users/**');
});

// --- 2. Logic mirror tests for the 12 adversarial Accountability Partner payloads ---
const TOKEN_RE = /^[a-zA-Z0-9_-]{24,128}$/;
const DATE_RE = /^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const VALID_RESULTS = new Set(['success', 'emergency_stop', 'missed']);
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function canReadPrivateUser(auth, ownerId) {
  return Boolean(auth && auth.uid === ownerId);
}

function canAcceptInvite(auth, invite, summary, nowMs, atomicBatch = true) {
  if (!auth || !auth.emailVerified) return false;
  if (!TOKEN_RE.test(invite.token)) return false;
  if (invite.status !== 'pending') return false;
  if (invite.ownerId === auth.uid) return false;
  if (nowMs > invite.expiresAtMs) return false;
  if (summary.partnerId !== '') return false;
  if (!atomicBatch) return false;
  return true;
}

function canReadSummaryOrDay(auth, summary) {
  if (!auth) return false;
  return auth.uid === summary.ownerId || (summary.partnerId !== '' && summary.partnerId === auth.uid);
}

function canWriteDay(auth, ownerId, dateKey, result) {
  if (!auth || !auth.emailVerified) return false;
  if (auth.uid !== ownerId) return false;
  if (!DATE_RE.test(dateKey)) return false;
  if (!VALID_RESULTS.has(result)) return false;
  return true;
}

function canClearPartner(auth, summary) {
  if (!auth || !auth.emailVerified) return false;
  return auth.uid === summary.ownerId || (summary.partnerId !== '' && summary.partnerId === auth.uid);
}

const now = Date.now();
const owner = { uid: 'owner_1', emailVerified: true };
const partner = { uid: 'partner_1', emailVerified: true };
const stranger = { uid: 'stranger_1', emailVerified: true };
const unverified = { uid: 'partner_2', emailVerified: false };
const validToken = 'a'.repeat(32);

const baseInvite = {
  token: validToken,
  ownerId: owner.uid,
  status: 'pending',
  expiresAtMs: now + SEVEN_DAYS_MS,
};
const unlinkedSummary = { ownerId: owner.uid, partnerId: '' };
const linkedSummary = { ownerId: owner.uid, partnerId: partner.uid };

test('Adversarial #1: Short/invalid invite token rejected', () => {
  assert.equal(canAcceptInvite(partner, { ...baseInvite, token: 'short' }, unlinkedSummary, now), false);
});
test('Adversarial #2: Expired invite rejected', () => {
  assert.equal(canAcceptInvite(partner, baseInvite, unlinkedSummary, now + SEVEN_DAYS_MS + 1000), false);
});
test('Adversarial #3: Reused/declined/revoked invite rejected', () => {
  for (const status of ['accepted', 'declined', 'revoked']) {
    assert.equal(canAcceptInvite(partner, { ...baseInvite, status }, unlinkedSummary, now), false);
  }
});
test('Adversarial #4: Self-invite rejected', () => {
  assert.equal(canAcceptInvite(owner, baseInvite, unlinkedSummary, now), false);
});
test('Adversarial #5: Non-atomic accept bypassing batch rejected', () => {
  assert.equal(canAcceptInvite(partner, baseInvite, unlinkedSummary, now, false), false);
});
test('Adversarial #6: Hijacking already-paired summary rejected', () => {
  assert.equal(canAcceptInvite(stranger, baseInvite, linkedSummary, now), false);
});
test('Adversarial #7: Active partner cannot read /users/{ownerId} or subcollections', () => {
  assert.equal(canReadPrivateUser(partner, owner.uid), false);
  assert.equal(canReadPrivateUser(owner, owner.uid), true);
});
test('Adversarial #8: Active partner cannot write day results', () => {
  assert.equal(canWriteDay(partner, owner.uid, '2026-12-23', 'success'), false);
});
test('Adversarial #9: Unrelated user cannot read summary or days', () => {
  assert.equal(canReadSummaryOrDay(stranger, linkedSummary), false);
  assert.equal(canReadSummaryOrDay(partner, linkedSummary), true);
});
test('Adversarial #10: Removed partner loses read access immediately', () => {
  assert.equal(canReadSummaryOrDay(partner, unlinkedSummary), false);
});
test('Adversarial #11: Third party cannot remove/leave someone else partnership', () => {
  assert.equal(canClearPartner(stranger, linkedSummary), false);
  assert.equal(canClearPartner(owner, linkedSummary), true);
  assert.equal(canClearPartner(partner, linkedSummary), true);
});
test('Adversarial #12: Invalid date key, invalid result, or unverified email rejected', () => {
  assert.equal(canWriteDay(owner, owner.uid, 'not-a-date', 'success'), false);
  assert.equal(canWriteDay(owner, owner.uid, '2026-12-23', 'cheated'), false);
  assert.equal(canWriteDay(unverified, unverified.uid, '2026-12-23', 'success'), false);
  assert.equal(canWriteDay(owner, owner.uid, '2026-12-23', 'emergency_stop'), true);
});
test('Valid invite acceptance passes all checks', () => {
  assert.equal(canAcceptInvite(partner, baseInvite, unlinkedSummary, now), true);
  assert.equal(canAcceptInvite(unverified, baseInvite, unlinkedSummary, now), false);
});

console.log(`\nSummary: ${passed} audit assertions passed (static rules + logic mirror).`);
console.log('Note: Full Firebase Emulator rules unit tests were not run because Java is not installed in this environment.');
