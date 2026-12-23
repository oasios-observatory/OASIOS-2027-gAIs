import {test} from "node:test";
import assert from "node:assert/strict";
import {packs,languages,language,rank,matches,assess,type Doc} from "../utils/discovery.ts";
const d=(title:string,id="1")=>({id,title,source_name:"journal",content:"",classification:"ai_capability",relevance_score:.6,confidence_score:.8,collection_date:"2025-02-01",publication_date:"2025-01-01"} as Doc);
test("each configured alias finds the mapped English term",()=>{
 for(const p of packs){assert.equal(p.length,languages.length+1);for(const word of p.slice(1).flatMap(t=>t.split("|")))assert.ok(matches(d(word),p[1].split("|")[0]),word)}
});
test("script detection and Boolean exclusions",()=>{
 assert.equal(language("半導体の研究"),"ja");
 assert.equal(language("再帰的自己改善"),"ja");
 assert.equal(language("AI安全性"),"ja");
 assert.equal(language("半導体"),"ja");
 assert.equal(language("半导体"),"zh");
 assert.equal(language("数据中心"),"zh");
 assert.ok(matches(d("自主智能体"),'("autonomous agent" OR robots) AND confidence:>0.7'));
 assert.ok(!matches(d("自主智能体 marketing"),'"autonomous agent" NOT marketing'));
});
test("date cutoff and cross-language DOI grouping",()=>{
 const docs=[d("人工智能安全"),d("AI safety","2")].map(t=>({...t,source_url:"https://doi.org/10.1234/X"}));
 assert.equal(rank(docs,"","2024-01-01",{}).length,0);
 const rows=rank(docs,"","",{});assert.equal(rows.filter(r=>r.fresh).length,1);
 assert.equal(assess(rows,{}).brier,null);
 assert.equal(assess(rows,{"1":{stage:"Confirmed",probability:"0.5"}}).brier,.25);
});
