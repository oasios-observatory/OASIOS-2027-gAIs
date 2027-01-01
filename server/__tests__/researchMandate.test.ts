import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  createResearchBackup,
  restoreResearchBackup,
  verifyResearchBackup,
} from "../backupRecovery.ts";
import {
  getCycleStatus,
  recordWriterConflictSkip,
  runWeeklyCycle,
} from "../dvlCycleOrchestrator.ts";
import { readExecutionEvents } from "../executionMetrics.ts";
import {
  appendDecisionEvent,
  readDecisionEvents,
  summarizeDecisionLedger,
  verifyDecisionLedger,
} from "../researchDecisionStore.ts";
import {
  DEFAULT_RESEARCH_MANDATE_PATH,
  MandateValidationError,
  authorizeAction,
  computeMandateSha256,
  loadActiveMandate,
  type ResearchMandateV1,
} from "../researchMandate.ts";
import { createResourceTracker } from "../resourceAccounting.ts";
import { OasiosSqliteDb } from "../sqliteStore.ts";
import { loadSourcePanel } from "../sourcePanel.ts";

function makeTmpDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function loadStarterMandate(): ResearchMandateV1 {
  return JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), DEFAULT_RESEARCH_MANDATE_PATH), "utf8")
  ) as ResearchMandateV1;
}

function writeMandateFile(dir: string, mandate: ResearchMandateV1, name = "mandate.json"): string {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, JSON.stringify(mandate, null, 2));
  return filePath;
}

describe("Phase 2: Research Mandate & Bounded Autonomy", () => {
  it("approves authorized routine D0/D1 actions under the starter active mandate", () => {
    const loaded = loadActiveMandate({ now: new Date("2027-01-10T00:00:00.000Z") });
    assert.equal(loaded.mandate.mandate_id, "oasios-core-dvl-v1");
    assert.equal(loaded.mandate.scope.panel_version, "dvl-panel-v1");
    assert.equal(loaded.panel_match.ok, true);

    const auth = authorizeAction(loaded, "d0_weekly_freeze", {
      now: new Date("2027-01-10T00:00:00.000Z"),
      ontologyVersion: "2.0",
      milestone: "D0",
      storePath: "data/processed/oasios_store.sqlite",
      panelVersion: loaded.panel_match.actual_version ?? undefined,
      panelSha256: loaded.panel_match.actual_sha256 ?? undefined,
      protocolId: "d0-weekly-freeze",
      protocolVersion: "dvl-week-rules-v3",
      resourceSnapshot: {
        http_requests: 17,
        wall_clock_seconds: 12,
        llm_calls: 0,
        embedding_calls: 0,
        disk_delta_mb: 1.5,
      },
    });
    assert.equal(auth.allowed, true);
    assert.equal(auth.outcome, "auto_approved");
    assert.equal(auth.exception_category, null);
    assert.equal(auth.requires_governance, false);
  });

  it("blocks prohibited actions and escalates governance-required actions", () => {
    const loaded = loadActiveMandate({ now: new Date("2027-01-10T00:00:00.000Z") });

    const prohibited = authorizeAction(loaded, "d5_scenario_generate_what_if", {
      now: new Date("2027-01-10T00:00:00.000Z"),
    });
    assert.equal(prohibited.allowed, false);
    assert.equal(prohibited.outcome, "blocked");
    assert.equal(prohibited.exception_category, "unauthorized_action");
    assert.equal(prohibited.requires_governance, true);

    const gov = authorizeAction(loaded, "d2_topic_propose", {
      now: new Date("2027-01-10T00:00:00.000Z"),
    });
    assert.equal(gov.allowed, false);
    assert.equal(gov.outcome, "escalated");
    assert.equal(gov.exception_category, "unauthorized_action");
    assert.equal(gov.requires_governance, true);

    const wrongStore = authorizeAction(loaded, "d0_daily_sync", {
      now: new Date("2027-01-10T00:00:00.000Z"),
      storePath: "/tmp/unauthorized-copy.sqlite",
    });
    assert.equal(wrongStore.allowed, false);
    assert.equal(wrongStore.exception_category, "unauthorized_action");

    const wrongOntology = authorizeAction(loaded, "d1_forecast_register", {
      now: new Date("2027-01-10T00:00:00.000Z"),
      ontologyVersion: "1.0",
    });
    assert.equal(wrongOntology.allowed, false);
    assert.equal(wrongOntology.exception_category, "protocol_change");

    const wrongProtocol = authorizeAction(loaded, "d1_forecast_register", {
      now: new Date("2027-01-10T00:00:00.000Z"),
      protocolId: "d1-forecast-runner",
      protocolVersion: "0.9.0",
    });
    assert.equal(wrongProtocol.allowed, false);
    assert.equal(wrongProtocol.exception_category, "protocol_change");
  });

  it("halts on missing, invalid, SHA-mismatched, disjointness-violating, expired, or drifted mandates", () => {
    const tmpDir = makeTmpDir("oasios-mandate-val-");
    try {
      // Missing file -> mandate_invalid
      assert.throws(
        () => loadActiveMandate({ mandatePath: path.join(tmpDir, "missing.json") }),
        (err: unknown) =>
          err instanceof MandateValidationError && err.exception_category === "mandate_invalid"
      );

      // SHA-256 pin mismatch -> mandate_invalid
      assert.throws(
        () =>
          loadActiveMandate({
            now: new Date("2027-01-10T00:00:00.000Z"),
            expectedMandateSha256: "0".repeat(64),
          }),
        (err: unknown) =>
          err instanceof MandateValidationError && err.exception_category === "mandate_invalid"
      );

      // Disjoint action-list violation -> mandate_invalid
      const overlapping = loadStarterMandate();
      overlapping.authority.prohibited_actions.push("d0_daily_sync");
      const overlapPath = writeMandateFile(tmpDir, overlapping, "overlap.json");
      assert.throws(
        () => loadActiveMandate({ mandatePath: overlapPath, now: new Date("2027-01-10T00:00:00.000Z") }),
        (err: unknown) =>
          err instanceof MandateValidationError &&
          err.exception_category === "mandate_invalid" &&
          /both/i.test(err.message)
      );

      // Non-active status -> mandate_expired
      const revoked = loadStarterMandate();
      revoked.status = "revoked";
      const revokedPath = writeMandateFile(tmpDir, revoked, "revoked.json");
      assert.throws(
        () => loadActiveMandate({ mandatePath: revokedPath, now: new Date("2027-01-10T00:00:00.000Z") }),
        (err: unknown) =>
          err instanceof MandateValidationError && err.exception_category === "mandate_expired"
      );

      // Expired window -> mandate_expired
      assert.throws(
        () => loadActiveMandate({ now: new Date("2027-07-02T00:00:00.000Z") }),
        (err: unknown) =>
          err instanceof MandateValidationError && err.exception_category === "mandate_expired"
      );

      // Invalid calendar instant (Ajv-formats replacement) -> mandate_invalid
      const badDate = loadStarterMandate();
      badDate.effective_from = "2027-02-30T00:00:00.000Z";
      const badDatePath = writeMandateFile(tmpDir, badDate, "bad-date.json");
      assert.throws(
        () => loadActiveMandate({ mandatePath: badDatePath, now: new Date("2027-03-01T00:00:00.000Z") }),
        (err: unknown) =>
          err instanceof MandateValidationError && err.exception_category === "mandate_invalid"
      );

      // Source panel drift -> source_drift
      const drifted = loadStarterMandate();
      drifted.scope.panel_sha256 = "f".repeat(64);
      const driftedPath = writeMandateFile(tmpDir, drifted, "drifted.json");
      assert.throws(
        () => loadActiveMandate({ mandatePath: driftedPath, now: new Date("2027-01-10T00:00:00.000Z") }),
        (err: unknown) =>
          err instanceof MandateValidationError && err.exception_category === "source_drift"
      );

      // Orchestrator fails closed on missing mandate and logs halted decision
      const dvlDir = path.join(tmpDir, "dvl");
      assert.throws(
        () =>
          runWeeklyCycle({
            dvlDir,
            isoWeek: "2027-W01",
            mandatePath: path.join(tmpDir, "missing.json"),
            now: () => new Date("2027-01-12T00:15:00.000Z"),
          }),
        MandateValidationError
      );
      const summary = summarizeDecisionLedger(path.join(dvlDir, "decisions.jsonl"));
      assert.equal(summary.total, 1);
      assert.equal(summary.by_outcome.halted, 1);
      assert.equal(summary.by_exception_category.mandate_invalid, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("enforces resource budgets, look-ahead halt, unvalidated method gate, and repeated-failure ceiling", () => {
    const tmpDir = makeTmpDir("oasios-mandate-gates-");
    try {
      const loaded = loadActiveMandate({ now: new Date("2027-01-10T00:00:00.000Z") });
      const tracker = createResourceTracker({ trackedDir: tmpDir });
      tracker.recordHttpRequests(121);
      const overBudget = authorizeAction(loaded, "d0_daily_sync", {
        now: new Date("2027-01-10T00:00:00.000Z"),
        resourceSnapshot: tracker.snapshot(),
      });
      assert.equal(overBudget.allowed, false);
      assert.equal(overBudget.exception_category, "budget_exceeded");

      const lookAhead = authorizeAction(loaded, "d1_forecast_register", {
        now: new Date("2027-01-10T00:00:00.000Z"),
        lookAheadViolation: true,
      });
      assert.equal(lookAhead.allowed, false);
      assert.equal(lookAhead.outcome, "halted");
      assert.equal(lookAhead.exception_category, "look_ahead_violation");

      const repeatedFail = authorizeAction(loaded, "d0_weekly_freeze", {
        now: new Date("2027-01-10T00:00:00.000Z"),
        consecutiveFailedCycles: 3,
      });
      assert.equal(repeatedFail.allowed, false);
      assert.equal(repeatedFail.outcome, "halted");
      assert.equal(repeatedFail.exception_category, "repeated_failure");

      // Unvalidated D5 method check when D5 validated action is moved into routine_actions
      const custom = loadStarterMandate();
      custom.authority.governance_required_actions =
        custom.authority.governance_required_actions.filter((a) => a !== "d5_scenario_generate_validated");
      custom.authority.routine_actions.push("d5_scenario_generate_validated");
      const customLoaded = loadActiveMandate({
        mandatePath: writeMandateFile(tmpDir, custom, "custom.json"),
        now: new Date("2027-01-10T00:00:00.000Z"),
      });
      const unvalidated = authorizeAction(customLoaded, "d5_scenario_generate_validated", {
        now: new Date("2027-01-10T00:00:00.000Z"),
        benchmarkValid: false,
      });
      assert.equal(unvalidated.allowed, false);
      assert.equal(unvalidated.exception_category, "unvalidated_method");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("tracks writer_conflict skips separately from consecutive failed cycles", () => {
    const tmpDir = makeTmpDir("oasios-writer-conflict-");
    try {
      for (let i = 0; i < 5; i += 1) {
        recordWriterConflictSkip({
          dvlDir: tmpDir,
          action: "d0_daily_sync",
          reason: `Lock held attempt ${i + 1}`,
          now: new Date(`2027-01-0${i + 2}T06:00:00.000Z`),
        });
      }
      const status = getCycleStatus(tmpDir);
      assert.equal(status.writer_conflict_skips, 5);
      assert.equal(status.consecutive_failed_cycles, 0);
      assert.equal(status.open_exceptions.length, 0);
      assert.equal(status.decisions_summary.by_exception_category.writer_conflict, 5);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("verifies append-only decision ledger hash chain (previous_sha256), rejects tampering and symlinks, and integrates with backup recovery", () => {
    const tmpDir = makeTmpDir("oasios-decision-backup-");
    try {
      const storePath = path.join(tmpDir, "store.sqlite");
      const dvlDir = path.join(tmpDir, "dvl");
      const backupDir = path.join(tmpDir, "backup");
      const restoreStore = path.join(tmpDir, "restored.sqlite");
      const restoreDvl = path.join(tmpDir, "restored-dvl");
      fs.mkdirSync(dvlDir, { recursive: true });

      const db = new OasiosSqliteDb(storePath);
      db.setMeta("schema_version", "1");
      db.setMeta("snapshot_version", "1");
      db.setMeta("saved_at", "2027-01-01T00:00:00.000Z");
      db.close();

      const ledgerPath = path.join(dvlDir, "decisions.jsonl");
      const execPath = path.join(dvlDir, "execution_events.jsonl");
      const starter = loadStarterMandate();
      const sha = computeMandateSha256(starter);

      const e1 = appendDecisionEvent(
        ledgerPath,
        {
          mandate_id: starter.mandate_id,
          mandate_version: starter.mandate_version,
          mandate_sha256: sha,
          action: "d0_weekly_freeze",
          outcome: "auto_approved",
          exception_category: null,
          reason: "Routine freeze approved",
          resource_snapshot: {
            http_requests: 0,
            wall_clock_seconds: 1,
            llm_calls: 0,
            embedding_calls: 0,
            disk_delta_mb: 0.1,
          },
        },
        { now: new Date("2027-01-05T00:15:00.000Z"), executionLedgerPath: execPath }
      );
      const e2 = appendDecisionEvent(
        ledgerPath,
        {
          mandate_id: starter.mandate_id,
          mandate_version: starter.mandate_version,
          mandate_sha256: sha,
          action: "d5_scenario_generate_what_if",
          outcome: "blocked",
          exception_category: "unauthorized_action",
          reason: "Prohibited in automated mode",
          resource_snapshot: {
            http_requests: 0,
            wall_clock_seconds: 1,
            llm_calls: 0,
            embedding_calls: 0,
            disk_delta_mb: 0.1,
          },
        },
        { now: new Date("2027-01-05T00:16:00.000Z"), executionLedgerPath: execPath }
      );
      assert.equal(e1.previous_sha256, null);
      assert.equal(e2.previous_sha256, e1.sha256);

      const directVerify = verifyDecisionLedger(ledgerPath);
      assert.equal(directVerify.valid, true);
      assert.equal(directVerify.entries, 2);
      assert.equal(directVerify.head, e2.sha256);

      const execEvents = readExecutionEvents(execPath);
      assert.equal(execEvents.entries, 2);

      // Backup & restore verify both decisions.jsonl and research_mandate_snapshot.json
      const created = createResearchBackup({
        storePath,
        dvlDir,
        backupDir,
        mandatePath: DEFAULT_RESEARCH_MANDATE_PATH,
      });
      assert.equal(created.dvl_summary.decisions.present, true);
      assert.equal(created.dvl_summary.decisions.entries, 2);
      assert.equal(created.dvl_summary.research_mandate.present, true);
      assert.equal(created.dvl_summary.research_mandate.mandate_sha256, sha);

      const restored = restoreResearchBackup({
        backupDir,
        targetStorePath: restoreStore,
        targetDvlDir: restoreDvl,
      });
      assert.deepEqual(restored.dvl_summary, created.dvl_summary);

      // Tamper 1 byte in backed-up decisions.jsonl -> verification fails closed
      const backedDecisions = path.join(backupDir, "dvl", "decisions.jsonl");
      fs.writeFileSync(
        backedDecisions,
        fs.readFileSync(backedDecisions, "utf8").replace("Routine freeze approved", "Routine freeze tampered")
      );
      assert.throws(() => verifyResearchBackup(backupDir));

      // Direct symlink refusal on decision ledger
      const linkPath = path.join(tmpDir, "decisions-link.jsonl");
      fs.symlinkSync(ledgerPath, linkPath);
      assert.throws(() => readDecisionEvents(linkPath), /regular file|symlink/i);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("verifies read-only scripts/dvl-mandate.ts CLI commands", () => {
    const verifyOut = JSON.parse(
      execFileSync(process.execPath, ["--import", "tsx", "scripts/dvl-mandate.ts", "verify"], {
        encoding: "utf8",
      })
    ) as { valid: boolean; panel_match: { ok: boolean; actual_version: string } };
    assert.equal(verifyOut.valid, true);
    assert.equal(verifyOut.panel_match.ok, true);
    assert.equal(verifyOut.panel_match.actual_version, loadSourcePanel().panel.panel_version);

    const allowedOut = JSON.parse(
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "scripts/dvl-mandate.ts",
          "check-action",
          "--action",
          "d0_weekly_freeze",
          "--milestone",
          "D0",
          "--ontology",
          "2.0",
        ],
        { encoding: "utf8" }
      )
    ) as { allowed: boolean; outcome: string };
    assert.equal(allowedOut.allowed, true);
    assert.equal(allowedOut.outcome, "auto_approved");

    assert.throws(() => {
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "scripts/dvl-mandate.ts",
          "check-action",
          "--action",
          "d5_scenario_generate_what_if",
        ],
        { stdio: "pipe" }
      );
    });
  });
});
