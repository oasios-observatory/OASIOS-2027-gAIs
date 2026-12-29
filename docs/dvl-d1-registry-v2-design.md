# DVL Milestone D1 — Forecast Registry v2 Schema Design (`oasios-forecast-registry-v2`)

**Status:** Design-only (Sprint 2 `D1-PREP`). No changes have been made to `server/forecastRegistry.ts` yet.  
**Motivation:** `oasios-forecast-registry-v1` enforces exact-key validation (`object(value, keys)`) and supports only binary probability forecasts (`forecast_prob` in `[0, 1]`) with outcomes `"resolved_yes" | "resolved_no" | "ambiguous"`. Sprint 3 numerical forecasting requires counts, shares, intervals, and an explicit `"insufficient_data"` resolution outcome without breaking existing v1 append-only logs.

---

## 1. Envelope & Backward Compatibility

Each line in the append-only JSONL ledger retains the hash-chained envelope:

```json
{
  "schema_version": "oasios-forecast-registry-v2",
  "action": "register" | "supersede" | "resolve",
  "recorded_at": "2027-01-05T00:05:00.000Z",
  "previous_sha256": "<64-hex | null>",
  "payload": { "...": "..." },
  "sha256": "<sha256(canonicalJson(entryWithoutSha256))>"
}
```

- **Reading mixed logs:** Readers accept both `"oasios-forecast-registry-v1"` and `"oasios-forecast-registry-v2"` records in the same hash chain.
- **v1 normalization (read-time only):** v1 entries project to `metric_type: "probability"` with `point_estimate: forecast_prob`, `lower: null`, `upper: null`, `confidence_level: null` without rewriting historical v1 lines or breaking their SHA-256 chain.

---

## 2. Supported Metric Types (`metric_type`)

| `metric_type` | Domain | Required Payload Fields | Optional Fields | Scoring Metric |
| --- | --- | --- | --- | --- |
| `"probability"` | `[0, 1]` | `point_estimate` | — | Brier score, log score |
| `"count"` | `[0, ∞)` | `point_estimate` | `lower`, `upper`, `confidence_level` | MAE, RMSE, interval coverage, pinball/WIS |
| `"share"` | `[0, 1]` | `point_estimate` | `lower`, `upper`, `confidence_level` | MAE, Brier-like squared error, interval coverage |
| `"interval"` | `lower <= upper` | `lower`, `upper`, `confidence_level` | `point_estimate` | Interval score (Winkler), empirical coverage |

Validation invariants:
- `confidence_level` must be in `(0, 1)` whenever `lower` or `upper` is present.
- `lower <= upper`, and if `point_estimate` is supplied with an interval, `lower <= point_estimate <= upper`.
- All numeric fields must be finite (`Number.isFinite`); missing optional fields are explicit `null` (never coerced to `0`).

---

## 3. Resolution Statuses

v2 adds `"insufficient_data"` alongside the three v1 statuses:

```ts
type ResolutionStatusV2 =
  | "resolved_yes"
  | "resolved_no"
  | "ambiguous"
  | "insufficient_data";
```

- **`"insufficient_data"`** is mandatory when the target weekly snapshot(s) are marked `completeness: "incomplete"` or lack primary-source verification.
- Items resolved as `"insufficient_data"` are **excluded** from accuracy/Brier/MAE denominators and counted separately in coverage diagnostics.
- Optional `observed_value?: number | null` records the realized numeric outcome for `"count"`, `"share"`, and `"interval"` forecasts.

---

## 4. Immutable Supersession Policy (Replacing `amend`)

To preserve strict auditability for empirical claims:
- In v2, in-place mutation or silent replacement via `amend` is **disallowed**.
- Revising an active forecast requires appending a new `"register"` or `"supersede"` record with:
  - a new unique `id`,
  - `supersedes_id: "<prior_forecast_id>"`,
  - `supersede_reason: string` (non-empty), and
  - fresh `evidence: { cutoff_at, snapshot_sha256, source_coverage }` (no look-ahead).
- Lead-time and primary scoring reports evaluate the **original** forecast and any **latest pre-cutoff** revision separately.
- Legacy v1 `"amend"` records remain readable and valid for historical replay.

---

## 5. Evidence & Snapshot Linkage

Every v2 forecast revision binds directly to a D0 frozen weekly snapshot:

```json
"evidence": {
  "cutoff_at": "2026-12-22T00:00:00.000Z",
  "snapshot_sha256": "<64-hex from dvl-weekly-snapshot-v1>",
  "iso_week": "2026-W51",
  "panel_version": "dvl-panel-v1",
  "rules_version": "dvl-week-rules-v1",
  "source_coverage": "12/12 core sources succeeded"
}
```

Reject registration if `evidence.cutoff_at > recorded_at` or if `snapshot_sha256` fails 64-hex validation.

---

## 6. Sprint 3 Implementation Checklist (Deferred)
1. Add `v2` parser/validator alongside `v1` in `server/forecastRegistry.ts` (keep `v1` tests passing unchanged).
2. Add `config/schemas/forecast_registry_v2.schema.json` and check it in `scripts/check-schemas.ts`.
3. Add scoring helpers for Brier, MAE, Winkler interval score, and coverage with `"insufficient_data"` excluded from denominators.
4. Keep at least 1 real frozen D0 weekly snapshot before issuing live D1 baseline forecasts.
