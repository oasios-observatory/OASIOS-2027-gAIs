import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assembleSnapshotFromRecordRows,
  diffSnapshotRecords,
  emptyWorkspaceSnapshot,
  getWorkspaceRecordId,
} from "../services/localWorkspaceStore";
import { readLegacyLocalStorageJson } from "../services/discoveryStorage";
import type { WorkspaceSnapshot } from "../services/firestoreOasios";

function makeSampleSnapshot(): WorkspaceSnapshot {
  const base = emptyWorkspaceSnapshot();
  return {
    ...base,
    experiments: [
      { id: "exp-1", name: "Alpha" } as WorkspaceSnapshot["experiments"][number],
    ],
    scenarios: [
      { id: "sc-1", title: "First" } as WorkspaceSnapshot["scenarios"][number],
      { id: "sc-2", title: "Second" } as WorkspaceSnapshot["scenarios"][number],
    ],
    signals: [
      { id: "sig-1", title: "Signal One" } as WorkspaceSnapshot["signals"][number],
      { id: "sig-2", title: "Signal Two" } as WorkspaceSnapshot["signals"][number],
    ],
    calibrationReports: [
      { filename: "cal-2026-12.json", generated_at: "2026-12-23T00:00:00Z" } as WorkspaceSnapshot["calibrationReports"][number],
    ],
    sourceGovernanceOverrides: [
      { slug: "arxiv", review_status: "peer_reviewed_journal" } as WorkspaceSnapshot["sourceGovernanceOverrides"][number],
    ],
  };
}

describe("IndexedDB v2 per-record workspace storage helpers", () => {
  it("uses filename for calibrationReports and slug for sourceGovernanceOverrides", () => {
    assert.equal(
      getWorkspaceRecordId("calibrationReports", { filename: "report-a.json" }, 0),
      "report-a.json",
    );
    assert.equal(
      getWorkspaceRecordId("sourceGovernanceOverrides", { slug: "github" }, 0),
      "github",
    );
    assert.equal(getWorkspaceRecordId("scenarios", { id: "sc-42" }, 0), "sc-42");
    assert.equal(getWorkspaceRecordId("scenarios", {}, 3), "__idx_3");
  });

  it("diffs incrementally so unchanged records are skipped and deleted records are removed", () => {
    const initial = makeSampleSnapshot();
    const first = diffSnapshotRecords("user-1", undefined, initial);
    assert.equal(first.upserts.length, 7);
    assert.equal(first.deletes.length, 0);
    assert.equal(first.counts.scenarios, 2);
    assert.equal(first.counts.signals, 2);

    // No changes -> zero upserts and zero deletes
    const noop = diffSnapshotRecords("user-1", first.nextFingerprints, initial);
    assert.equal(noop.upserts.length, 0);
    assert.equal(noop.deletes.length, 0);

    // Modify one scenario and remove the last signal
    const updated: WorkspaceSnapshot = {
      ...initial,
      scenarios: [
        initial.scenarios[0],
        { id: "sc-2", title: "Second (Edited)" } as WorkspaceSnapshot["scenarios"][number],
      ],
      signals: [initial.signals[0]],
    };
    const delta = diffSnapshotRecords("user-1", first.nextFingerprints, updated);
    assert.equal(delta.upserts.length, 1);
    assert.equal(delta.upserts[0].recordId, "sc-2");
    assert.equal(delta.deletes.length, 1);
    assert.equal(delta.deletes[0], "user-1::signals::sig-2");
    assert.equal(delta.counts.signals, 1);
  });

  it("round-trips record rows back into the exact ordered WorkspaceSnapshot", () => {
    const original = makeSampleSnapshot();
    const diff = diffSnapshotRecords("user-1", undefined, original);
    const { snapshot, fingerprints } = assembleSnapshotFromRecordRows(
      [...diff.upserts].reverse(),
    );

    assert.deepEqual(snapshot.experiments, original.experiments);
    assert.deepEqual(snapshot.scenarios, original.scenarios);
    assert.deepEqual(snapshot.signals, original.signals);
    assert.deepEqual(snapshot.calibrationReports, original.calibrationReports);
    assert.deepEqual(
      snapshot.sourceGovernanceOverrides,
      original.sourceGovernanceOverrides,
    );
    assert.equal(fingerprints.size, diff.upserts.length);
  });

  it("parses valid legacy localStorage JSON and safely ignores missing or corrupt entries", () => {
    const mockStorage = {
      getItem(key: string) {
        if (key === "valid") return JSON.stringify({ watch: [{ query: "asi" }] });
        if (key === "corrupt") return "{bad-json";
        return null;
      },
    };
    assert.deepEqual(readLegacyLocalStorageJson("valid", mockStorage), {
      watch: [{ query: "asi" }],
    });
    assert.equal(readLegacyLocalStorageJson("corrupt", mockStorage), null);
    assert.equal(readLegacyLocalStorageJson("missing", mockStorage), null);
  });
});
