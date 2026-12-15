const test=require('node:test')
const assert=require('node:assert/strict')
const {source,requests}=require('../evidence')
const {run}=require('../main')
const {observations,classify}=require('../creative')
const {pricing}=require('../experiments')
const get=source(),qs=requests(),plans=run(),samples=run(true)
const find=id=>plans.find(p=>p.case_id==='case_'+id)
const proposed=id=>find(id).comparisons_json.find(c=>c.status==='proposed')
const analyzed=id=>find(id).comparisons_json.find(c=>c.status==='analyzed')
test('asset hashes fail closed and clips retain original time',()=>{
  const cache=require('../observations.json')
  const file=Object.keys(cache).find(f=>f.includes('scheduled-pickup'))
  const first=observations(file,[{segment_start_ms:0,segment_end_ms:3900}])
  assert(first.some(([t])=>t===3.4))
  assert(first.every(([t])=>t<3.9))
  assert.deepEqual(observations('media/missing.jpg'),[])
  const still=Object.keys(cache).find(f=>f.includes('nashik'))
  assert(observations(still)[0][1].includes('SAMBHAJINAGAR'))
})
test('completed comparisons retain both recorded arms and identify confounds',()=>{
  let count=0
  for(const [i,q] of qs.entries()){
    const e=get(q)
    if(!classify(q,e.rows).completed)continue
    count++
    const c=plans[i].comparisons_json.find(c=>c.status==='analyzed')
    assert.equal(c.arms.length,2)
    for(const r of e.rows.filter(r=>r.tests.length))assert(c.finding.includes(r.d.delivery_id))
  }
  assert.equal(count,96)
  const c=samples.find(p=>p.case_id==='case_32').comparisons_json[0]
  assert.match(c.finding,/whole-ad/)
  assert.match(c.finding,/equal spend/)
})
test('pool only compatible cohorts and retain pending states',()=>{
  assert.match(analyzed(52).finding,/Do not pool/)
  assert.match(analyzed(161).finding,/113 outcomes/)
  assert.match(analyzed(58).finding,/unsettled/)
})
test('test price includes both arms and fee without spending the rollout balance',()=>{
  const c=proposed(121)
  assert.equal(c.estimated_cost_usd,60)
  assert.equal(c.available_for_test_usd,find(121).unallocated_budget_usd)
  assert.equal(c.fits_budget,c.available_for_test_usd>=60)
  assert(!('fits_deadline' in c))
  assert.equal(c.varied.length,1)
  assert.match(c.decision_rule,/Randomize/)
})
test('signed timing includes delivery and reporting, inventory stays independent',()=>{
  assert.equal(proposed(138).fits_deadline,true)
  assert.equal(proposed(426).fits_deadline,false)
  assert.match(find(459).rationale,/Insufficient inventory/)
  assert.equal(proposed(433).estimated_cost_usd,22)
  assert.equal(proposed(50).estimated_cost_usd,50)
  assert.deepEqual(pricing({question:'No quote'},[],43),{})
})
test('creative hypotheses preserve conditional zero gate and peer exclusion',()=>{
  for(const [i,q] of qs.entries()){
    const {rows,peers}=get(q)
    for(const a of plans[i].allocations_json)assert(!peers.some(r=>r.a.ad_id===a.ad_variant_id))
    const gate=q.question.match(/test for (ad_\d+) only if/)
    if(gate)assert.equal(plans[i].comparisons_json.some(c=>c.status==='proposed'),
      rows.some(r=>r.s.eligible&&r.a.ad_id===gate[1]&&r.o?.count===0&&!r.o.settles_on))
  }
})
test('actual asset observations and conditional crop restrictions',()=>{
  assert.match(find(638).rationale,/76% crop/)
  assert.match(find(639).rationale,/locked artwork/)
  assert(find(638).evidence_refs_json.some(x=>x.detail.includes('SAMBHAJINAGAR')))
})
