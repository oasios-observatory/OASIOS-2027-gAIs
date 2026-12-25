# OASIOS project workflow

Read [SESSION_HANDOVER.md](SESSION_HANDOVER.md), inspect Git status and consult the relevant README and research documentation before editing.

## Model assignments

| Activity | Tool/model | Purpose |
| --- | --- | --- |
| Overall project planning | Astra | Architecture and technical decisions |
| Feature planning | Astra or Sol | Detailed implementation plans |
| Feature implementation | Sol | Main coding |
| Small coding tasks | Terra | Routine changes |
| Documentation | Luna or Terra | Documentation updates |
| Testing | Sol or Terra | Test implementation and debugging |
| Independent code review | Astra | Complex review and architectural validation |

## Working agreements

- Use Astra for cross-cutting decisions and Sol for feature plans within an established design. Record scope, affected files, compatibility risks and acceptance checks before substantial implementation.
- Use Terra for bounded changes and Luna for longer documentation. Return architectural questions to Astra.
- Give each handoff the objective, decisions, outstanding risks, relevant files and checks already run. If a named model is unavailable, disclose any substitution. Never attribute work or independent review to a model that did not perform it.
- For independent review, use a fresh Astra session separate from implementation. Review the actual changes against the acceptance criteria. Report findings by severity with file references, reproducibility risks and missing tests. Recheck fixes.
- Respect user checkpoints. Report verification results and remaining limitations before advancing to another milestone.

## Research safeguards

Preserve pending edits, untracked source, ignored data, historical reports and existing interfaces. Keep credentials and research records private. Use isolated copies for write tests and disable automatic sync during recovery. Preserve original seeds, equations, version metadata and fingerprints unless an approved change explicitly revises them.

Follow the handover verification commands. Record runtime versions, distinguish fresh checks from prior results and use the matching strict robustness reference. Update the handover when the baseline or outstanding work changes.
