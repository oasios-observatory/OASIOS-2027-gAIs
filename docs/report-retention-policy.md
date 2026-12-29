# Report Artifact Retention & Prune Policy

This policy classifies files under `reports/` so immutable research baselines and test-pinned fixtures are never deleted accidentally while accumulating timestamped snapshots can be pruned safely.

## Classification Table

| Pattern / File | Tier | Policy | Reason |
| --- | --- | --- | --- |
| `reports/robustness-v0.6.0.json` | **Immutable baseline** | Never prune | Historical 0.6 study referenced by `docs/model-robustness.md`. |
| `reports/robustness-v0.9.0.json` | **Immutable baseline** | Never prune | Frozen 0.9.0 robustness baseline (`cdeef8f3…`). |
| `reports/robustness-v1.0.0-rc.1.json` | **Immutable baseline** | Never prune | Active CI replay reference (`480d6bb7…`, `report_sha256: 212d8a10…`). |
| `reports/synthetic-development-v0.9.0.json` | **Immutable baseline** | Never prune | Active CI synthetic benchmark reference (`46caac44…`). |
| `reports/seed-backtest-v0.9.0.json` | **Immutable baseline** | Never prune | Historical seed backtest baseline (`0822c22d…`). |
| `reports/discovery-challenge-v1.json` | **Immutable baseline** | Never prune | Bundled discovery challenge output artifact. |
| `reports/discovery-smoke.json` | **Immutable baseline** | Never prune | Multilingual discovery dictionary smoke report. |
| `reports/gate-comparison.json` | **Immutable baseline** | Never prune | Policy regression exercise referenced in `docs/workflow-guide.md` and `SESSION_HANDOVER.md`. |
| `reports/canonical-presets-2026-12-22T12-12-00-998Z.json` | **Pinned test fixture** | Never prune | Directly loaded by `server/__tests__/canonicalSnapshot.test.ts`. |
| `reports/canonical-presets-*.json` (other timestamps) | **Prunable snapshot** | Keep latest (plus pinned fixture) | Regenerable via `npm run run:canonical`. |
| `reports/validation_calibration_*.json` | **Prunable snapshot** | Keep latest 1 (or `--keep-latest N`) | Loaded dynamically by `server/store.ts` (`getCalibrationReports`) and checked by `server/__tests__/reviewFixes.test.ts`. |

## Dry-Run & Safe Prune CLI

Use `scripts/prune-reports.ts`:

```bash
# Inspect classification without deleting anything (default: dry-run)
./node_modules/.bin/tsx scripts/prune-reports.ts

# Keep the 2 newest prunable snapshots per family (still dry-run)
./node_modules/.bin/tsx scripts/prune-reports.ts --keep-latest 2

# Actually delete only unpinned timestamped snapshots
./node_modules/.bin/tsx scripts/prune-reports.ts --keep-latest 1 --delete
```

Unrecognized files in `reports/` are treated as **protected (unknown)** and are never deleted automatically.
