import { regional } from "./regional.ts";
import type { SignalItem } from "../types";
export const languages = "en zh ja ko ru de fr es ar hi pt".split(" ");
export const packs = [
  [
    "ai_capability_progression.recursive_self_improvement_rate",
    "recursive self-improvement|autonomous ai research|ai scientist",
    "递归自我改进|人工智能自主科研",
    "再帰的自己改善",
    "재귀적 자기 개선",
    "рекурсивное самосовершенствование",
    "rekursive selbstverbesserung",
    "auto-amélioration récursive",
    "automejora recursiva",
    "التحسين الذاتي التكراري",
    "पुनरावर्ती आत्म सुधार",
    "autoaperfeiçoamento recursivo",
  ],
  [
    "alignment_and_control.alignment_maturity",
    "ai alignment|ai safety|alignment research",
    "人工智能安全|人工智能对齐",
    "AI安全性",
    "AI 안전",
    "безопасность ии",
    "ki-sicherheit",
    "sécurité de l’ia",
    "seguridad de la ia",
    "سلامة الذكاء الاصطناعي",
    "एआई सुरक्षा",
    "segurança da ia",
  ],
  [
    "technological_development.hardware_bottleneck",
    "semiconductor|chip shortage|gpu shortage",
    "半导体",
    "半導体",
    "반도체",
    "полупроводник",
    "halbleiter",
    "semi-conducteur",
    "semiconductor",
    "أشباه الموصلات",
    "अर्धचालक",
    "semicondutor",
  ],
  [
    "ai_architecture.agentic_autonomy",
    "autonomous agent|agentic ai",
    "自主智能体",
    "自律エージェント",
    "자율 에이전트",
    "автономный агент",
    "autonome agenten",
    "agent autonome",
    "agente autónomo",
    "وكيل مستقل",
    "स्वायत्त एजेंट",
    "agente autônomo",
  ],
  [
    "ai_architecture.interpretability_level",
    "interpretability|explainable ai",
    "可解释性",
    "解釈可能性",
    "해석 가능성",
    "интерпретируемость",
    "erklärbare ki",
    "interprétabilité",
    "interpretabilidad",
    "قابلية التفسير",
    "व्याख्येयता",
    "interpretabilidade",
  ],
  [
    "governance_regime.enforcement_capacity",
    "ai regulation|ai governance",
    "人工智能治理",
    "AI規制",
    "AI 규제",
    "регулирование ии",
    "ki-regulierung",
    "régulation de l’ia",
    "regulación de la ia",
    "حوكمة الذكاء الاصطناعي",
    "एआई विनियमन",
    "regulação da ia",
  ],
  [
    "economic_transformation.automation_displacement",
    "job displacement|labor automation",
    "就业替代",
    "雇用代替",
    "일자리 대체",
    "автоматизация труда",
    "arbeitsautomatisierung",
    "automatisation du travail",
    "automatización laboral",
    "أتمتة العمل",
    "श्रम स्वचालन",
    "automação do trabalho",
  ],
  [
    "technological_development.compute_scaling",
    "compute scaling|data center|datacenter",
    "数据中心",
    "データセンター",
    "데이터 센터",
    "центр обработки данных",
    "rechenzentrum",
    "centre de données",
    "centro de datos",
    "مركز البيانات",
    "डेटा सेंटर",
    "centro de dados",
  ],
];
for (const [code, fields] of Object.entries(regional)) {
  languages.push(code);
  packs.forEach((p, i) => p.push(fields[i]));
}
export type Doc = SignalItem & { language?: string };
export const norm = (s: string) =>
  s.normalize("NFKC").toLowerCase().replace(/[’]/g, "'");
const aliases = packs.map((p) => p.slice(1).flatMap((x) => norm(x).split("|")));
export function language(s: string) {
  if (/[ђјљњћџ]/iu.test(s)) return "sr";
  if (/[پچژگ]/u.test(s)) return "fa";
  if (/[א-ת]/u.test(s)) return "he";
  for (const [re, l] of [
    [/[ぁ-ヿ]/u, "ja"],
    [/[가-힣]/u, "ko"],
    [/[а-яё]/iu, "ru"],
    [/[\u0600-\u06ff]/u, "ar"],
    [/[\u0900-\u097f]/u, "hi"],
  ] as const)
    if (re.test(s)) return l;
  if (/\p{Script=Han}/u.test(s)) {
    const normalized = norm(s);
    const cjkHints = ["zh", "ja"].filter((code) => {
      const idx = languages.indexOf(code);
      return (
        idx >= 0 &&
        packs.some((p) =>
          norm(p[idx + 1])
            .split("|")
            .some((v) => normalized.includes(v)),
        )
      );
    });
    if (cjkHints.length === 1) return cjkHints[0];
    return "zh";
  }
  const hints = languages.filter((_, i) =>
    packs.some((p) =>
      norm(p[i + 1])
        .split("|")
        .some((v) => norm(s).includes(v)),
    ),
  );
  if (hints.length === 1) return hints[0];
  const scores = [
    "the and with for of this from to",
    "der die das und von für mit",
    "les des une du pour avec dans",
    "los del las una para con que",
    "os dos das uma com para não",
  ].map(
    (t) =>
      t.split(" ").filter((w) => (" " + norm(s) + " ").includes(" " + w + " "))
        .length,
  );
  return Math.max(...scores)
    ? ["en", "de", "fr", "es", "pt"][scores.indexOf(Math.max(...scores))]
    : "und";
}
export function concepts(s: string) {
  const t = norm(s);
  return aliases.flatMap((a, i) => (a.some((x) => t.includes(x)) ? [i] : []));
}
export function expanded(q: string) {
  return aliases.find((a) => a.includes(norm(q))) ?? [norm(q)];
}
export function matches(d: Doc, q: string) {
  const t = norm([d.title, d.content, d.source_name].join(" "));
  q = q.replace(/[“”]/g, '"').slice(0, 512);
  const tokens = q.match(/"[^"]*"|[()]|[^\s()]+/g) ?? [];
  let i = 0;
  function atom(): boolean {
    const raw = tokens[i++] ?? "";
    if (raw === "NOT") return !atom();
    if (raw === "(") {
      const ok = or();
      if (tokens[i] === ")") i++;
      return ok;
    }
    const [k, v] = raw.split(":");
    if (v && k === "domain")
      return (d.classifications ?? [d.classification]).includes(v);
    if (v && k === "source") return norm(d.source_name).includes(norm(v));
    if (v && k === "after") return (d.publication_date ?? "") >= v;
    if (v && k === "confidence")
      return d.confidence_score > Number(v.replace(">", ""));
    return expanded(raw.replaceAll('"', "")).some((x) => t.includes(x));
  }
  function and() {
    let a = atom();
    while (i < tokens.length && tokens[i] !== "OR" && tokens[i] !== ")") {
      if (tokens[i] === "AND") i++;
      const b = atom();
      a = a && b;
    }
    return a;
  }
  function or() {
    let a = and();
    while (tokens[i] === "OR") {
      i++;
      const b = and();
      a = a || b;
    }
    return a;
  }
  return !q.trim() || expanded(q).some((x) => t.includes(x)) || or();
}
const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
export const words = (s: string) =>
  Array.from(segmenter.segment(norm(s)))
    .filter(
      (w) =>
        w.isWordLike &&
        (w.segment.length >= 3 ||
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
            w.segment,
          )),
    )
    .map((w) => w.segment);
export function rank(
  docs: Doc[],
  q: string,
  cutoff: string,
  links: Record<string, string>,
) {
  const seen = new Set<string>();
  const rows = docs
    .map((d) => {
      const date = d.collection_date || d.created_at || "";
      const terms = words(d.title + " " + d.content);
      return {
        d,
        date,
        terms,
        set: new Set(terms),
        lang: d.language || language(d.title + " " + d.content),
        topics: concepts(d.title + " " + d.content),
        event: links[d.id] || eventKey(d),
      };
    })
    .filter((r) => !cutoff || (r.date && r.date.slice(0, 10) <= cutoff))
    .sort((a, b) => a.date.localeCompare(b.date));
  const avg =
    rows.reduce((n, r) => n + r.terms.length, 0) / (rows.length || 1) || 1;
  const query = words(q);
  const history = new Map<number, number[]>();
  const df = new Map<string, number>();
  const past = new Set<string>();
  for (const r of rows) for (const w of r.set) df.set(w, (df.get(w) ?? 0) + 1);
  return rows.map((r) => {
    const fresh = !seen.has(r.event);
    seen.add(r.event);
    const novelty =
      [...r.set].filter((w) => !past.has(w)).length / (r.set.size || 1);
    const day = Date.parse(r.date) / 86400000;
    const counts = r.topics.map((k) => history.get(k) ?? []);
    const recent = counts.map((a) => a.filter((t) => day - t <= 30).length);
    const prior = counts.map(
      (a) => a.filter((t) => day - t > 30 && day - t <= 60).length,
    );
    const emergence = counts.length
      ? Math.max(...counts.map((a) => 1 / (1 + a.length)))
      : 0;
    const acceleration = Math.max(
      0,
      ...recent.map((n, i) => (n - prior[i]) / (n + prior[i] + 1)),
    );
    const persistence = Math.max(
      0,
      ...counts.map((a) =>
        Math.min(1, new Set(a.map((t) => Math.floor(t / 7))).size / 4),
      ),
    );
    const reach = Math.min(
      1,
      new Set(r.topics.map((k) => packs[k][0].split(".")[0])).size / 3,
    );
    const impact = r.d.relevance_score;
    const priority = Math.round(
      100 *
        (0.25 * novelty +
          0.2 * emergence +
          0.15 * acceleration +
          0.15 * reach +
          0.15 * impact +
          0.1 * persistence),
    );
    if (fresh) {
      r.set.forEach((w) => past.add(w));
      if (Number.isFinite(day))
        for (const k of r.topics)
          history.set(k, [...(history.get(k) ?? []), day]);
    }
    const bm = query.reduce((sum, w) => {
      const tf = r.terms.filter((v) => v === w).length;
      return (
        sum +
        (Math.log(
          1 + (rows.length - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5),
        ) *
          tf *
          2.2) /
          (tf + 1.2 * (0.25 + (0.75 * r.terms.length) / avg))
      );
    }, 0);
    return {
      ...r,
      priority,
      novelty,
      emergence,
      acceleration,
      persistence,
      reach,
      impact,
      bm,
      fresh,
    };
  });
}

export function eventKey(d: Doc) {
  const doi = d.source_url?.match(/10\.\d{4,9}\/[^?#\s]+/i)?.[0];
  return doi
    ? "doi:" + doi.toLowerCase()
    : d.event_cluster_id || d.content_hash || d.id;
}
export function assess(
  rows: ReturnType<typeof rank>,
  notes: Record<string, Record<string, string>>,
) {
  const resolved = rows.filter((r) =>
    ["Confirmed", "Disconfirmed"].includes(notes[r.d.id]?.stage),
  );
  const confirmed = resolved.filter((r) => notes[r.d.id].stage === "Confirmed");
  const scored = resolved.filter(
    (r) =>
      notes[r.d.id].probability?.trim() &&
      Number(notes[r.d.id].probability) >= 0 &&
      Number(notes[r.d.id].probability) <= 1,
  );
  const brier = scored.reduce(
    (n, r) =>
      n +
      (Number(notes[r.d.id].probability) -
        (notes[r.d.id].stage === "Confirmed" ? 1 : 0)) **
        2,
    0,
  );
  return {
    reviewed: resolved.length,
    confirmed: confirmed.length,
    precision:
      rows.length >= 10 && rows.slice(0, 10).every((r) => resolved.includes(r))
        ? confirmed.filter((r) => rows.slice(0, 10).includes(r)).length / 10
        : null,
    recall: confirmed.length
      ? confirmed.filter((r) => rows.slice(0, 50).includes(r)).length /
        confirmed.length
      : null,
    brier: scored.length ? brier / scored.length : null,
  };
}
