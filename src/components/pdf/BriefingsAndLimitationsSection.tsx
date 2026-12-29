import { APP_REVISION, ENGINE_COMPAT_VERSION } from "../../constants/version";
import type {
  LimitationsGuide,
  PhasedScenarioBriefing,
  ReportConfig,
  ReportDataPayload,
} from "../../utils/reportAnalytics";
import { FICTIONAL_REPORT_NAMES_LABEL } from "../../utils/reportFictionalNames";

export function BriefingsAndLimitationsSection({
  config,
  data,
  phasedBriefings,
  limitationsGuide,
}: {
  config: ReportConfig;
  data: ReportDataPayload;
  phasedBriefings: PhasedScenarioBriefing[];
  limitationsGuide: LimitationsGuide;
}) {
  return (
    <>
      {/* 08. Phased Exemplar Scenario Briefings */}
      {config.includeRecentScenarios && (
        <section className="space-y-6 border-t border-slate-200 pt-8">
          <div className="border-b border-slate-200 pb-2">
            <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
              08. STRUCTURED SCENARIO BRIEFINGS
            </div>
            <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
              Curated Trajectory Briefings ({phasedBriefings.length} Exemplars: Foundations → Scaling → Pivot → Emergence → Equilibrium)
            </h2>
            {config.useFictionalReportNames && (
              <p className="mt-1.5 inline-block rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900">
                {FICTIONAL_REPORT_NAMES_LABEL}
              </p>
            )}
          </div>

          {phasedBriefings.length === 0 ? (
            <div className="rounded border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
              No scenarios match the selected method filter. Run an experiment or switch to All.
            </div>
          ) : (
            <div className="space-y-6">
              {phasedBriefings.map((briefing, idx) => {
                const sc = briefing.scenario;
                return (
                  <div
                    key={sc.id}
                    className="print-break-inside-avoid rounded-lg border border-slate-200 bg-white p-5"
                  >
                    <div className="border-b border-slate-100 pb-3">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500">
                        <span className="font-semibold text-teal-800">
                          Briefing 0{idx + 1} · {sc.exemplar_role}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-700">{sc.generation_method}</span>
                        <span aria-hidden="true">·</span>
                        <span>exp={sc.experiment_name}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          horizon={sc.assembled_data.scenario.target_horizon_years}y
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            sc.status === "validated"
                              ? "font-semibold text-emerald-700"
                              : "font-semibold text-rose-700"
                          }
                        >
                          {sc.status === "validated" ? "well-formed" : sc.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-violet-800">
                          ontology=v{sc.ontology_version === "2.0" || sc.emergence_ontology_v2 || sc.assembled_data?.emergence_ontology_v2 ? "2.0" : "1.0"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          gen={sc.model_name === "oasios-deterministic-template-v2" ? "deterministic-template-v2" : sc.model_name}
                          {typeof sc.assembled_data.provenance?.llm_temperature === "number" &&
                          !/deterministic|template|mock|synthesizer/i.test(sc.model_name)
                            ? ` (T=${Number.isInteger(sc.assembled_data.provenance.llm_temperature * 10) ? sc.assembled_data.provenance.llm_temperature.toFixed(1) : sc.assembled_data.provenance.llm_temperature.toFixed(2)})`
                            : ""}
                        </span>
                      </div>
                      <h3 className="mt-1 font-editorial text-lg font-semibold text-slate-900">
                        {sc.assembled_data.scenario.title}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Selection rationale: {sc.exemplar_rationale}
                      </p>
                      <div className="mt-2 font-mono text-[11px] text-teal-800">
                        Regimes: {sc.assembled_data.scenario.regime_tags.join(" · ")}
                      </div>
                      {(() => {
                        const v2 = sc.emergence_ontology_v2 ?? sc.assembled_data?.emergence_ontology_v2;
                        if (!v2) return null;
                        const assumption =
                          sc.emergence_evidence_assumption ??
                          sc.assembled_data?.emergence_evidence_assumption;
                        return (
                          <div className="mt-1.5 font-mono text-[11px] text-violet-800">
                            Emergence v2: status={v2.emergence_status} · visibility={v2.visibility} · stance={v2.timeline.temporal_stance} ({v2.timeline.offset_years ?? "null"}y)
                            {assumption ? " · basis=stated_assumption" : ""}
                          </div>
                        );
                      })()}
                      {sc.assembled_data.provenance?.multi_asi && (
                        <div className="mt-1.5 font-mono text-[11px] text-violet-700">
                          Multi-ASI Topology: regime={sc.assembled_data.provenance.multi_asi.ecosystem_regime} · {sc.assembled_data.provenance.multi_asi.ecosystem_metrics.asi_count} ASIs (
                          {sc.assembled_data.provenance.multi_asi.asi_instances
                            .map((a) => `${a.codename} [${a.origin_type}/${a.substrate}]`)
                            .join(", ")}
                          ) · HHI={sc.assembled_data.provenance.multi_asi.ecosystem_metrics.power_asymmetry_hhi.toFixed(2)} · flashpoint={sc.assembled_data.provenance.multi_asi.ecosystem_metrics.escalatory_flashpoint_risk.toFixed(2)}
                        </div>
                      )}
                    </div>

                    {/* Phased Template: Foundations -> Scaling -> Pivot -> Emergence -> Equilibrium */}
                    <div className="mt-4 divide-y divide-slate-100 rounded border border-slate-200 bg-slate-50">
                      {briefing.phases.map((ph, pIdx) => (
                        <div
                          key={ph.phase}
                          className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-12"
                        >
                          <div className="sm:col-span-3">
                            <div className="font-mono text-[11px] font-semibold text-teal-800">
                              0{pIdx + 1}. {ph.phase}
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] leading-snug text-slate-500 tabular-nums">
                              {ph.anchors}
                            </div>
                          </div>
                          <div className="text-xs leading-relaxed text-slate-700 sm:col-span-9">
                            {ph.narrative}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-3 text-xs md:grid-cols-3">
                      {briefing.implicationsSummary.map((imp) => (
                        <div
                          key={imp.label}
                          className="rounded border border-slate-200 bg-white p-3"
                        >
                          <div className="font-semibold text-slate-900">
                            {imp.label} Implications
                          </div>
                          <p className="mt-1 leading-relaxed text-slate-600">
                            {imp.text}
                          </p>
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                      <div>
                        <span className="font-semibold text-slate-900">
                          Wildcards:{" "}
                        </span>
                        {briefing.wildcards.join(" / ")}
                      </div>
                      {sc.linked_signals.length > 0 && (
                        <div className="font-mono text-[11px] text-slate-600">
                          <span className="font-sans font-semibold text-slate-900">
                            Provenance ({sc.linked_signals.length}):{" "}
                          </span>
                          {sc.linked_signals
                            .slice(0, 5)
                            .map(
                              (ls) =>
                                `${ls.title} (${ls.classification}, rel=${ls.relevance_score.toFixed(2)}${
                                  typeof ls.influence_weight === "number"
                                    ? `, w=${ls.influence_weight.toFixed(2)}`
                                    : ""
                                })`
                            )
                            .join(" · ")}
                        </div>
                      )}
                    </div>

                    {config.includeScenarioParameters && (
                      <div className="mt-3 border-t border-slate-100 pt-3">
                        <div className="mb-1.5 text-xs font-semibold text-slate-900">
                          Key Ontology Parameter Snapshot
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px] text-slate-600 sm:grid-cols-3">
                          <span>
                            compute:{" "}
                            <strong className="text-slate-900">
                              {sc.structured_data.technological_development.compute_scaling}
                            </strong>
                          </span>
                          <span>
                            paradigm:{" "}
                            <strong className="text-slate-900">
                              {sc.structured_data.ai_architecture.paradigm}
                            </strong>
                          </span>
                          <span>
                            autonomy:{" "}
                            <strong className="text-slate-900 tabular-nums">
                              {sc.structured_data.ai_architecture.agentic_autonomy}
                            </strong>
                          </span>
                          <span>
                            human agency:{" "}
                            <strong className="text-slate-900 tabular-nums">
                              {sc.structured_data.human_ai_relationship.human_agency_preservation}
                            </strong>
                          </span>
                          <span>
                            productivity:{" "}
                            <strong className="text-slate-900 tabular-nums">
                              {sc.structured_data.economic_transformation.productivity_multiplier}
                              x
                            </strong>
                          </span>
                          <span>
                            regulatory:{" "}
                            <strong className="text-slate-900">
                              {sc.structured_data.governance_regime.regulatory_model}
                            </strong>
                          </span>
                          <span>
                            alignment:{" "}
                            <strong className="text-slate-900 tabular-nums">
                              {sc.structured_data.alignment_and_control.alignment_maturity}
                            </strong>
                          </span>
                          <span>
                            deception:{" "}
                            <strong className="text-slate-900 tabular-nums">
                              {sc.structured_data.alignment_and_control.deception_risk}
                            </strong>
                          </span>
                          <span>
                            polarity:{" "}
                            <strong className="text-slate-900">
                              {sc.structured_data.geopolitical_competition.polarity}
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 09. Limitations & Interpretation Guide */}
      {config.includeLimitationsGuide && (
        <section className="print-break-inside-avoid space-y-4 border-t border-slate-200 pt-8">
          <div className="border-b border-slate-200 pb-2">
            <div className="font-mono text-[11px] font-semibold tracking-wider text-teal-700">
              09. LIMITATIONS & INTERPRETATION GUIDE
            </div>
            <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
              Methodological Scope, Sample Asymmetry & Reading Guardrails
            </h2>
          </div>

          <p className="font-mono text-[11px] text-slate-600">
            {limitationsGuide.scopeNote}
          </p>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {limitationsGuide.items.map((item) => (
              <div
                key={item.category}
                className="rounded border border-slate-200 bg-slate-50 p-4 text-xs"
              >
                <div className="font-semibold text-slate-900">
                  {item.category}
                </div>
                <p className="mt-1.5 leading-relaxed text-slate-700">
                  {item.limitation}
                </p>
                <div className="mt-2 border-t border-slate-200 pt-2 text-[11px] leading-relaxed text-slate-600">
                  <span className="font-semibold text-teal-800">
                    Interpretation rule:{" "}
                  </span>
                  {item.interpretationRule}
                </div>
              </div>
            ))}
          </div>

          {data.empirical_layer && (
            <div className="mt-4 rounded border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  Empirical Grounding Layer Adequacy (Indicators, Claims, Signposts &amp; Trends)
                </h3>
                <span
                  className={`font-mono text-[11px] font-semibold ${
                    data.empirical_layer.summary_status === "adequate"
                      ? "text-emerald-700"
                      : data.empirical_layer.summary_status === "partial"
                      ? "text-teal-800"
                      : "text-amber-700"
                  }`}
                >
                  overall={data.empirical_layer.summary_status} ·{" "}
                  {data.empirical_layer.verified_observations_count ??
                    (data.quantitative_observations ?? []).filter(
                      (o) => o.data_origin === "verified_external"
                    ).length}{" "}
                  verified
                  {(data.empirical_layer.illustrative_seed_count ?? 0) > 0
                    ? ` · ${data.empirical_layer.illustrative_seed_count} seed`
                    : ""}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                {data.empirical_layer.note}
              </p>
              <div className="mt-3 overflow-x-auto rounded border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Artifact</th>
                      <th className="px-3 py-1.5 font-medium">Name / Statement</th>
                      <th className="px-3 py-1.5 text-right font-medium">State</th>
                      <th className="px-3 py-1.5 font-medium">Diagnostic Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.empirical_layer.indicators.map((ind) => (
                      <tr key={ind.id}>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                          indicator
                        </td>
                        <td className="px-3 py-1.5 font-medium text-slate-900">
                          <div>{ind.name}</div>
                          <div className="font-mono text-[10px] font-normal text-slate-500">
                            n={ind.observation_count ?? 0} verified
                            {ind.date_range ? ` · ${ind.date_range}` : " · no dates"}
                          </div>
                        </td>
                        <td
                          className={`px-3 py-1.5 text-right font-mono text-[11px] font-semibold ${
                            ind.adequacy === "adequate"
                              ? "text-emerald-700"
                              : ind.adequacy === "partial"
                              ? "text-teal-800"
                              : "text-amber-700"
                          }`}
                        >
                          {ind.adequacy}
                        </td>
                        <td className="px-3 py-1.5 text-[11px] text-slate-600">
                          {ind.missing_to_adequacy && (
                            <div className="font-medium text-slate-800">
                              {ind.missing_to_adequacy}
                            </div>
                          )}
                          <div>{ind.reason}</div>
                        </td>
                      </tr>
                    ))}
                    {data.empirical_layer.claims.map((cl) => (
                      <tr key={cl.id}>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                          claim
                        </td>
                        <td className="px-3 py-1.5 font-medium text-slate-900">
                          {cl.statement}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-[11px] font-semibold text-amber-700">
                          {cl.adequacy}
                        </td>
                        <td className="px-3 py-1.5 text-[11px] text-slate-600">
                          {cl.verdict}
                        </td>
                      </tr>
                    ))}
                    {data.empirical_layer.signposts.map((sp) => (
                      <tr key={sp.id}>
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-500">
                          signpost
                        </td>
                        <td className="px-3 py-1.5 font-medium text-slate-900">
                          {sp.signpost}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-[11px] font-semibold text-amber-700">
                          {sp.status}
                        </td>
                        <td className="px-3 py-1.5 text-[11px] text-slate-600">
                          {sp.threshold} (observed={sp.observed_signals})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {data.external_validity && (
            <div className="mt-4 rounded border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  External Validity &amp; Foresight Scorecards (Brier Calibration)
                </h3>
                <span className="font-mono text-[11px] font-semibold text-teal-800 tabular-nums">
                  {data.external_validity.prospective_resolved_count ??
                    data.external_validity.resolved_count}{" "}
                  prospective · {data.external_validity.open_count} open
                  {(data.external_validity.backfill_resolved_count ?? 0) > 0
                    ? ` · ${data.external_validity.backfill_resolved_count} backfill`
                    : ""}{" "}
                  ·{" "}
                  {data.external_validity.mean_brier_score !== null
                    ? `Brier=${data.external_validity.mean_brier_score.toFixed(4)}${
                        data.external_validity.brier_skill_score !== undefined &&
                        data.external_validity.brier_skill_score !== null
                          ? ` · BSS=${data.external_validity.brier_skill_score >= 0 ? "+" : ""}${data.external_validity.brier_skill_score.toFixed(3)}`
                          : ""
                      }`
                    : data.external_validity.calibration_status}
                  {data.external_validity.backfill_brier_score !== undefined &&
                  data.external_validity.backfill_brier_score !== null
                    ? ` (backfill Brier=${data.external_validity.backfill_brier_score.toFixed(4)})`
                    : ""}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                {data.external_validity.note}
              </p>
              {data.external_validity.calibration_bins &&
                (data.external_validity.prospective_resolved_count ?? 0) > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[10.5px] tabular-nums sm:grid-cols-5">
                    {data.external_validity.calibration_bins.map((bin) => (
                      <div
                        key={bin.label}
                        className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                      >
                        <div className="font-semibold text-slate-800">{bin.label}</div>
                        <div className="text-slate-500">n={bin.count}</div>
                        <div className="text-teal-800">
                          {bin.empirical_yes_rate !== null
                            ? `${Math.round(bin.empirical_yes_rate * 100)}% YES`
                            : "—"}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              {data.external_validity.scorecards.length > 0 && (
                <div className="mt-3 overflow-x-auto rounded border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-1.5 font-medium">Question &amp; Origin</th>
                        <th className="px-3 py-1.5 font-medium">Target</th>
                        <th className="px-3 py-1.5 text-right font-medium">Prob</th>
                        <th className="px-3 py-1.5 font-medium">Status</th>
                        <th className="px-3 py-1.5 text-right font-medium">Brier</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-[11px]">
                      {data.external_validity.scorecards.map((card) => (
                        <tr key={card.id}>
                          <td className="px-3 py-1.5 font-medium text-slate-900">
                            <div>{card.question}</div>
                            <span
                              className={`mt-0.5 inline-block rounded border px-1 py-0.5 font-mono text-[9.5px] uppercase ${
                                card.is_backfill
                                  ? "border-amber-200 bg-amber-50 text-amber-700"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-700"
                              }`}
                            >
                              {card.is_backfill ? "backfill" : "pre-reg"}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 font-mono text-slate-600">
                            {card.target_date}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {card.forecast_prob.toFixed(2)}
                          </td>
                          <td className="px-3 py-1.5 font-mono">{card.status}</td>
                          <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                            {typeof card.brier_score === "number"
                              ? card.brier_score.toFixed(4)
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {data.provenance && (
            <div className="mt-4 rounded border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-900">
                  Report Provenance, Attribution & Reproducibility Manifest
                </h3>
                <span className="font-mono text-[11px] text-slate-600">
                  Author: {data.provenance.attribution.author} · License:{" "}
                  {data.provenance.attribution.license === "MIT"
                    ? "MIT License"
                    : data.provenance.attribution.license}
                </span>
              </div>
              <dl className="mt-2.5 grid grid-cols-1 gap-2 font-mono text-[11px] text-slate-700 sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Git Commit / Snapshot</dt>
                  <dd>
                    {data.provenance.git_commit} · {data.provenance.snapshot_id}
                    {data.provenance.git_warning ? (
                      <span className="mt-0.5 block text-[10.5px] text-amber-700">
                        {data.provenance.git_warning}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Corpus SHA-256</dt>
                  <dd className="break-all">{data.provenance.corpus_sha256}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Scenario Generator / LLM Config</dt>
                  <dd>
                    {data.provenance.config_model.config_source ?? "config/ollama.json"}=
                    {data.provenance.config_model.provider}:{data.provenance.config_model.default_model} (T={data.provenance.config_model.temperature}, top_p={data.provenance.config_model.top_p}) ·{" "}
                    {data.provenance.llm_runtime?.observed_summary ??
                      `observed: ${data.provenance.observed_models
                        .map((m) => `${m.model} (${m.scenarios_count})`)
                        .join(", ")}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Corpus Date Ranges</dt>
                  <dd>
                    Signals: {data.provenance.signal_date_range.min ?? "—"} →{" "}
                    {data.provenance.signal_date_range.max ?? "—"} | Scenarios:{" "}
                    {data.provenance.scenario_date_range.min?.slice(0, 10) ?? "—"} →{" "}
                    {data.provenance.scenario_date_range.max?.slice(0, 10) ?? "—"}
                  </dd>
                </div>
              </dl>
              <div className="mt-2.5 border-t border-slate-200 pt-2 font-mono text-[10.5px] text-slate-600">
                <div>Reproduce: {data.provenance.reproduction_steps.join(" -> ")}</div>
                <div className="mt-1">
                  OASIOS v{APP_REVISION} (engine/schema {ENGINE_COMPAT_VERSION}) · Methods:{" "}
                  docs/methods-and-limitations.md · Packages: docs/research-packages.md
                </div>
              </div>
            </div>
          )}
        </section>
      )}
    </>
  );
}
