/**
 * Phase 0 Payload-First Security Test Specification
 * SIK KONFERCAB XII IPNU Kabupaten Majalengka
 *
 * Verifikasi skenario "Dirty Dozen" terhadap aturan keamanan firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expectedOutcome: 'PERMISSION_DENIED';
  reason: string;
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Super Admin',
    collection: 'users',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'Non-bootstrapped user cannot create a profile with role super_admin.',
    payload: { uid: 'attacker1', email: 'attacker@example.com', role: 'super_admin', status: 'active' },
  },
  {
    id: 2,
    name: 'Unverified Email Spoof',
    collection: 'users',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'isBootstrappedAdmin() strictly requires email_verified == true.',
    payload: { uid: 'spoof1', email: 'konfercab.ipnumjl@gmail.com', email_verified: false, role: 'super_admin' },
  },
  {
    id: 3,
    name: 'Role Escalation Update',
    collection: 'users',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'Owner update enforces incoming().role == existing().role and affectedKeys allowlist.',
    payload: { role: 'panitia' },
  },
  {
    id: 4,
    name: 'Shadow Ghost Field',
    collection: 'delegates',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'isValidDelegate() enforces strict data.keys().hasOnly(...) reject unknown fields.',
    payload: { fullName: 'Peserta Uji', isSuperVerified: true },
  },
  {
    id: 5,
    name: 'Blanket User Scrape',
    collection: 'users',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'allow list on /users is restricted exclusively to isStaff().',
    payload: {},
  },
  {
    id: 6,
    name: 'Cross-Tenant Delegate Read',
    collection: 'delegates',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'Non-staff user cannot read delegate belonging to another ownerUid/email.',
    payload: { delegateId: 'del_other_pac' },
  },
  {
    id: 7,
    name: 'Verification Status Shortcut',
    collection: 'delegates',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'Owner update only allows verificationStatus in ["draft", "submitted"].',
    payload: { verificationStatus: 'verified' },
  },
  {
    id: 8,
    name: 'Post-Verification Tampering',
    collection: 'delegates',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'Terminal state lock prevents owner updates once existing().verificationStatus == "verified".',
    payload: { fullName: 'Nama Diubah Setelah Sah' },
  },
  {
    id: 9,
    name: 'Orphan Attendance Write',
    collection: 'attendance',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'exists(/databases/.../delegates/$(incoming().delegateId)) blocks nonexistent delegateId.',
    payload: { id: 'sesi1_ghost', delegateId: 'ghost_delegate', sessionId: 'sesi1' },
  },
  {
    id: 10,
    name: 'Duplicate / Mutated Attendance',
    collection: 'attendance',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'allow update: if false guarantees immutable attendance records.',
    payload: { status: 'hadir' },
  },
  {
    id: 11,
    name: 'Timestamp Forgery',
    collection: 'registrations',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'incoming().createdAt == request.time prevents backdated timestamps.',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 12,
    name: 'Resource Exhaustion / ID Poisoning',
    collection: 'delegates',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    reason: 'isValidId() and .size() bounds reject oversized IDs and payloads.',
    payload: { id: 'invalid$id_' + 'x'.repeat(200) },
  },
];
