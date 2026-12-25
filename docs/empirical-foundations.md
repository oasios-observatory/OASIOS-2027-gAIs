# OASIOS 0.5 · Empirical foundations

## Review evidence for a claim

In **Discover → Global Signal Intelligence**, select a document. Under **Link evidence to a parameter**, select one of the 30 ontology inputs. Dictionary suggestions can be changed. Write a specific claim, choose Supports, Contradicts or Ambiguous, and enter the reasoning and reviewer ID. For example, a claim about rising enforcement capacity should specify a jurisdiction and time period.

For the next document, choose **Reuse a workspace claim** to retain the exact wording and parameter. Open **Parameter evidence** to see the latest active assessment per document, parameter and claim. Case and punctuation matter. Whitespace and Unicode composition are normalized. A contested claim has at least one supporting and one contradicting document. Ambiguous evidence stays visible. Different reports can describe a single event. Check shared event keys and analyst-entered independent source groups before treating reports as independent observations.

- **Inspect document** clears filters and event grouping so the selected source is visible.
- **Test parameter** opens the existing Controlled Lab workflow. This leaves stored observations and model weights unchanged.
- **Load for revision** starts from a historical review. Saving the same parameter and claim supersedes the previous assessment for that document. A new parameter or claim starts a separate assessment. To retire the old assessment, enter a reviewer ID and use **Withdraw** on its latest entry.
- **Export JSON** saves Discovery notes, including review history, in the existing browser workspace backup. Preserve the underlying signals separately. Documents absent from the current workspace cannot contribute to the ledger. Reviewer IDs are self-reported. The history is editable through backup files.

Previous hypothesis notes remain available under **Hypotheses**. They have no explicit parameter assignment until reviewed. The ledger is scoped to the browser workspace and is separate from model-generated evidence and experiment manifests.

## Audit a model-generated parameter

Generate an evidence-based experiment, open **Explore → Scenarios & Validation**, then expand **Parameter evidence**. New runs trace the 13 unit-interval inputs, horizon and productivity multiplier. Each row includes its baseline, final applied value after constraints, contributing signal IDs, source groups, direction, rationale and effective directional weight. Categorical conditioning and indirect effects are outside this numeric trace.

The signed direction reflects safeguards applied during accumulation. For example, an arms-control cue can reverse a positive race-intensity annotation. Neutral annotations add zero directional mass. Positive and negative mass sum effective weights before gains, saturation, random variation and repairs. Disagreement is twice the smaller mass divided by total directional mass. It is unavailable when both masses are zero. Opposing model directions do not by themselves establish contradictory factual claims.

The trace is saved in parameter-set evidence summaries and scenario provenance. The 0.4 manifest verifier checks the additional trace fingerprint on new evidence runs. Existing records remain readable without backfilling a trace or rerunning their model.

## Evaluate multilingual discovery

The **Benchmark** tab runs a 40-row synthetic challenge covering 20 configured languages and eight concepts. It includes paraphrases and hard negatives. Each language has only one positive and one negative. Use it to test behavior and inspect errors. It cannot estimate real-world language performance. The earlier dictionary smoke test and classifier evaluation stay separate.

For a researcher-reviewed benchmark:

1. Define queries, dates, sampling strata and adjudication criteria before evaluating results. Include relevant and irrelevant documents, sources outside the current dictionary, regional sources and near-duplicates. Aim for 1,000–2,000 reviewed records across the initial language groups.
2. Choose a query such as `"ai safety"`. Export an unlabeled packet. It includes all documents through the cutoff, including nonmatches, irrespective of search ranking, stage, language filter or grouping. It contains source text. Review sharing rights and sensitive information before distributing it.
3. Assign each event, including translations and duplicates, to exactly one split. Use unique row IDs for each document-query pair. Preserve event IDs across queries. Freeze the held-out split before tuning. Keep both splits in one file for leakage checks.
4. Collect independent relevance labels from two reviewers. Retain both judgments in `reviews`. Adjudicate final relevance, language and the list of all mapped Discovery concept paths present in the text. Paths are independent of query relevance. Use an empty array when none apply. The eight paths are listed in the interface. The scorer accepts an empty reviews array for single-label datasets and synthetic examples.
5. Score the development split in the browser or CLI. Keep held-out labels separate from development decisions. Use the heldout option only for final evaluation.

A completed row can look like this illustrative example.

```json
{
  "id": "example-1",
  "event": "example-event",
  "source": "Example",
  "text": "A report on AI safety evaluations.",
  "query": "\"ai safety\"",
  "language": "en",
  "relevant": true,
  "paths": ["alignment_and_control.alignment_maturity"],
  "split": "development",
  "reviews": [
    {"reviewer": "A", "relevant": true},
    {"reviewer": "B", "relevant": false}
  ]
}
```

```bash
npm run benchmark:discovery
npm run --silent benchmark:discovery -- labels.json development > development-report.json
npm run --silent benchmark:discovery -- labels.json heldout > heldout-report.json
```

CLI reports include a dataset fingerprint, engine version, retrieval errors by ID, per-language retrieval scores, exact path accuracy, concept precision and recall, source and event counts, and pair agreement. Cohen’s kappa requires a single reviewer pair and a defined denominator. Null indicates an undefined rate. Macro F1 averages defined language scores only. The scorer rejects shared event keys and normalized identical text across splits. Reviewers remain responsible for near-duplicate detection and source independence. The lexical scorer excludes semantic search, ranking, domain, confidence and date predicates.
