// Keep the Firestore SDK out of anonymous, server-backed research sessions.
export type { ParameterSetDoc, WorkspaceSnapshot } from "./workspaceOperations";
export { isFirestoreQuotaError } from "./firestoreQuota";

type Operations = typeof import("./workspaceOperations");
function deferred<A extends unknown[], R>(
  select: (operations: Operations) => (...args: A) => Promise<R>
) {
  return async (...args: A): Promise<R> => {
    const operations = await import("./workspaceOperations");
    return select(operations)(...args);
  };
}

export const loadOrBootstrapWorkspace = deferred(api => api.loadOrBootstrapWorkspace);
export const syncPullCloudToLocal = deferred(api => api.syncPullCloudToLocal);
export const syncPushLocalToCloud = deferred(api => api.syncPushLocalToCloud);
export const resetLocalWorkspaceToDefaults = deferred(api => api.resetLocalWorkspaceToDefaults);
export const saveExperimentExecution = deferred(api => api.saveExperimentExecution);
export const deleteExperimentCascade = deferred(api => api.deleteExperimentCascade);
export const saveNewSignals = deferred(api => api.saveNewSignals);
export const upsertSyncedFeeds = deferred(api => api.upsertSyncedFeeds);
export const updateFeedEnabledDoc = deferred(api => api.updateFeedEnabledDoc);
export const updateFeedCategoryDoc = deferred(api => api.updateFeedCategoryDoc);
export const deleteCustomFeedDoc = deferred(api => api.deleteCustomFeedDoc);
export const saveQuantitativeObservationDoc = deferred(api => api.saveQuantitativeObservationDoc);
export const deleteQuantitativeObservationDoc = deferred(api => api.deleteQuantitativeObservationDoc);
export const saveForesightScorecardDoc = deferred(api => api.saveForesightScorecardDoc);
export const updateForesightScorecardDoc = deferred(api => api.updateForesightScorecardDoc);
export const deleteForesightScorecardDoc = deferred(api => api.deleteForesightScorecardDoc);
export const saveSourceGovernanceOverrideDoc = deferred(api => api.saveSourceGovernanceOverrideDoc);
export const deleteSourceGovernanceOverrideDoc = deferred(api => api.deleteSourceGovernanceOverrideDoc);
export const mergeDatabaseAdditionsToFirestore = deferred(api => api.mergeDatabaseAdditionsToFirestore);
