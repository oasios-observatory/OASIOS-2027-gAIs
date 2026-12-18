/**
 * Firestore Security Rules Adversarial Test Specification & Emulator Suite ("Dirty Dozen")
 * Run against the Firestore Emulator via:
 *   npm run test:rules
 * (Requires Java 11+/21+ and firebase-tools installed locally.)
 */

import fs from "node:fs";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";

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
] as const;

const emulatorRunning = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

function validExperimentPayload(id: string, ownerId: string, status: "pending" | "completed" = "pending") {
  return {
    id,
    ownerId,
    name: "Emulator Rule Check",
    description: "Valid experiment document used by rules unit tests.",
    generation_method: "speculative",
    status,
    random_seed: 42,
    created_at: "2026-12-18T00:00:00.000Z",
    completed_at: status === "completed" ? "2026-12-18T00:05:00.000Z" : "",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

if (emulatorRunning) {
  let testEnv: RulesTestEnvironment;

  before(async () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf-8");
    const [host, rawPort] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080").split(":");
    testEnv = await initializeTestEnvironment({
      projectId: "oasios-rules-test",
      firestore: {
        rules,
        host: host || "127.0.0.1",
        port: Number(rawPort) || 8080,
      },
    });
  });

  after(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  test("00_verified_owner_create_and_read_experiment", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    const ref = doc(db, "users", "uid_a", "experiments", "exp_ok");
    await assertSucceeds(setDoc(ref, validExperimentPayload("exp_ok", "uid_a")));
    await assertSucceeds(getDoc(ref));
  });

  test("01_unauthenticated_read", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", "uid_a", "experiments", "exp1"), {
        ...validExperimentPayload("exp1", "uid_a"),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, "users", "uid_a", "experiments", "exp1")));
  });

  test("02_cross_tenant_read", async () => {
    const db = testEnv
      .authenticatedContext("uid_b", { email_verified: true })
      .firestore();
    await assertFails(getDoc(doc(db, "users", "uid_a", "experiments", "exp1")));
  });

  test("03_unverified_email_write", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: false })
      .firestore();
    await assertFails(setDoc(doc(db, "users", "uid_a", "signals", "sig1"), { ownerId: "uid_a" }));
  });

  test("04_owner_spoofing", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(
        doc(db, "users", "uid_a", "experiments", "exp1"),
        validExperimentPayload("exp1", "uid_b")
      )
    );
  });

  test("05_shadow_field_injection", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "experiments", "exp1"), {
        ...validExperimentPayload("exp1", "uid_a"),
        isAdmin: true,
      })
    );
  });

  test("06_id_poisoning", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    const badId = "a".repeat(140);
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "experiments", badId), validExperimentPayload(badId, "uid_a"))
    );
  });

  test("07_orphaned_scenario", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "scenarios", "sc1"), {
        id: "sc1",
        ownerId: "uid_a",
        experiment_id: "missing_exp",
        parameter_set_id: "missing_ps",
      })
    );
  });

  test("08_terminal_state_mutation", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", "uid_a", "experiments", "exp_completed"), {
        ...validExperimentPayload("exp_completed", "uid_a", "completed"),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    });
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      updateDoc(doc(db, "users", "uid_a", "experiments", "exp_completed"), {
        status: "pending",
        completed_at: "",
        updatedAt: serverTimestamp(),
      })
    );
  });

  test("09_client_timestamp_forgery", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "experiments", "exp1"), {
        ...validExperimentPayload("exp1", "uid_a"),
        createdAt: "2020-01-01T00:00:00Z",
      })
    );
  });

  test("10_oversized_string_dow", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "signals", "sig1"), {
        id: "sig1",
        ownerId: "uid_a",
        title: "x".repeat(500),
      })
    );
  });

  test("11_unbounded_array_injection", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "scenarios", "sc1"), {
        id: "sc1",
        ownerId: "uid_a",
        linked_signals: Array.from({ length: 25 }, (_, i) => ({ signal_id: `s${i}` })),
      })
    );
  });

  test("12_cross_tenant_list_scrape", async () => {
    const db = testEnv
      .authenticatedContext("uid_b", { email_verified: true })
      .firestore();
    await assertFails(getDocs(collection(db, "users", "uid_a", "experiments")));
  });
}
