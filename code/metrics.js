// Half-even display rounding. Eligibility and ranking retain raw inputs.
function round(n){
  if(n==null) return null
  const scaled=n*100, floor=Math.floor(scaled)
  return (scaled-floor===0.5 && floor%2===0?floor:Math.round(scaled))/100
}
function compare(a,op,b){
  switch(op){
    case '<=': return a<=b
    case '>=': return a>=b
    case '<': return a<b
    case '>': return a>b
    case '=': case '==': return a===b
    case '!=': return a!==b
    default: throw Error('Unknown operator '+op)
  }
}
function terms(q,r){
  const text=q.question
  const block=/no partial blocks|full-budget alternatives/i.test(text)
  const price=block?r.limit?.max_spend_usd:r.d.spend_usd
  let unit=q.outcome_value_usd?Number(q.outcome_value_usd):null
  if(q.objective==='net_value'&&unit===null){
    const signed=text.match(/published and effective on ([\d-]+) are ([^.]+)/i)
    if(signed&&signed[1]<=q.as_of)
      for(const m of signed[2].matchAll(/\$([\d.]+)(?: per qualifying unit)? for (ad_\d+)/g))
        if(m[2]===r.a.ad_id) unit=Number(m[1])
    const value=r.limit?.reason.match(/contribution is \$([\d.]+) per/i)
    if(value) unit=Number(value[1])
  }
  return {block,price,unit}
}
function measure(q,r){
  const {o,g,d}=r, n=o?.count??null, spend=d.spend_usd
  const {block,price,unit}=terms(q,r)
  const count=block?(price!=null&&spend>0&&n!=null?Math.floor(price*100*n/Math.round(spend*100)):null):n
  let value=null, score=null
  if(count!=null&&price!=null&&price>0){
    switch(q.objective){
      case 'cost_per_outcome':
        if(count>0){value=price/count;score=count/price}
        break
      case 'max_confirmed_outcomes':
        value=count;score=count
        break
      case 'net_value':
        if(unit!=null){
          value=(count*(Math.round(unit*100)-Math.round(Number(q.incentive_cost_usd)*100))-Math.round(price*100))/100
          score=block?value:value/price
        }
        break
      default: throw Error(q.objective)
    }
  }
  const status=o?.settles_on?'pending':value==null?'unavailable':block?'projected':'confirmed'
  const valid=g?.numerator!=null&&g.denominator>0
  const end=new Date(d.delivery_date)
  end.setUTCDate(end.getUTCDate()+(g?.window_days??0))
  const partial=valid&&end.toISOString().slice(0,10)>q.as_of
  const state=g?.settles_on?'pending':!valid?'unavailable':partial?'partial_window':'confirmed'
  const threshold=Number(q.secondary_limit_pct)
  const pass=state==='confirmed'?compare(100*g.numerator,q.secondary_operator,threshold*g.denominator):null
  const metric={ad_variant_id:d.ad_id,scope:{scope_id:d.scope_id},spend_usd:spend,qualifying_outcomes:n,
    primary:{name:q.objective,unit:q.objective==='max_confirmed_outcomes'?'count':'USD',value:round(value),status},
    secondary:{name:q.secondary_metric,unit:'percent',value:valid?round(100*g.numerator/g.denominator):null,
      status:state,operator:q.secondary_operator,limit:threshold,meets_limit:pass}}
  Object.assign(metric.secondary,{numerator:g?.numerator??null,denominator:g?.denominator??null})
  if(block) Object.assign(metric,{projected_outcomes:count,reservation_usd:price??null})
  return {...r,metric,score,block,price,unit}
}
module.exports={measure,compare,round}
