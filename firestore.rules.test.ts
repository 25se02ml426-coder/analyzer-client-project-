/**
 * Dirty Dozen Security Payload Verification Suite for BriefReady Firestore Rules.
 * Documents and validates all 12 adversarial payloads expected to return PERMISSION_DENIED.
 */

export interface AdversarialTestCase {
  id: string;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedRule: string;
}

export const DIRTY_DOZEN_PAYLOADS: AdversarialTestCase[] = [
  {
    id: 'DD-01',
    name: 'Identity Spoofing on Project Create',
    path: '/projects/proj_spoof_01',
    operation: 'create',
    payload: {
      ownerId: 'victim_uid_999',
      title: 'Hijacked Project',
      clientName: 'Client A',
      sourceChannel: 'Email',
      status: 'Draft',
      originalRequest: 'Build a store',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'isValidProject(incoming()) enforces incoming().ownerId == request.auth.uid',
  },
  {
    id: 'DD-02',
    name: 'Self-Assigned Role Escalation',
    path: '/users/attacker_uid',
    operation: 'create',
    payload: {
      uid: 'attacker_uid',
      displayName: 'Attacker',
      email: 'attacker@example.com',
      role: 'admin',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'isValidUserProfile(incoming()) enforces role == "freelancer"',
  },
  {
    id: 'DD-03',
    name: 'Unverified Email Write Bypass',
    path: '/projects/proj_unverified',
    operation: 'create',
    payload: { ownerId: 'unverified_uid', title: 'Test' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'isVerifiedUser() mandates request.auth.token.email_verified == true',
  },
  {
    id: 'DD-04',
    name: 'Shadow Field Injection on Project Update',
    path: '/projects/proj_01',
    operation: 'update',
    payload: {
      title: 'Updated Title',
      isVerified: true,
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'affectedKeys().hasOnly(...) blocks shadow keys during update',
  },
  {
    id: 'DD-05',
    name: 'Orphaned Task Injection Across Tenants',
    path: '/projects/other_owner_proj/tasks/task_01',
    operation: 'create',
    payload: {
      ownerId: 'attacker_uid',
      projectId: 'other_owner_proj',
      title: 'Malicious task',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'ownsProject(projectId) via get() verifies parent ownerId == request.auth.uid',
  },
  {
    id: 'DD-06',
    name: 'Path Variable ID Poisoning',
    path: '/projects/invalid..id..with$chars',
    operation: 'create',
    payload: { title: 'Poisoned ID' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'isValidId(projectId) enforces ^[a-zA-Z0-9_\\-]+$ and size <= 128',
  },
  {
    id: 'DD-07',
    name: 'Timestamp Backdating Forgery',
    path: '/projects/proj_backdate',
    operation: 'create',
    payload: {
      ownerId: 'user_01',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 'DD-08',
    name: 'Immutable Scope Version Tampering',
    path: '/projects/proj_01/scopeVersions/v1',
    operation: 'update',
    payload: { changeSummary: 'Rewritten history' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'scopeVersions allow update, delete: if false',
  },
  {
    id: 'DD-09',
    name: 'Terminal Completed Project Mutation',
    path: '/projects/completed_proj',
    operation: 'update',
    payload: { title: 'Post-completion edit' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'existing().status != "Completed" blocks updates to completed projects',
  },
  {
    id: 'DD-10',
    name: 'Unscoped Collection Scraping',
    path: '/projects',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'allow list: if isVerifiedUser() && resource.data.ownerId == request.auth.uid',
  },
  {
    id: 'DD-11',
    name: 'Portal Passcode Exfiltration',
    path: '/feedbackPortals/portal_01/secrets/config',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'secrets/config allow read: if isVerifiedUser() && existing().ownerId == request.auth.uid',
  },
  {
    id: 'DD-12',
    name: 'Unauthorized Client Portal Submission Without Valid Access Code',
    path: '/feedbackPortals/portal_01/submissions/sub_01',
    operation: 'create',
    payload: {
      portalId: 'portal_01',
      projectId: 'proj_01',
      accessCode: 'WRONG1',
      clientLabel: 'Client',
      rawFeedback: 'Change everything',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedRule: 'get(.../secrets/config).data.accessCode == incoming().accessCode',
  },
];
