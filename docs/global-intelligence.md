# Global Signal Intelligence

Open **Discover → Global Signal Intelligence** or bookmark `#/inspect/discovery`. The original feeds, governance, event clusters and time series remain available. This workspace also stores a separate research inbox. Its contents do not silently enter pooled statistics or alter model parameters.

## Finding evidence

Try `"AI safety" OR "autonomous agent"`, `"data center" NOT marketing`, `source:github`, `domain:ai_capability`, `after:2025-01-01` or `confidence:>0.65`. Combine terms using uppercase operators and parentheses. Use quotes for multiword concepts. A single mapped phrase expands across languages. Select an alias to submit that wording to an external search. Ranking uses BM25 on the local corpus and experimental priority as a secondary order. Boolean and metadata syntax is for local search. Remote syntax depends on the provider.

Eight initial concept families map to scenario parameters in 20 languages. The aliases live in src/utils/discovery.ts and regional.ts. These are starter terms requiring native review. Language estimates use scripts, phrases and function words. Correct errors in the review fields. The code und indicates an undetermined language. Source metadata takes precedence. Language is separate from country and institution. English-centric relevance and classification can undervalue non-English findings.

## Collection and models

Watchlists submit queries to Crossref, OpenAlex or GitHub. Configure OPENALEX_API_KEY on the server if required. Page numbers 1–50 retrieve up to 20 items per request. Automatic six-hour or daily schedules operate in an open browser workspace and can pause when the tab sleeps. New results are deduplicated by source URL. The manifest retains the latest 200 successful retrievals. Review provider terms before extensive collection.

Search works without an AI model. Optional translation, interpretation and vector similarity send document text to Ollama on the server loopback address. Choose an installed translation model and a dedicated multilingual embedding model. Defaults are Gemma3:4b and bge-m3. To provision the latter on an Ollama host, run `ollama pull bge-m3`. Vector search processes the first 1,800 characters and recomputes per request. Translation and interpretation use at most 6,000 characters. Verify quantities, negation and technical wording against the original. Excerpts are checked for literal occurrence. Model outputs remain unverified.

## Evaluating a discovery

Priority weights are 25% vocabulary novelty, 20% concept rarity, 15% recent momentum, 15% cross-domain reach, 15% original relevance as an impact proxy and 10% persistence. Evidence confidence is separate. The earliest records have little history, so novelty can be inflated. The six-window attention chart uses collected events as its denominator. It cannot measure the entire publication stream.

A common DOI, existing event identifier or reviewed event key groups documents. Optional cross-language similarity above 0.90 suggests a potential duplicate. Confirm equivalence before merging. Record source independence groups manually. Diffusion dates describe first observation in the workspace. Repeated mentions are not independent confirmation.

Select a result to review its lifecycle, competing evidence, alternatives and falsification criteria. Use a probability between 0 and 1 before resolution. Replay filters collection dates and reports reviewed outcomes using current annotations. These are exploratory scores, not prospective validation. Select a suggested parameter to open Controlled Lab. Use the current editor as baseline, enter a proposed value and approve the matched-seed comparison. The latest result is included in the stress test and deep dive. Run the ladder to explore a wider range.

## Retention and reporting

Review data, translations, watchlists and the latest digest snapshot use browser local storage scoped by account and storage mode. They are outside database transfer and cloud synchronization. Export JSON regularly and before clearing browser data. Use **Save digest snapshot** to add selected findings to the Signal Intelligence Digest and Deep Dive. The PDF snapshot is static until replaced.

## Evaluation

Run `node scripts/evaluate-discovery.mjs` for the 160 dictionary consistency checks or supply a JSON file path as the next argument. Each row requires language, text, query, relevant (boolean), and paths (an array of expected parameter paths). Use independently labeled native documents and hard negatives. The generated dictionary examples are not a held-out multilingual benchmark. The existing classifier is unchanged.

Further work includes a durable indexed research archive, background collection independent of the browser, geographic mapping, validated multilingual reranking, full prospective event replay, independent human evaluation.
