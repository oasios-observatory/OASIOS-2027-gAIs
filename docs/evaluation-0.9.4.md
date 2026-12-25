# OASIOS 0.9.4 · Prospective forecasts and external benchmark review

This guide covers the append-only forecast registry, forecast evaluation, and readiness audit for an externally collected multilingual Discovery benchmark. These tools support auditable local research. They do not establish that a forecast is true, that reviewers are independent, or that Discovery performs well in the world.

## External sampling protocol: 20 languages × 80 documents

The benchmark readiness target is **80 distinct normalized document texts in each of the 20 configured Discovery languages**: 1,600 language-document observations in total. This is a collection target, not a claim that the resulting sample is representative. The audit counts distinct text per language after Unicode NFKC normalization, lowercasing, trimming, and whitespace folding. Repeated document-query rows do not increase the distinct-document count.

1. **Freeze the study before collecting labels.** Write down the research question, query or query set, date window, inclusion and exclusion rules, relevance definition, eight-path coding rules, language identification rules, sampling frame, source and event grouping rules, and development/held-out allocation. Save a dated copy and its digest. Include a range of relevant and irrelevant material, regional and local sources, source types outside the current dictionary, and difficult negatives. Do not sample only from documents already returned by Discovery: include a documented route to items it did not retrieve.
2. **Build a language-stratified frame.** For each configured language, select 80 distinct document texts using the frozen criteria. Record a stable row ID, event key, source label, original text, query, language, final relevance label, all applicable Discovery paths (or `[]`), and split. Keep one row per document-query pair. If a document is used for more than one query, preserve that relationship but count its text only once toward the 80-document target.
3. **Keep related material in one split.** Assign an event and its translations, syndicated versions, and near-duplicates together to development or held-out before review. Keep the split assignment fixed. The audit detects exact normalized event and text overlap across splits, and normalized source-label overlap. A source label must therefore not occur in both splits for a structurally ready report; use precise, frozen source labels and inspect the report rather than changing labels to hide dependence. The audit cannot identify common ownership, paraphrases, or related events unless the collection team groups them.
4. **Collect independent blinded labels.** Give two qualified reviewers separate copies with the same unlabeled material and written coding rules. Each independently labels language, relevance, and paths for every row. Keep their relevance judgments as two `reviews` entries with distinct pseudonymous reviewer IDs; do not replace one judgment with an adjudicated answer. A third adjudicator resolves disagreements on the final language, relevance, and paths and records the rationale outside the scored release. Preserve the original packets, both judgments, adjudication record, and versioned rules in access-controlled storage.
5. **Separate development from the final check.** Use development labels for error analysis and any changes to queries, dictionaries, or rules. Keep held-out labels concealed from anyone tuning the system. Run the held-out report only after the method is frozen. If held-out results lead to a change, treat that split as development for subsequent work and collect a new held-out set.
6. **Record recruitment and provenance.** Retain sampling decisions, source URLs and retrieval dates, language competence, reviewer training, conflicts of interest, compensation where relevant, exclusions, and any unavailable or paywalled documents. Check rights and privacy before exporting or sharing source text. Keep the source dataset private when it contains restricted material; aggregate audit output omits row IDs and text, but small groups may still disclose information.

The audit does not enforce equal positive/negative counts, a sampling design, reviewer qualifications, source authenticity, or the independence of reviewers. Set and report those choices as part of the study protocol. Its 80-per-language rule is only a minimum distinct-text count. The existing 40-row synthetic challenge is a software fixture, not an externally sampled benchmark or accuracy estimate.

## Benchmark readiness audit

Run the audit on a JSON array using the existing benchmark row format (`id`, `event`, `source`, `text`, `query`, `language`, `relevant`, `paths`, `split`, and optional `reviews`):

```bash
npm run --silent audit:benchmark -- dataset.json
npm run --silent audit:benchmark -- dataset.json --heldout
```

Both commands validate every row and inspect both splits for overlap. Without `--heldout`, the report includes development scores and held-out coverage, while `splits.heldout.scores` is `null`. Add `--heldout` only for the frozen final check; it adds held-out scores to the report. It does not alter the dataset or prevent someone from inspecting held-out labels.

Read `structurally_ready` together with `blockers`:

| Flag | Meaning and next step |
| --- | --- |
| `document_targets_incomplete` | At least one language has fewer than 80 distinct normalized document texts. `by_language` reports the observed count and `documents_needed`. |
| `missing_split` | Development or held-out has no rows. Freeze an allocation that includes both. |
| `paired_review_coverage_incomplete` | Some rows lack exactly two valid, distinct reviewer IDs. Complete independent judgments for every row. The IDs are not authenticated. |
| `cross_split_overlap` | A normalized event, document text, or source label occurs in both splits. Review the grouping and sampling record; keep related items together. |

The audit reports split coverage, per-language coverage, micro and macro retrieval precision/recall/F1, retrieval error counts, and event-cluster bootstrap intervals. It resamples normalized event groups within each split (fixed seed 940, 1,000 replicates); macro scores average defined language scores. Intervals are conditional on the collected sample and event labels. They do not correct biased sampling, false event groupings, shared ownership, reviewer dependence, or missing language coverage. Undefined scores or intervals are `null`, not zero. Low or absent blocker counts do not establish benchmark validity or good performance.

The evaluator rejects malformed rows, duplicate IDs, repeated exact event/text values across splits, and invalid label structures. The audit also reports normalized source-label overlap. It cannot detect near-duplicate paraphrases, shared source ownership, or whether a person actually made the recorded review. Resolve these externally and preserve supporting records. Review small groups for disclosure risk before sharing even aggregate results.

## Forecast registry workflow

Use the registry for forecasts entered before their target date. Store the ledger and input files in a protected local research directory and retain dated copies of the evidence snapshots referenced by their hashes.

Create a registration JSON input with these fields:

| Field | Required content |
| --- | --- |
| `id`, `question`, `domain` | Stable unique ID, falsifiable question, and domain label. |
| `target_date`, `resolution_criteria` | UTC calendar date (`YYYY-MM-DD`) and an operational rule for deciding the outcome. The target date must be after registration. |
| `forecast_prob` | Probability from 0 through 1, inclusive. |
| `evidence` | `cutoff_at` as a UTC millisecond timestamp; `snapshot_sha256`; and a description of `source_coverage`. The cutoff cannot be later than registration. |
| `model` | `name`, `version`, `configuration_sha256`, and `ontology_version`. Record the actual configuration and ontology used. |

For amendments, provide the forecast revision fields (`forecast_prob`, `evidence`, and `model`) plus `id`. Amendments append a new revision and must occur before the target date. For resolution, provide `id`, `status` (`resolved_yes`, `resolved_no`, or `ambiguous`), `evidence_ref` (HTTP(S) URL or DOI), `resolution_note`, and optionally `reviewer`. Resolution can be entered only on or after the target date and is final. These are input shapes, not example forecasts; use study-specific values and do not copy placeholder records as observations.

The three input objects contain exactly these keys (the registry rejects extra keys):

| Action | Input keys |
| --- | --- |
| `register` | `id`, `question`, `domain`, `target_date`, `resolution_criteria`, `forecast_prob`, `evidence`, `model` |
| `amend` | `id`, `forecast_prob`, `evidence`, `model` |
| `resolve` | `id`, `status`, `evidence_ref`, `resolution_note`, optional `reviewer` |

The registry supplies `recorded_at`, the previous hash, and the entry hash itself. A registration creates the identity and first revision; an amendment records another complete revision without changing identity; resolution closes the item once, including an `ambiguous` outcome when the evidence does not support a binary answer.

```bash
npm run registry -- register forecasts.jsonl register-input.json
npm run registry -- amend forecasts.jsonl amendment-input.json
npm run registry -- resolve forecasts.jsonl resolution-input.json
npm run registry -- verify forecasts.jsonl
npm run registry -- verify forecasts.jsonl EXPECTED_HEAD_SHA256
npm run registry -- export forecasts.jsonl CUTOFF AS_OF scorecards.json
npm run registry -- evaluate forecasts.jsonl CUTOFF AS_OF registry-evaluation.json
```

`CUTOFF` and `AS_OF` are UTC calendar dates, with cutoff before as-of and as-of no later than today in UTC. The registry export selects the latest revision recorded by the end of the cutoff date, excludes targets on or before cutoff and after as-of, and includes a resolution only if it was recorded by as-of. Thus a later amendment or outcome does not rewrite what was available at an earlier cutoff. `export` writes scorecards; `evaluate` takes the same ledger, cutoff, as-of, and output arguments, and writes the evaluation plus the registry head. Output files are created without overwriting existing paths.

The JSONL ledger records each action with a UTC timestamp, previous-entry hash, and SHA-256 digest. The CLI uses a local exclusive lock while appending and verifies the chain before changes or exports. Keep the returned registry head in a separately retained checkpoint if you need to detect a later rewrite or rollback. A hash chain is tamper-evident only relative to a checkpoint you already trust: a local administrator can replace both the file and its hashes. There is no digital signature, trusted timestamp service, identity verification, remote witness, or independent validation of evidence and configuration hashes.

For a scorecard array or a server snapshot containing `foresightScorecards`, the separate evaluator can also produce the forecast supplement directly:

```bash
npm run evaluate -- forecast cards.json CUTOFF AS_OF forecast-evaluation.json
```

This writes a new output file with the evaluation and an input fingerprint. The legacy historical backtest remains available with `npm run evaluate -- backtest INPUT.json CUTOFF AS_OF result.json`. These local commands do not submit forecasts or data to a service.

## Interpreting forecast evaluation

The report schema is `oasios-forecast-evaluation-v1`. It scores only eligible explicit prospective binary forecasts: registered/entered/issued by cutoff, target after cutoff through as-of, and a qualifying resolution with a reference by as-of. The cutoff includes its full UTC day. Unresolved or ambiguous outcomes, late resolutions, missing evidence references, and other ineligible records are counted under `excluded` and summarized in `resolution_coverage`; inspect these counts alongside every score. A reference URL or DOI is checked for presence and format, not for whether it supports the resolution.

The mean Brier score is the average squared error against the binary outcome; lower is better. `skill_vs_half` compares it with a constant 0.5 forecast (Brier 0.25): positive means a lower observed mean Brier than that reference for this scored set, zero ties it, and negative is worse on this measure. It is descriptive, not a guarantee of future skill. `calibration` reports observed rates in five probability bins and a count-weighted absolute bin gap. `horizon_breakdown` separates target horizons. Empty or undefined quantities are `null`.

The report's 95% Hoeffding bounds are pointwise bounds conditional on independent forecast outcomes. Repeated questions, shared events, common evidence, or correlated resolutions can violate that assumption and make the intervals misleading. They do not cover selection effects or model changes. `ambiguity_sensitivity` gives per-record binary-assignment bounds for ambiguous forecasts that otherwise pass the evaluator's eligibility checks; it is a sensitivity range, not a resolved score. Keep the number eligible, number scored, excluded counts, evaluation dates, registry head, model/version/configuration, and dependence structure with any interpretation. Do not interpret the flashpoint index, scenario outputs, or synthetic benchmark scores as forecast outcomes.

## Local trust and limits

The registry, benchmark audit, and forecast evaluator run on local files. They do not publish or transmit inputs. File permissions and overwrite protection reduce accidental exposure or replacement, but do not protect against a user or process that can edit the same directory. Store raw documents, reviewer identities, and private notes separately with appropriate access controls; the audit report is not a substitute for reviewing disclosure risk.

Hashes establish that content matches a digest, not who created it, when an external event occurred, or whether a source is accurate. Reviewer IDs are self-reported. A prospective registry improves chronology and makes amendments visible in its local history, but without a separately witnessed checkpoint it cannot prove that the ledger was not reconstructed. Human review of resolution evidence, collection provenance, and source independence remains necessary. No real-world performance claim follows from passing schema checks, integrity checks, readiness flags, or synthetic fixtures.
