import test from "node:test";
import assert from "node:assert/strict";
import { emptyWorkspaceSnapshot, writeLocalWorkspace } from "../services/localWorkspaceStore";
import { isFirestoreQuotaError, loadOrBootstrapWorkspace } from "../services/firestoreOasios";

test("deferred workspace uses cached records offline and preserves quota classification", async () => {
  assert.equal(isFirestoreQuotaError({ code: "resource-exhausted" }), true);
  assert.equal(isFirestoreQuotaError(Error("offline")), false);
  const snapshot = emptyWorkspaceSnapshot();
  const id = "offline-workspace";
  await writeLocalWorkspace(id, snapshot);
  assert.deepEqual(await loadOrBootstrapWorkspace(id), snapshot);
});
