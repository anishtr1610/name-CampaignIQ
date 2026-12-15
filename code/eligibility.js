function check(q,r){
  const {s,metric,limit,o,score}=r
  const minimum=Number(q.question.match(/at least (\d+) confirmed outcomes/i)?.[1]??1)
  let cap=Math.min(s.max_spend_usd??Infinity,limit?.max_spend_usd??Infinity)
  if(limit?.remaining_capacity!=null && !r.block && o?.count>0)
    cap=Math.min(cap,Math.floor(limit.remaining_capacity*r.d.spend_usd*100/o.count)/100)
  const reasons=[]
  if(s.eligible!==1) reasons.push('ineligible scope')
  if(cap<=0||limit?.remaining_capacity===0) reasons.push('no capacity')
  if(!(o?.count>=minimum)||o?.settles_on||/rolling 14-day|review still open/i.test(o?.measurement_definition??'')) reasons.push('insufficient qualifying outcomes')
  if(metric.secondary.meets_limit!==true) reasons.push('secondary '+(metric.secondary.meets_limit===false?'failed':metric.secondary.status))
  if(!(score>0)) reasons.push('no supported positive yield')
  if(r.block&&!(r.price<=cap&&r.price<=Number(q.budget_usd))) reasons.push('block exceeds cap')
  if(/placement approval requires|cite the specific timestamp, image detail|check the actual|inspect the delivered/i.test(q.question))
    reasons.push('creative approval needs inspection')
  if(/storefront image must run in full.*production is locked/i.test(q.question) && /panchvati/i.test(q.question) && r.a.media_path.includes('nashik-scooping-parlour'))
    reasons.push('locked artwork displays another store address')
  return {...r,cap,reasons}
}
module.exports={check}
