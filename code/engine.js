const {measure}=require('./metrics')
const {check}=require('./eligibility')
const {optimize}=require('./optimizer')
const {csv}=require('./csv')
function plan({q,brief,rows,peers=[]},batch){
  const candidates=rows.map(r=>check(q,measure(q,r)))
  const {funded,left}=optimize(q,candidates)
  const refs=new Map()
  function cite(id,detail){if(id)refs.set(id,{source_id:id,detail})}
  cite(q.case_id,q.objective+' with $'+q.budget_usd+' as of '+q.as_of+' for '+q.success_event)
  cite(q.campaign_id,brief.split(/\r?\n/)[0].replace(/^# /,''))
  const metrics=[]
  for(const r of candidates){
    const {s,d,o,g,limit}=r
    cite(s.scope_id,[s.region??s.country,s.audience,s.channel,s.eligible?'eligible':'ineligible','cap '+(s.max_spend_usd??'unspecified')].join(', '))
    if(s.eligible) metrics.push(r.metric)
    if(s.eligible) cite(r.a.ad_id,r.a.ad_copy||r.a.media_path||r.a.brand)
    cite(d.delivery_id,d.ad_id+' in '+s.scope_id+' spent $'+d.spend_usd+' on '+d.delivery_date)
    if(o) cite(o.report_id,d.delivery_id+' '+o.event+' '+(o.count??'pending')+(o.settles_on?' due '+o.settles_on:'')+' '+(o.measurement_definition??''))
    if(g) cite(g.report_id,d.delivery_id+' '+g.metric+' '+(g.numerator??'unknown')+'/'+(g.denominator??'unknown')+' over '+g.window_days+' days'+(g.settles_on?' due '+g.settles_on:''))
    if(limit) cite(limit.limit_id,d.ad_id+' '+s.scope_id+' cap '+(limit.max_spend_usd??'unspecified')+'. '+limit.reason)
  }
  const {comparisons,creative,notes}=require('./analysis_details').details(q,candidates,funded,left,cite,peers)
  const lines=funded.map(({r,allocation})=>{
    const {primary:p,secondary:g}=r.metric
    let line=allocation.ad_variant_id+' in '+(r.s.region??r.s.country)+' earns $'+allocation.allocation_usd+' at '+p.name+' '+p.value+' ('+p.status+'), '+g.name+' '+g.value+'% '+g.operator+' '+g.limit+'%.'
    return line
  })
  if(!lines.length) lines.push(Number(q.budget_usd)?'Hold funds. '+[...new Set(candidates.flatMap(r=>r.reasons))].join(', ')+'.':'No rollout budget remains.')
  if(left) lines.push('$'+left+' remains outside supported placements.')
  const result={case_id:q.case_id,allocations_json:funded.map(f=>f.allocation),unallocated_budget_usd:left,
    decision_metrics_json:metrics,creative_recommendations_json:creative,comparisons_json:comparisons,
    evidence_refs_json:[...refs.values()],rationale:[...lines,...notes].join(' ')}
  return require('./analytics').analyze(result,q,candidates,funded,batch)
}
function output(plans){
  return csv(plans.map(p=>Object.fromEntries(Object.entries(p).map(([k,v])=>[k,k.endsWith('_json')?JSON.stringify(v):v]))))
}
module.exports={plan,output}
