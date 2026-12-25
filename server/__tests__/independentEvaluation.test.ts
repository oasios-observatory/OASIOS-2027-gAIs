import assert from "node:assert/strict";
import test from "node:test";
import {backtest} from "../../src/utils/backtest.ts";
import {adjudicate,blind,publication} from "../independentEvaluation.ts";
import type {ForesightScorecard} from "../../src/types.ts";

const card:ForesightScorecard={
  id:"x",domain:"research",question:"Will the milestone occur?",
  issued_date:"2024-01-01",created_at:"2024-01-01T12:00:00Z",
  target_date:"2024-03-01",updated_at:"2024-03-02T12:00:00Z",
  forecast_origin:"prospective",pre_registered:true,is_backfill:false,
  forecast_prob:.75,status:"resolved_yes",resolution_note:"https://example.org/result",brier_score:1,
};
test("historical scoring recomputes outcomes and excludes later knowledge",()=>{
  const rows=[card,{...card,id:"y",status:"resolved_no" as const},
    {...card,id:"early",target_date:"2024-02-01"},
    {...card,id:"late",entered_at:"2024-02-01T23:30:00-05:00"},
    {...card,id:"after",updated_at:"2024-04-01T00:00:00Z"},
    {...card,id:"backfill",is_backfill:true},
    {...card,id:"unsupported",resolution_note:null}];
  const result=backtest(rows,"2024-02-01","2024-03-31");
  assert.equal(result.scored,2);
  assert.equal(result.mean_brier,.3125);
  assert.equal(result.skill_vs_half,-.25);
  assert.equal(result.excluded.not_available_at_cutoff,1);
  assert.equal(result.excluded.resolution_outside_window,1);
  assert.equal(result.excluded.missing_evidence,1);
});
test("empty historical windows and invalid dates",()=>{
  assert.equal(backtest([],"2024-01-01","2024-03-01").mean_brier,null);
  assert.throws(()=>backtest([],"2024-02-30","2024-03-01"));
  assert.throws(()=>backtest([card,card],"2024-01-01","2024-03-01"));
});
const row={id:"secret-id",event:"event",source:"source",text:"Private source text",query:"alignment",language:"en",relevant:false,paths:[],split:"heldout" as const};
const a={...row,reviewer:"first"},b={...row,reviewer:"second",relevant:true};
test("blinding, reviewer identity, material locking and disagreement resolution",()=>{
  assert.equal(blind([a])[0].relevant,null);
  assert.ok(!("reviewer" in blind([a])[0]));
  assert.throws(()=>adjudicate([row],[a],[a]),/Distinct/);
  assert.throws(()=>adjudicate([row],[a],[b]),/Adjudication/);
  assert.throws(()=>adjudicate([row],[a],[{...b,text:"edited"}]),/Changed/);
  const final={...row,adjudication:"Evidence does not address the query"};
  const merged=adjudicate([final],[a],[b]);
  const report=publication(merged,"heldout");
  assert.equal(report.overall.agreement,0);
  assert.equal(report.overall.paired,1);
  assert.ok(!JSON.stringify(report).includes(row.text));
  assert.ok(!JSON.stringify(report).includes(row.id));
  assert.deepEqual(report,publication(merged,"heldout"));
});
