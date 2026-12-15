const assert=require('node:assert/strict')
const test=require('node:test')
const {requests,source}=require('../evidence')
const {plan,output}=require('../engine')
const {read}=require('../csv')
const {measure,compare}=require('../metrics')
const {shared}=require('../optimizer')
const get=source(), samples=requests(true)
const example=get(samples.find(q=>q.case_id==='case_08'))
test('case_08 retained orders and one-return stress',()=>{
  const p=plan(example)
  assert.deepEqual(p.allocations_json,[{ad_variant_id:'ad_36',scope:{scope_id:'scope_119'},allocation_usd:82}])
  assert.equal(p.unallocated_budget_usd,49)
  const m=p.decision_metrics_json.find(x=>x.ad_variant_id==='ad_36'&&x.scope.scope_id==='scope_119')
  assert.deepEqual([m.primary.value,m.secondary.value,m.secondary.limit,m.secondary.status],[3.4,6.25,9,'confirmed'])
  assert.match(p.rationale,/12\.5%.*fails/)
  for(const id of ['delivery_118','outcome-report_236','secondary-report_131'])
    assert(p.evidence_refs_json.some(r=>r.source_id===id))
})
const worked=read('dataset/sample_output.csv')
const key=m=>m.scope.scope_id+'/'+m.ad_variant_id
const sorted=xs=>xs.slice().sort((a,b)=>key(a).localeCompare(key(b)))
for(const q of samples) test(q.case_id+' worked placement, balance and metrics',()=>{
  const p=plan(get(q)), w=worked.find(w=>w.case_id===q.case_id)
  assert.deepEqual(sorted(p.allocations_json),sorted(JSON.parse(w.allocations_json)))
  assert.equal(p.unallocated_budget_usd,Number(w.unallocated_budget_usd))
  const actual=sorted(p.decision_metrics_json), expected=sorted(JSON.parse(w.decision_metrics_json))
  assert.equal(actual.length,expected.length)
  expected.forEach((m,i)=>assert.partialDeepStrictEqual(actual[i],m))
  const cited=new Set(p.evidence_refs_json.map(x=>x.source_id))
  for(const ref of JSON.parse(w.evidence_refs_json)) assert(cited.has(ref.source_id),ref.source_id)
  for(const k of ['creative_recommendations_json','comparisons_json'])
    assert.equal(p[k].length,JSON.parse(w[k]).length)
})
test('unknown, zero, partial window and raw comparisons',()=>{
  const r=example.rows.find(x=>x.g?.numerator===1)
  const result=(numerator,denominator,window_days=1)=>measure(example.q,{...r,g:{...r.g,numerator,denominator,window_days,settles_on:null}}).metric.secondary
  assert.equal(result(null,10).value,null)
  assert.equal(result(0,10).value,0)
  assert.equal(result(0,0).meets_limit,null)
  assert.equal(result(1,20,100).status,'partial_window')
  assert.equal(result(9001,100000).meets_limit,false)
  for(const op of ['<=','>=','=','==']) assert(compare(9,op,9))
  for(const op of ['<','>','!=']) assert(!compare(9,op,9))
})
test('cutoff excludes future data and rolling exports',()=>{
  const early=get({...example.q,as_of:'2026-04-28'})
  assert(!early.rows.find(r=>r.d.delivery_id==='delivery_118').o)
  const signed=requests().filter(q=>/latest signed seven-day/i.test(q.question))
  assert(signed.length)
  for(const q of signed) for(const r of get(q).rows.filter(r=>r.s.eligible))
    assert.match(r.o.measurement_definition,/signed seven-day/i)
})
test('CSV header, unique IDs, compact arrays and 37 records',()=>{
  const plans=samples.map(q=>plan(get(q)))
  const csv=output(plans)
  assert.equal(csv.split('\n')[0],require('node:fs').readFileSync('dataset/output.csv','utf8').trim())
  assert.equal(new Set(plans.map(p=>p.case_id)).size,37)
  for(const p of plans) for(const [k,v] of Object.entries(p)) if(k.endsWith('_json')) assert(Array.isArray(v)&&v.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))
})
test('signed blocks use historical yield, whole outcomes and net incentives',()=>{
  const cases=requests().filter(q=>/no partial blocks|full-budget alternatives/i.test(q.question))
  assert(cases.length)
  for(const q of cases){
    const e=get(q),p=plan(e)
    for(const m of p.decision_metrics_json){
      const r=e.rows.find(x=>x.d.scope_id===m.scope.scope_id&&x.d.ad_id===m.ad_variant_id)
      if(!r.limit||r.o?.count==null) continue
      const price=r.limit.max_spend_usd
      const n=Math.floor(price*r.o.count/r.d.spend_usd)
      assert.equal(m.projected_outcomes,n)
      if(q.objective==='net_value'){
        const unit=Number(r.limit.reason.match(/Contribution is \$([\d.]+)/i)[1])
        assert.equal(m.primary.value,Number((n*(unit-Number(q.incentive_cost_usd))-price).toFixed(2)))
      } else assert.equal(m.primary.value,n)
    }
  }
})
test('scored invariants, independent cap and settlement checks',()=>{
  const qs=requests()
  assert.equal(qs.length,500)
  const plans=require('../main').run(false)
  assert.equal(plans.length,qs.length)
  for(const [index,q] of qs.entries()){
    const e=get(q),p=plans[index], totals={}, pool=shared(q)
    assert.equal(p.case_id,q.case_id)
    let sum=0,group=0
    for(const a of p.allocations_json){
      const id=a.scope.scope_id
      const r=e.rows.find(x=>x.d.scope_id===id&&x.a.ad_id===a.ad_variant_id)
      assert(r.s.eligible&&r.o?.count>0&&r.g?.denominator>0&&r.g.numerator!=null)
      assert(r.o.reported_on<=q.as_of&&r.g.reported_on<=q.as_of)
      const rate=r.g.numerator*100/r.g.denominator
      assert(q.secondary_operator==='<='?rate<=Number(q.secondary_limit_pct):rate>=Number(q.secondary_limit_pct))
      assert(a.allocation_usd>0&&a.allocation_usd<=(r.limit?.max_spend_usd??Infinity))
      totals[id]=(totals[id]??0)+a.allocation_usd
      assert(totals[id]<=(r.s.max_spend_usd??Infinity))
      sum+=a.allocation_usd
      if(pool.ads.includes(a.ad_variant_id)) group+=a.allocation_usd
      if(/no partial blocks|full-budget alternatives/i.test(q.question)){
        assert.equal(a.allocation_usd,r.limit.max_spend_usd)
        assert.equal(p.allocations_json.length,1)
      }
    }
    assert(group*100<=pool.balance)
    assert.equal(sum+p.unallocated_budget_usd,Number(q.budget_usd))
  }
})
