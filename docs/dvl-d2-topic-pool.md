# DVL Milestone D2 — Topic Pool from Weak Signals

Updated 2026-12-29. Implements Sprint 4 (`dvl-topic-pool-v1`, local embedding prerequisite gate, weak-signal noise filter, deterministic weekly clustering, citation-guarded topic naming, human approve/merge/reject review with retained rejections, frozen membership matcher, and 8-week survival report).

## Core Principles & Isolation

- **Zero scenario coupling**: No D2 module imports, reads, or writes `parameter_schema.json`, `scenario_schema.json`, `parameterEngine.ts`, `scenarioEngine.ts`, or `ParameterConfig`. Approved topics are tracked solely inside the append-only `dvl-topic-pool-v1` JSONL ledger.
- **Unclassified weak signals included**: Events without an existing ontology category (or tagged `"unclassified"`) participate alongside categorized events so the 8-week review can measure what the fixed taxonomy missed.
- **Generated labels stay distinct**: Every proposed label carries `origin: "generated_label"` and explicitly declares `naming_method: "ollama_llm" | "deterministic_keyword_fallback"`.
- **Rejected topics are retained**: Human rejections are never deleted; full records remain with `decision_reason`, `reviewed_by`, `reviewed_at`, and centroid vectors so future similar clusters flag `near_rejected_topic_id` + similarity without silently suppressing review.

## Local Embedding Prerequisite Gate (`D2-00`)

Before running live weekly proposals, verify the local Ollama embedding model using the multilingual smoke fixture (`config/benchmarks/embedding_smoke_v1.json`: 8 positive EN duplicates & EN/SR/JA/ZH equivalents, 8 unrelated negative pairs):

```bash
npx tsx scripts/verify-embeddings.ts --model bge-m3 --out /tmp/embedding-smoke.json
```

- Reuses `resolveDiscoveryOllamaBaseUrl` (`OLLAMA_HOST`, default `http://127.0.0.1:11434`) and `POST /api/embed`.
- Checks consistent vector dimensions, finite values, L2-normalized cosine similarities, and `positive_mean_similarity - negative_mean_similarity >= 0.25`.
- Fails fast with `status: "embedding_unavailable"` (exit code `1`) if Ollama is unreachable or returns empty vectors.
- **Current environment status (2026-12-29)**: `bge-m3` live check returned `status: "embedding_unavailable"` (`fetch failed` at `http://127.0.0.1:11434`, no local Ollama running in this container). **Live topic proposals remain gated until `verify-embeddings.ts --model bge-m3` records `pass: true` on a local host.**

## Provisional Thresholds & Noise-Filter Rules

All D2 clustering thresholds are explicitly labeled `gate_status: "provisional"` pending the 8-week human review:

| Rule | Provisional default | Location |
| --- | --- | --- |
| Minimum non-whitespace text length | `80` chars (`title + description`) | `server/topicNoiseFilter.ts` |
| Excluded origins | `illustrative_seed`, `oasios_generated: true` | `server/topicNoiseFilter.ts` |
| Digest/aggregator exclusion | `import_ai`, `hn_ai_signals`, `huggingface_papers` (`config/dvl/source_panel_v1.json`) | `server/topicNoiseFilter.ts` |
| Boilerplate/paywall deny patterns | Configurable regex array (`subscribe to continue reading`, `please log in to view`, etc.) | `server/topicNoiseFilter.ts` |
| Weekly cosine clustering threshold | `0.78` (single-pass centroid, sorted by `event_cluster_id`) | `server/topicClustering.ts` |
| Minimum cluster size | `3` deduplicated `event_cluster_id`s | `server/topicClustering.ts` |
| Minimum independent primary domains | `2` distinct non-digest `root_domain`s | `server/topicClustering.ts` |
| Near-rejected overlap flag | `0.75` cosine similarity (same `embedding_model_id` & `vector_dim`) | `server/topicClustering.ts` |

Every dropped event is logged in `noise_summary.by_reason` (`illustrative_seed`, `oasios_generated`, `digest_only`, `too_short`, `boilerplate_stub`).

## Topic Pool Ledger & Frozen Membership Rules (`D2-01`)

Schema: `config/schemas/dvl_topic_pool_v1.schema.json` (checked by `scripts/check-schemas.ts`).

- Append-only JSONL ledger (`canonicalJson` SHA-256 hash chain with `previous_sha256`, `sha256`, exclusive `.lock`, symlink/hardlink refusal).
- Actions: `"propose" | "approve" | "merge" | "reject" | "record_match"`.
- Topic statuses: `"proposed" | "approved" | "merged" | "rejected"`.
- Approving a topic freezes an immutable `membership_rule`:
  - `rule_version` (`topic-<id>-v1`)
  - `embedding_model_id` & `vector_dim`
  - `centroid_vector` (L2-normalized)
  - `cosine_threshold`
  - `approved_member_event_ids`
  - `source_snapshot_sha256`
  - `rule_sha256` (canonical JSON SHA-256 digest)
- **Cross-model guard**: `matchEventsToApprovedTopics` refuses to compare vectors from a different `embedding_model_id` or `vector_dim` than a frozen rule, throwing an explicit mismatch error.

## Citation Guard & Offline Fallback (`D2-04`)

`server/topicNamer.ts` drafts `{ name, description, rationale, cited_event_ids }` using local Ollama (`server/ollamaClient.ts`). Any LLM output citing an event ID outside the cluster's actual members—or returning zero valid citations—is rejected (`citation_guard_rejected: true`, `rejected_cited_ids` preserved) and falls back to `deterministic_keyword_fallback` built from top Unicode tokens via `tokenizeTitle`.

## Human Review SLA & 8-Week Review Protocol (`D2-05`)

- **Review SLA (recommended)**: triage newly proposed weekly topics within **72 hours** of Tuesday snapshot freeze using `approve`, `merge`, or `reject` with a mandatory `decision_reason` and `reviewer` ID. Topic proposal review conventions reuse `ReviewReasonCode` from `server/reviewQueue.ts`.
- **8-week review (`review-8w`)**: evaluates `total_proposed`, `approved_count`, `merged_count`, `rejected_count`, `pending_count`, per-topic `active_weeks_survived`, `mean_weeks_survived`, and `unclassified_match_share` (returning `null`, never `0`, when no approved topics or matches exist).

## CLI Usage (`scripts/dvl-topics.ts`)

```bash
# 1. Propose candidate topics from a frozen weekly snapshot (requires verified local Ollama embeddings)
npx tsx scripts/dvl-topics.ts propose \
  --snapshot /tmp/weekly-2026-W50.json \
  --events /tmp/events-2026-W50.json \
  --out /tmp/topic-pool.jsonl \
  --model bge-m3

# 2. Record human review decision (approve | merge | reject)
npx tsx scripts/dvl-topics.ts review \
  --pool /tmp/topic-pool.jsonl \
  --topic <TOPIC_ID> \
  --decision approve \
  --reason "Durable technical shift across independent primary sources." \
  --reviewer analyst-1 \
  --threshold 0.78

# 3. Match future frozen-week events against approved frozen rules
npx tsx scripts/dvl-topics.ts match \
  --pool /tmp/topic-pool.jsonl \
  --snapshot /tmp/weekly-2026-W51.json \
  --events /tmp/events-2026-W51.json \
  --model bge-m3

# 4. Generate 8-week survival and novelty report
npx tsx scripts/dvl-topics.ts review-8w --pool /tmp/topic-pool.jsonl
```

## Verification

- Offline TDD suite: `server/__tests__/dvlD2TopicPool.test.ts` (uses an injected deterministic stub embedder; covers noise filter drop counts, independent-source gate with digest exclusion & unclassified events, LLM citation guard + fallback, retained rejections + `near_rejected_topic_id`, frozen membership reproducibility + cross-model refusal, zero scenario coupling, and 8-week survival report with `null` empty-state semantics).
