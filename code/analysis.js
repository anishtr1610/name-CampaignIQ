const {read,csv}=require('./csv')
const fs=require('node:fs')
const rules={
  shared_cap:/shared cap/i, minimum:/at least \d+ confirmed/i,
  reservation:/full-budget|one more .* block|no partial blocks/i,
  approval:/placement approval|inventory note|sign.off|artwork|playback window|can go live|current traffic/i,
  benchmark:/benchmark|peer|reference extract|can we use/i,
  comparison:/A\/B|both .*arms|single creative edit|completed .*test|finished test/i,
  test_design:/follow.up|experiment|test |test\?|proposed creative|draft creative/i,
  timing:/deadline|days after|before .*cutoff/i,
  maturity:/settled|pending|blank|mature|zero/i,
  projection:/project|forecast|rounding down|confidence|uncertainty/i,
  breakdown:/breakdown|each approved market|two approved markets|by market/i,
  sensitivity:/additional return|second substitution|cushion|reversed|failed review/i,
  funnel:/installs|starts|submissions|playbacks|per 100/i,
  audit:/audit|denominator|reviewed cohort/i
}
const get=require('./evidence').source()
function constraints(q){
  const {rows}=get(q)
  const tags=new Set()
  for(const r of rows){
    if(!r.s.eligible) tags.add('excluded_scope')
    if(r.s.max_spend_usd!=null) tags.add('scope_limit')
    if(r.limit?.max_spend_usd!=null) tags.add('ad_limit')
    if(r.limit?.remaining_capacity!=null) tags.add('capacity')
    if(r.g?.settles_on||r.o?.settles_on) tags.add('pending')
    if(r.tests.length) tags.add('ab_records')
    if(r.segments.length) tags.add('segments')
    if(r.records.filter(x=>x.event===q.success_event).length>1) tags.add('snapshots')
    if(r.o?.measurement_definition) tags.add('defined_measurement')
  }
  return [...tags].sort().join('|')
}
for(const prefix of ['sample_','']){
  const rows=read('dataset/'+prefix+'marketing_requests.csv').map(q=>({
    case_id:q.case_id,objective:q.objective,evidence_flags:constraints(q),
    constraint:q.secondary_metric+' '+q.secondary_operator+' '+q.secondary_limit_pct+'%',
    operations:['scope_caps','cutoff','secondary_check',...Object.keys(rules).filter(k=>rules[k].test(q.question))].join('|')
  }))
  fs.writeFileSync(__dirname+'/'+prefix+'classification.csv',csv(rows))
  console.log(rows.length,Object.fromEntries(Object.keys(rules).map(k=>[k,rows.filter(r=>r.operations.split('|').includes(k)).length])))
}
