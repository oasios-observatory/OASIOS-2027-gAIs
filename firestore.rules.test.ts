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

function validScorecardPayload(
  id: string,
  ownerId: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    id,
    ownerId,
    question: "Will a benchmark frontier model exceed 90% on ARC-AGI before 2028?",
    domain: "technical",
    issued_date: "2026-12-01",
    target_date: "2027-12-31",
    forecast_prob: 0.42,
    status: "open",
    resolution_note: "",
    entered_at: "2026-12-01T12:00:00.000Z",
    forecast_origin: "prospective",
    evidence_ref: "https://example.org/evidence/arc-agi",
    brier_score: null,
    created_at: "2026-12-01T12:00:00.000Z",
    updated_at: "2026-12-01T12:00:00.000Z",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function validObservationPayload(
  id: string,
  ownerId: string,
  overrides: Record<string, unknown> = {}
) {
  return {
    id,
    ownerId,
    indicator_id: "ind_compute_elasticity",
    observed_date: "2026-12-01",
    value: 17.4,
    unit: "log10 FLOP / USD-yr",
    source_name: "Epoch AI Registry",
    source_url: "https://epoch.ai/data",
    note: "Verified external empirical observation.",
    data_origin: "verified_external",
    created_at: "2026-12-01T12:00:00.000Z",
    createdAt: serverTimestamp(),
    ...overrides,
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

  test("13_scorecard_accepts_new_fields_on_create", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    const ref = doc(db, "users", "uid_a", "scorecards", "sc_new_fields");
    await assertSucceeds(setDoc(ref, validScorecardPayload("sc_new_fields", "uid_a")));
    await assertSucceeds(getDoc(ref));
  });

  test("14_scorecard_rejects_unknown_key_on_create", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(
        doc(db, "users", "uid_a", "scorecards", "sc_unknown"),
        validScorecardPayload("sc_unknown", "uid_a", { unexpectedField: "nope" })
      )
    );
  });

  test("15_scorecard_rejects_invalid_forecast_origin", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(
        doc(db, "users", "uid_a", "scorecards", "sc_bad_origin"),
        validScorecardPayload("sc_bad_origin", "uid_a", { forecast_origin: "speculated" })
      )
    );
  });

  test("16_scorecard_freezes_forecast_fields_and_allows_resolution_updates", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    const ref = doc(db, "users", "uid_a", "scorecards", "sc_update");
    await assertSucceeds(setDoc(ref, validScorecardPayload("sc_update", "uid_a")));

    await assertFails(
      updateDoc(ref, {
        forecast_prob: 0.75,
        updated_at: "2026-12-02T00:00:00.000Z",
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(ref, {
        forecast_origin: "retrospective",
        updated_at: "2026-12-02T00:00:00.000Z",
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(ref, {
        entered_at: "2026-12-02T00:00:00.000Z",
        updated_at: "2026-12-02T00:00:00.000Z",
        updatedAt: serverTimestamp(),
      })
    );

    await assertSucceeds(
      updateDoc(ref, {
        status: "resolved_yes",
        resolution_note: "Threshold met on official evaluation.",
        brier_score: 0.3364,
        updated_at: "2026-12-03T00:00:00.000Z",
        updatedAt: serverTimestamp(),
      })
    );
  });

  test("17_scorecard_rejects_client_createdAt_not_equal_request_time", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(
        doc(db, "users", "uid_a", "scorecards", "sc_bad_ts"),
        validScorecardPayload("sc_bad_ts", "uid_a", {
          createdAt: new Date("2020-01-01T00:00:00.000Z"),
        })
      )
    );
  });

  test("18_observation_accepts_valid_data_origin_and_round_trips", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    const verifiedRef = doc(db, "users", "uid_a", "empiricalObservations", "obs_verified");
    const seedRef = doc(db, "users", "uid_a", "empiricalObservations", "obs_seed");
    const legacyRef = doc(db, "users", "uid_a", "empiricalObservations", "obs_legacy");

    await assertSucceeds(
      setDoc(verifiedRef, validObservationPayload("obs_verified", "uid_a", { data_origin: "verified_external" }))
    );
    await assertSucceeds(
      setDoc(seedRef, validObservationPayload("obs_seed", "uid_a", { data_origin: "illustrative_seed" }))
    );

    const legacyPayload = validObservationPayload("obs_legacy", "uid_a") as Record<string, unknown>;
    delete legacyPayload.data_origin;
    await assertSucceeds(setDoc(legacyRef, legacyPayload));

    const verifiedSnap = await assertSucceeds(getDoc(verifiedRef));
    const seedSnap = await assertSucceeds(getDoc(seedRef));
    if (verifiedSnap.data()?.data_origin !== "verified_external") {
      throw new Error("Expected verified_external data_origin to round-trip.");
    }
    if (seedSnap.data()?.data_origin !== "illustrative_seed") {
      throw new Error("Expected illustrative_seed data_origin to round-trip.");
    }
  });

  test("19_observation_rejects_invalid_data_origin", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(
        doc(db, "users", "uid_a", "empiricalObservations", "obs_bad_origin"),
        validObservationPayload("obs_bad_origin", "uid_a", {
          data_origin: "unverified_guess",
        })
      )
    );
  });

  test("20_controlled_generation_method_allowed_across_experiment_parameterset_scenario", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    const expRef = doc(db, "users", "uid_a", "experiments", "exp_ctrl");
    const psRef = doc(db, "users", "uid_a", "parameterSets", "ps_ctrl");
    const scRef = doc(db, "users", "uid_a", "scenarios", "sc_ctrl");

    await assertSucceeds(
      setDoc(expRef, {
        ...validExperimentPayload("exp_ctrl", "uid_a"),
        generation_method: "controlled",
      })
    );
    await assertSucceeds(
      setDoc(psRef, {
        id: "ps_ctrl",
        ownerId: "uid_a",
        experiment_id: "exp_ctrl",
        generation_method: "controlled",
        random_seed: 42,
        parameters: { ai_capability_progression: { pace: "rapid", recursive_self_improvement_rate: 0.9, horizon_years: 4 } },
        generation_metadata: {
          configuration_mode: "extreme_preset",
          preset_id: "maximum_acceleration",
          parameter_source: "researcher_defined",
          parameters_locked: true,
          experimental_role: "boundary_stress_test",
          cloned_from_scenario_id: null,
          auto_repaired: false,
          repaired_rules: [],
        },
        created_at: "2026-12-22T00:00:00.000Z",
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(scRef, {
        id: "sc_ctrl",
        ownerId: "uid_a",
        experiment_id: "exp_ctrl",
        parameter_set_id: "ps_ctrl",
        title: "Controlled Stress Test Scenario",
        summary: "Researcher-authored boundary scenario.",
        narrative: "Full narrative text for controlled scenario.",
        generation_method: "controlled",
        model_name: "deterministic-local-engine",
        prompt_version: "v2",
        random_seed: 42,
        status: "validated",
        structured_data: { ai_capability_progression: { pace: "rapid" } },
        assembled_data: { scenario: { title: "Controlled Stress Test Scenario" } },
        linked_signals: [],
        created_at: "2026-12-22T00:00:00.000Z",
        createdAt: serverTimestamp(),
      })
    );
  });

  test("21_invalid_generation_method_rejected_across_experiment_parameterset_scenario", async () => {
    const db = testEnv
      .authenticatedContext("uid_a", { email_verified: true })
      .firestore();
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "experiments", "exp_bad_method"), {
        ...validExperimentPayload("exp_bad_method", "uid_a"),
        generation_method: "manual_override",
      })
    );
    await assertSucceeds(
      setDoc(doc(db, "users", "uid_a", "experiments", "exp_ctrl_adv"), {
        ...validExperimentPayload("exp_ctrl_adv", "uid_a"),
        generation_method: "controlled",
      })
    );
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "parameterSets", "ps_bad_method"), {
        id: "ps_bad_method",
        ownerId: "uid_a",
        experiment_id: "exp_ctrl_adv",
        generation_method: "manual_override",
        random_seed: 42,
        parameters: {},
        generation_metadata: {},
        created_at: "2026-12-22T00:00:00.000Z",
        createdAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(db, "users", "uid_a", "parameterSets", "ps_ctrl_adv"), {
        id: "ps_ctrl_adv",
        ownerId: "uid_a",
        experiment_id: "exp_ctrl_adv",
        generation_method: "controlled",
        random_seed: 42,
        parameters: {},
        generation_metadata: {},
        created_at: "2026-12-22T00:00:00.000Z",
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(db, "users", "uid_a", "scenarios", "sc_bad_method"), {
        id: "sc_bad_method",
        ownerId: "uid_a",
        experiment_id: "exp_ctrl_adv",
        parameter_set_id: "ps_ctrl_adv",
        title: "Invalid Method Scenario",
        summary: "Should fail rules check.",
        narrative: "Should be denied.",
        generation_method: "manual_override",
        model_name: "deterministic-local-engine",
        prompt_version: "v2",
        random_seed: 42,
        status: "validated",
        structured_data: {},
        assembled_data: {},
        linked_signals: [],
        created_at: "2026-12-22T00:00:00.000Z",
        createdAt: serverTimestamp(),
      })
    );
  });
}
