const test=require('node:test')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {run}=require('../main')
const samples=run(true), scored=run(false)
const sample=id=>samples.find(p=>p.case_id==='case_'+id)
const says=(id,pattern)=>assert.match(sample(id).rationale,pattern)
function digest(rows){
  const values=rows.map(p=>[p.case_id,p.allocations_json,p.unallocated_budget_usd,p.decision_metrics_json])
  return createHash('sha256').update(JSON.stringify(values)).digest('hex')
}
test('Phase 1 sample decisions and metrics are unchanged',()=>{
  assert.equal(digest(samples),'9b8b510ede50ea2a5ba620f7fa53dbd6d96c303b27f55fd75e83856d06a981bf')
})
test('Scored decisions and metrics match reviewed production-lock baseline',()=>{
  assert.equal(digest(scored),'452262aedd75c8584d915daee5dc126204eee7861a8aa610c5670a030350ecaf')
})
test('return cushion and adverse scenario stay distinct',()=>{
  says('08',/2\.75 percentage-point cushion.*maximum is 1 return in 16.*hypothetical.*2\/16 \(12\.5%\).*fails/)
  assert.equal(sample('08').decision_metrics_json.find(m=>m.ad_variant_id==='ad_36'&&m.scope.scope_id==='scope_119').secondary.value,6.25)
})
test('floor equality and reversed success',()=>says('25',/minimum is 47 successes.*46\/50 \(92%\).*fails/))
test('volume leader gap and tolerable failures',()=>{
  says('11',/Northeast.*minimum is 23 successes.*12 percentage points/)
  says('03',/4\/23.*maximum is 1 /)
})
test('pending cheaper and dearer alternatives',()=>{
  says('04',/ad_15.*maximum of 6.*would not beat/)
  says('19',/ad_84.*maximum of 1.*would beat/)
})
test('settlement timing and missing versus zero',()=>{
  says('13',/after the deadline.*Northeast.*maximum of 1/)
  says('24',/confirmed zero in 30.*blank/)
})
test('capacity, marginal spend and blocked routes',()=>{
  says('10',/Texas first, up to another \$3/)
  says('31',/West Coast first, up to another \$7/)
  says('35',/If reopened.*\$3 per outcome.*\$20.*ad_76.*\(ad\)/)
  says('16',/scope\/ad/)
  assert.doesNotMatch(sample('26').rationale,/pending until/)
})
test('weighted metrics use summed counts',()=>{
  says('06',/Combined \$105 for 37 outcomes \(\$2\.84 each\)/)
  says('07',/2\/28 \(7\.14%\)/)
})
test('funnel conversion and sourced install leaders',()=>{
  says('20',/18\/52 \(34\.62%\)/)
  says('20',/20\/37 \(54\.05%\)/)
  assert(sample('20').evidence_refs_json.some(x=>x.detail.includes('first_app_order_started')))
  says('22',/48 installs but lacks a settled review/)
})
test('net contribution, reversal, attendance and claims',()=>{
  says('12',/\$5\.39 per dollar/)
  says('27',/reduce net by \$42 to \$578/)
  says('18',/92\.86%/)
  says('05',/41\.51 claims per \$100/)
})
test('rejected leaders and outcome gates require new evidence',()=>{
  says('03',/failed review.*maximum of 1.*19 outcomes versus 15/)
  assert.equal(scored.filter(p=>/lacks a settled count. Reconsider at \d+ or more confirmed outcomes/.test(p.rationale)).length,20)
  assert(!scored.some(p=>p.rationale.includes('null confirmed outcomes')))
  assert(scored.some(p=>p.rationale.includes('has a settled zero')))
  assert(scored.some(p=>p.rationale.includes('has no settled zero')))
})
test('unresolved routing bounds remain hypothetical',()=>{
  const audits=scored.filter(p=>p.rationale.includes('Pending audit bounds'))
  assert.equal(audits.length,2)
  assert(audits.some(p=>/0% to 2%.*worst case passes/.test(p.rationale)))
  assert(audits.some(p=>/1% to 3%.*worst case fails/.test(p.rationale)))
  for(const p of audits) assert(p.decision_metrics_json.some(m=>m.secondary.status==='pending'&&m.secondary.value===null))
})
test('signed storefront crop permits rollout but locked conflicting artwork does not',()=>{
 const crop=scored.find(p=>p.case_id==='case_638'),locked=scored.find(p=>p.case_id==='case_639')
 assert.equal(crop.allocations_json[0].allocation_usd,150)
 assert.match(crop.creative_recommendations_json[0].proposed_change,/keep the confirmed Panchvati copy and CTA unchanged/)
 assert.deepEqual(locked.allocations_json,[])
 assert.equal(locked.unallocated_budget_usd,150)
 assert.match(locked.creative_recommendations_json[0].proposed_change,/No edit is approved/)
})
