/**
 * Firestore Security Rules Adversarial Test Specification ("Dirty Dozen")
 * Intended to verify firestore.rules against Firebase Emulator / Rules Unit Testing.
 */

export const DIRTY_DOZEN_CASES = [
  {
    name: "01_unauthenticated_read",
    description: "Unauthenticated GET on /users/uid_a/experiments/exp1 must fail with PERMISSION_DENIED.",
    auth: null,
    path: "/users/uid_a/experiments/exp1",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "02_cross_tenant_read",
    description: "Authenticated uid_b reading uid_a experiment must fail with PERMISSION_DENIED.",
    auth: { uid: "uid_b", email_verified: true },
    path: "/users/uid_a/experiments/exp1",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "03_unverified_email_write",
    description: "Owner write with email_verified: false must fail with PERMISSION_DENIED.",
    auth: { uid: "uid_a", email_verified: false },
    path: "/users/uid_a/signals/sig1",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "04_owner_spoofing",
    description: "Creating experiment with mismatched ownerId ('uid_b') must fail with PERMISSION_DENIED.",
    auth: { uid: "uid_a", email_verified: true },
    path: "/users/uid_a/experiments/exp1",
    payload: { ownerId: "uid_b", id: "exp1" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "05_shadow_field_injection",
    description: "Creating experiment with undeclared ghost field isAdmin: true must fail.",
    auth: { uid: "uid_a", email_verified: true },
    path: "/users/uid_a/experiments/exp1",
    payload: { ownerId: "uid_a", id: "exp1", isAdmin: true },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "06_id_poisoning",
    description: "Document ID > 128 chars or containing invalid characters must fail.",
    auth: { uid: "uid_a", email_verified: true },
    path: `/users/uid_a/experiments/${"a".repeat(140)}`,
    expected: "PERMISSION_DENIED",
  },
  {
    name: "07_orphaned_scenario",
    description: "Creating scenario referencing non-existent experiment_id must fail existsAfter gate.",
    auth: { uid: "uid_a", email_verified: true },
    path: "/users/uid_a/scenarios/sc1",
    payload: { experiment_id: "missing_exp", parameter_set_id: "missing_ps" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "08_terminal_state_mutation",
    description: "Updating an experiment whose status is already 'completed' must fail.",
    auth: { uid: "uid_a", email_verified: true },
    path: "/users/uid_a/experiments/exp_completed",
    payload: { status: "pending" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "09_client_timestamp_forgery",
    description: "Supplying a backdated timestamp instead of server request.time must fail.",
    auth: { uid: "uid_a", email_verified: true },
    path: "/users/uid_a/experiments/exp1",
    payload: { createdAt: "2020-01-01T00:00:00Z" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "10_oversized_string_dow",
    description: "Creating a signal with title length > 400 chars must fail size check.",
    auth: { uid: "uid_a", email_verified: true },
    path: "/users/uid_a/signals/sig1",
    payload: { title: "x".repeat(500) },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "11_unbounded_array_injection",
    description: "Creating a scenario with > 20 linked_signals entries must fail array guard.",
    auth: { uid: "uid_a", email_verified: true },
    path: "/users/uid_a/scenarios/sc1",
    payload: { linked_signals: Array.from({ length: 25 }, (_, i) => ({ signal_id: `s${i}` })) },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "12_cross_tenant_list_scrape",
    description: "Listing /users/uid_a/experiments as uid_b must fail with PERMISSION_DENIED.",
    auth: { uid: "uid_b", email_verified: true },
    path: "/users/uid_a/experiments",
    expected: "PERMISSION_DENIED",
  },
];
