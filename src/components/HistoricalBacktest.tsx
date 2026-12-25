import {useState} from "react";
import {backtest} from "../utils/backtest";
import {evaluateForecasts} from "../utils/forecastEvaluation";
import type {ForesightScorecard} from "../types";

export function HistoricalBacktest({cards}:{cards:ForesightScorecard[]}){
  const today=new Date().toISOString().slice(0,10);
  const [cut,setCut]=useState("");
  const [end,setEnd]=useState(today);
  let result:ReturnType<typeof backtest>|undefined;
  let evaluation:ReturnType<typeof evaluateForecasts>|undefined;
  let message="";
  try{
    if(cut&&end){
      result=backtest(cards,cut,end);
      evaluation=evaluateForecasts(cards,cut,end);
    }
  }
  catch(e){message=(e as Error).message;}
  return <details className="obs-card p-5 text-sm">
    <summary className="font-semibold">Historical backtest · prospective scorecards</summary>
    <p className="my-3">Evaluate registered forecasts available by the cutoff against later binary outcomes with evidence. The last update serves as the resolution date. Dates use UTC.</p>
    <div className="flex flex-wrap gap-4">
      <label>Forecast cutoff <input className="rounded border p-2" type="date" max={today} value={cut} onChange={e=>setCut(e.target.value)}/></label>
      <label>Evaluate through <input className="rounded border p-2" type="date" max={today} value={end} onChange={e=>setEnd(e.target.value)}/></label>
    </div>
    {message&&<p role="alert">{message}</p>}
    {result&&<div className="mt-4 space-y-2">
      <p>{result.scored} of {result.total} scored · Mean Brier {result.mean_brier?.toFixed(4)??"unavailable"} · Skill vs constant 0.5 forecast {result.skill_vs_half?.toFixed(3)??"unavailable"}</p>
      <p className="text-xs">Lower Brier scores are better. Positive skill beats the reference. Small samples limit interpretation.</p>
      {Object.entries(result.excluded).map(([reason,n])=><p key={reason}>{reason.replaceAll("_"," ")} · {n}</p>)}
      <button className="obs-secondary" onClick={()=>{
        const a=document.createElement("a");
        a.href=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:"application/json"}));
        a.download="backtest-"+cut+"-"+end+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
      }}>Export backtest JSON</button>
    </div>}
    {evaluation&&<ForecastEvaluation evaluation={evaluation}/>}
  </details>;
}

function metric(value:number|null){
  return value?.toFixed(3) ?? "—";
}

function interval(value:{lower:number;upper:number}|null){
  return value ? `[${metric(value.lower)}, ${metric(value.upper)}]` : "—";
}

function ForecastEvaluation({evaluation}:{evaluation:ReturnType<typeof evaluateForecasts>}){
  const {overall, calibration, resolution_coverage:coverage, ambiguity_sensitivity:ambiguity} = evaluation;
  function exportEvaluation(){
    const url=URL.createObjectURL(new Blob([JSON.stringify(evaluation,null,2)],{type:"application/json"}));
    const link=document.createElement("a");
    link.href=url;
    link.download=`forecast-evaluation-${evaluation.cutoff}-${evaluation.asOf}.json`;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }

  return <section className="mt-5 space-y-3 border-t pt-4">
    <h3 className="font-semibold">Forecast evaluation supplement</h3>
    <p>{evaluation.status === "descriptive"
      ? "Descriptive results for this window. Calibration and skill require independent prospective evidence."
      : "No scored prospective forecasts in this window."}</p>
    <p>Resolution coverage {coverage.scored} of {coverage.eligible} forecasts eligible before resolution checks
      {coverage.fraction === null ? "" : ` (${(coverage.fraction * 100).toFixed(1)}%)`}.</p>
    <p>Mean Brier {metric(overall.mean_brier)} {interval(overall.mean_brier_interval)} · Skill vs. fixed 0.5 reference {metric(overall.skill_vs_half)} {interval(overall.skill_interval)}</p>
    <p className="text-xs">Brackets show 95% pointwise Hoeffding intervals conditional on independent forecast outcomes. Forecasts about shared events can violate this assumption.</p>
    {overall.count>0&&<>
      <h4 className="font-semibold">Reliability</h4>
      <p>Mean forecast probability {metric(calibration.mean_forecast_probability)} · Observed yes rate {metric(calibration.observed_yes_rate)} · Weighted absolute bin gap {metric(calibration.weighted_absolute_bin_gap)}</p>
      <div className="flex flex-wrap items-start gap-4">
        <ReliabilityPlot bins={calibration.reliability_bins}/>
        <div className="min-w-0 flex-1 basis-64 overflow-x-auto">
          <table className="w-full text-left">
            <thead><tr><th scope="col">Probability bin</th><th scope="col">Count</th><th scope="col">Mean forecast</th><th scope="col">Yes rate [95% interval]</th></tr></thead>
            <tbody>{calibration.reliability_bins.map(bin=><tr key={bin.min_prob}>
              <th scope="row">[{bin.min_prob.toFixed(1)}, {bin.max_prob.toFixed(1)}{bin.includes_max ? "]" : ")"}</th>
              <td>{bin.count}</td><td>{metric(bin.mean_forecast_prob)}</td>
              <td>{metric(bin.empirical_yes_rate)} {interval(bin.empirical_yes_rate_interval)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </div>
      <h4 className="font-semibold">Forecast horizon</h4>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead><tr><th scope="col">Issue to target (days)</th><th scope="col">Count</th><th scope="col">Mean Brier [95% interval]</th><th scope="col">Skill vs. 0.5 [95% interval]</th></tr></thead>
          <tbody>{evaluation.horizon_breakdown.map(horizon=><tr key={horizon.min_days}>
            <th scope="row">{horizon.max_days === null ? `${horizon.min_days}+` : `${horizon.min_days}–${horizon.max_days}`}</th>
            <td>{horizon.count}</td><td>{metric(horizon.mean_brier)} {interval(horizon.mean_brier_interval)}</td>
            <td>{metric(horizon.skill_vs_half)} {interval(horizon.skill_interval)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
    {ambiguity.mean_brier_bounds&&<p>Assigning possible binary outcomes to {ambiguity.eligible_ambiguous} ambiguous forecasts with timely updates and references yields a combined mean Brier range of {interval(ambiguity.mean_brier_bounds)} across {ambiguity.combined_count} forecasts.</p>}
    <button className="obs-secondary" onClick={exportEvaluation}>Export forecast evaluation JSON</button>
  </section>;
}

function ReliabilityPlot({bins}:{bins:ReturnType<typeof evaluateForecasts>["calibration"]["reliability_bins"]}){
  const left = 42;
  const top = 12;
  const size = 112;
  const bottom = top + size;
  return <svg className="h-auto w-44 shrink-0" viewBox="0 0 176 160" role="img"
    aria-label="Reliability plot. Observed yes rate versus mean forecast probability by occupied bin. The dashed diagonal marks perfect calibration. Exact values appear in the adjacent table.">
    <path d={`M ${left} ${top} V ${bottom} H ${left + size}`} fill="none" stroke="currentColor"/>
    <line x1={left} y1={bottom} x2={left + size} y2={top} stroke="currentColor" strokeDasharray="4 3" opacity="0.55"/>
    <g fill="currentColor" fontSize="9">
      <text x={left - 10} y={top + 3}>1</text>
      <text x={left - 10} y={bottom + 3}>0</text>
      <text x={left + size - 2} y={bottom + 12}>1</text>
      <text x={left + size / 2} y="152" textAnchor="middle">Mean forecast probability</text>
      <text x="11" y={top + size / 2} textAnchor="middle" transform={`rotate(-90 11 ${top + size / 2})`}>Observed yes rate</text>
      {bins.map(bin => bin.mean_forecast_prob !== null && bin.empirical_yes_rate !== null &&
        <circle key={bin.min_prob} cx={left + size * bin.mean_forecast_prob}
          cy={bottom - size * bin.empirical_yes_rate} r="4"/>)}
    </g>
  </svg>;
}
