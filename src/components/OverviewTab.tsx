import type { User } from "firebase/auth";
import { Activity, CheckCircle2, Database, FlaskConical, Radio, ShieldCheck } from "lucide-react";
import type { ParameterSetDoc } from "../services/firestoreOasios";
import type {
  ExperimentSummary,
  ScenarioItem,
  SignalItem,
  ValidationRecord,
} from "../types";


interface OverviewData {
  totals: {
    experiments: number;
    parameter_sets: number;
    scenarios: number;
    validated_scenarios: number;
    rejected_scenarios: number;
    signals: number;
    provenance_links: number;
  };
  method_breakdown: Record<string, number>;
  regime_tag_frequency: Array<{ tag: string; count: number }>;
  signal_classifications: Array<{ classification: string; count: number }>;
  recent_experiments: ExperimentSummary[];
  recent_scenarios: ScenarioItem[];
}

export function OverviewTab({
  data,
  experiments,
  onSelectScenario,
  onNavigate,
}: {
  data: OverviewData | null;
  user: User | null;
  experiments: ExperimentSummary[];
  parameterSets: ParameterSetDoc[];
  scenarios: ScenarioItem[];
  signals: SignalItem[];
  validationRecords: ValidationRecord[];
  onRefresh: () => Promise<void>;
  onSelectScenario: (id: string) => void;
  onNavigate: (tab: "experiments" | "scenarios" | "signals" | "analysis") => void;
}) {
  if (!data) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        Loading observatory overview...
      </div>
    );
  }

  const cards = [
    {
      label: "Experiments",
      value: data.totals.experiments,
      sub: `${data.totals.parameter_sets} parameter sets`,
      icon: FlaskConical,
      onClick: () => onNavigate("experiments"),
    },
    {
      label: "Validated Scenarios",
      value: data.totals.validated_scenarios,
      sub: `${data.totals.rejected_scenarios} rejected / ${data.totals.scenarios} total`,
      icon: CheckCircle2,
      onClick: () => onNavigate("scenarios"),
    },
    {
      label: "Weak Signals",
      value: data.totals.signals,
      sub: `${data.totals.provenance_links} scenario provenance links`,
      icon: Radio,
      onClick: () => onNavigate("signals"),
    },
    {
      label: "Validation Pipeline",
      value: "3 Stages",
      sub: "Structural, Semantic, Consistency",
      icon: ShieldCheck,
      onClick: () => onNavigate("analysis"),
    },
  ];

  const maxTagCount = Math.max(1, ...data.regime_tag_frequency.map((t) => t.count));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-5 text-left transition hover:border-indigo-300 hover:shadow-sm"
            >
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-medium uppercase tracking-wider">
                  {card.label}
                </span>
                <Icon className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-3 text-2xl font-semibold text-slate-900">
                {card.value}
              </div>
              <div className="mt-1 text-xs text-slate-500">{card.sub}</div>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Activity className="h-4 w-4 text-indigo-600" />
              Analytical Regime Tag Frequency
            </h2>
            <span className="text-xs text-slate-500">Across stored scenarios</span>
          </div>
          <div className="space-y-3">
            {data.regime_tag_frequency.map((item) => (
              <div key={item.tag} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-mono text-slate-700">{item.tag}</span>
                  <span className="font-medium text-slate-900">{item.count}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-indigo-600"
                    style={{ width: `${(item.count / maxTagCount) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Database className="h-4 w-4 text-indigo-600" />
              Generation Method & Signal Corpus
            </h2>
            <span className="text-xs text-slate-500">Pipeline breakdown</span>
          </div>

          <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Object.entries(data.method_breakdown).map(([method, count]) => (
              <div
                key={method}
                className="rounded-md border border-slate-200 bg-slate-50 p-3"
              >
                <div className="text-xs font-mono text-slate-500">{method}</div>
                <div className="mt-1 text-lg font-semibold text-slate-900">
                  {count}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-100 pt-4">
            <div className="mb-2 text-xs font-medium uppercase tracking-wider text-slate-500">
              Signal Corpus Classifications
            </div>
            <div className="grid grid-cols-2 gap-2">
              {data.signal_classifications.map((c) => (
                <div
                  key={c.classification}
                  className="flex items-center justify-between rounded border border-slate-200 px-3 py-1.5 text-xs"
                >
                  <span className="font-mono text-slate-700">
                    {c.classification}
                  </span>
                  <span className="font-semibold text-indigo-700">{c.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Recent Generated Scenarios
          </h2>
          <button
            type="button"
            onClick={() => onNavigate("scenarios")}
            className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
          >
            Inspect all scenarios
          </button>
        </div>
        <div className="divide-y divide-slate-100">
          {data.recent_scenarios.map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => onSelectScenario(sc.id)}
              className="flex w-full items-start justify-between gap-4 py-3 text-left transition hover:bg-slate-50"
            >
              <div>
                <div className="text-sm font-medium text-slate-900">{sc.title}</div>
                <div className="mt-1 line-clamp-1 text-xs text-slate-600">
                  {sc.summary}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] font-mono text-slate-500">
                  <span>method={sc.generation_method}</span>
                  <span>seed={sc.random_seed ?? "none"}</span>
                  <span>horizon={sc.assembled_data.scenario.target_horizon_years}y</span>
                </div>
              </div>
              <span
                className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${
                  sc.status === "validated"
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-rose-50 text-rose-700"
                }`}
              >
                {sc.status}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">{experiments.filter(e=>e.diagnostic_gate?.publication_state==="blocked").map(e=><a key={e.id} className="rounded bg-rose-50 p-2 text-xs text-rose-800" href={"#/inspect/gate-collisions?experiment="+encodeURIComponent(e.id)}>Blocked · {e.name}</a>)}<a className="rounded bg-indigo-50 p-2 text-xs text-indigo-700" href="#/home/storage">Database &amp; Storage</a></div>
    </div>
  );
}
