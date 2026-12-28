import fs from "node:fs";
import path from "node:path";

function extractConst(src: string, name: string): number {
  const re = new RegExp(`const\\s+${name}\\s*=\\s*([0-9]+(?:\\.[0-9]+)?)`);
  const match = re.exec(src);
  if (!match) throw new Error(`Could not locate constant ${name} in server/parameterEngine.ts`);
  return Number(match[1]);
}

function logit(p: number): number {
  const c = Math.max(1e-6, Math.min(1 - 1e-6, p));
  return Math.log(c / (1 - c));
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

function boundedUpdate(prior: number, signedWeight: number, gain: number, cap: number): number {
  const raw = signedWeight * gain;
  const bounded = cap * Math.tanh(raw / cap);
  return sigmoid(logit(prior) + bounded);
}

function boundedLinear(prior: number, signedWeight: number, gain: number, cap: number): number {
  const raw = signedWeight * gain;
  const bounded = cap * Math.tanh(raw / cap);
  return prior + bounded;
}

const paramEngineSrc = fs.readFileSync(
  path.resolve(process.cwd(), "server/parameterEngine.ts"),
  "utf8"
);

const UNIT_GAIN = extractConst(paramEngineSrc, "BAYESIAN_UNIT_GAIN");
const UNIT_CAP = extractConst(paramEngineSrc, "BAYESIAN_LOG_ODDS_CAP");
const HORIZON_GAIN = extractConst(paramEngineSrc, "HORIZON_GAIN");
const HORIZON_CAP = extractConst(paramEngineSrc, "HORIZON_DELTA_CAP");
const PROD_GAIN = extractConst(paramEngineSrc, "PRODUCTIVITY_GAIN");
const PROD_CAP = extractConst(paramEngineSrc, "PRODUCTIVITY_DELTA_CAP");
const MAX_CAPTURE_SHARE = extractConst(paramEngineSrc, "DEFAULT_MAX_CAPTURE_SHARE");

const MULTIPLIERS = [0.5, 0.75, 1.0, 1.25, 1.5];
const SIGNED_WEIGHTS = [0.5, 1.0, 2.0, 4.0];

const nominalUnit = boundedUpdate(0.5, 1.0, UNIT_GAIN, UNIT_CAP);
const report = {
  method_label: "heuristic_log_odds_v1",
  legacy_scheme_id: "bounded_bayesian_log_odds_v1",
  constants: {
    unit_gain: UNIT_GAIN,
    unit_log_odds_cap: UNIT_CAP,
    horizon_gain: HORIZON_GAIN,
    horizon_delta_cap: HORIZON_CAP,
    productivity_gain: PROD_GAIN,
    productivity_delta_cap: PROD_CAP,
    default_max_capture_share: MAX_CAPTURE_SHARE,
  },
  unit_parameter_sensitivity_from_prior_0_5: MULTIPLIERS.map((m) => {
    const row: Record<string, number> = {
      multiplier: m,
      gain: Number((UNIT_GAIN * m).toFixed(3)),
      cap: Number((UNIT_CAP * m).toFixed(3)),
    };
    for (const w of SIGNED_WEIGHTS) {
      const varyGain = boundedUpdate(0.5, w, UNIT_GAIN * m, UNIT_CAP);
      const varyCap = boundedUpdate(0.5, w, UNIT_GAIN, UNIT_CAP * m);
      row[`w${w}_gain_shift`] = Number((varyGain - 0.5).toFixed(4));
      row[`w${w}_cap_shift`] = Number((varyCap - 0.5).toFixed(4));
    }
    return row;
  }),
  horizon_years_sensitivity_from_prior_12: MULTIPLIERS.map((m) => ({
    multiplier: m,
    w1_gain_years: Number(boundedLinear(12, 1.0, HORIZON_GAIN * m, HORIZON_CAP).toFixed(2)),
    w2_cap_years: Number(boundedLinear(12, 2.0, HORIZON_GAIN, HORIZON_CAP * m).toFixed(2)),
  })),
  productivity_sensitivity_from_prior_3_5: MULTIPLIERS.map((m) => ({
    multiplier: m,
    w1_gain_x: Number(boundedLinear(3.5, 1.0, PROD_GAIN * m, PROD_CAP).toFixed(2)),
    w2_cap_x: Number(boundedLinear(3.5, 2.0, PROD_GAIN, PROD_CAP * m).toFixed(2)),
  })),
  nominal_unit_w1_posterior: Number(nominalUnit.toFixed(4)),
};

console.log(JSON.stringify(report, null, 2));
