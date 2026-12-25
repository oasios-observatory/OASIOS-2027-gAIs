/**
 * OASIOS Observatory revision metadata.
 *
 * UI/milestone revision advances independently of the frozen research engine
 * and package.json version (`0.9.0`) to preserve historical fingerprints,
 * canonical snapshots, and reproducibility metadata.
 */
export const APP_REVISION = "1.0.0-rc.1";
export const ENGINE_COMPAT_VERSION = "0.9.0";
export const APP_REVISION_LABEL = `v${APP_REVISION}`;
export const APP_REVISION_TITLE = `OASIOS Observatory revision ${APP_REVISION} (engine/schema ${ENGINE_COMPAT_VERSION})`;
