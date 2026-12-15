const {requests,source}=require('../evidence')
const {classify}=require('../creative')
const {run}=require('../main')
const get=source(),plans=run()
const counts={},review=[]
for(const [i,q] of requests().entries()){
  const {rows}=get(q),p=plans[i]
  const flags=classify(q,rows)
  const proposal=p.comparisons_json.find(c=>c.status==='proposed')
  const reasons=[]
  if(/conflicts with|locked artwork|cue unresolved|Media evidence incomplete/.test(p.rationale))reasons.push('production review')
  if(flags.design&&!proposal)reasons.push('conditional test deferred')
  if(flags.visual&&p.allocations_json.length===0)reasons.push('no rollout')
  if(reasons.length)review.push([q.case_id,...reasons])
  for(const [k,v] of Object.entries({...flags, recommendations:p.creative_recommendations_json.length>0,
    analyzed:p.comparisons_json.some(c=>c.status==='analyzed'),proposed:!!proposal,
    quoted:proposal?.estimated_cost_usd!=null,timed:proposal?.fits_deadline!=null,
    cueMatch:p.rationale.includes('matches the requested creative cue')})){
    if(v)counts[k]=(counts[k]??0)+1
  }
}
console.log(JSON.stringify({counts,review},null,2))
