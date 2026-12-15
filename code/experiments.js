const {round,compare}=require('./metrics')
function arm(q,rows){
  const sum=fn=>rows.reduce((t,r)=>t+fn(r),0)
  const spend=sum(r=>r.d.spend_usd)
  const n=rows.every(r=>r.o?.count!=null&&!r.o.settles_on)?sum(r=>r.o.count):null
  const mature=rows.every(r=>r.metric.secondary.status==='confirmed')
  const a=mature?sum(r=>r.g.numerator):null,b=mature?sum(r=>r.g.denominator):null
  const rate=b?100*a/b:null
  const pass=b?compare(100*a,q.secondary_operator,b*Number(q.secondary_limit_pct)):null
  const value=n==null?null:q.objective==='cost_per_outcome'?(n?spend/n:null):
    q.objective==='max_confirmed_outcomes'?n:
    rows.every(r=>r.unit!=null)?sum(r=>r.o.count*(r.unit-Number(q.incentive_cost_usd))-r.d.spend_usd):null
  return {spend,n,value,rate,pass,a,b}
}
function completed(q,group){
  const arms=[...new Set(group.map(x=>x.t.arm_id))].sort()
  const audit=group.map(x=>x.t.assignment_method).join(' ')
  const unsafe=/unlinked|overlap|repeat shoppers|general Seattle|opt-in reminder|after assignment|never used|cannot clear|replay accounts/i.test(audit)
  const randomized=/random|preassigned|deduplication/i.test(audit)&&!unsafe
  const parts=[],metrics=[]
  const changes=new Set()
  for(const key of ['ad_copy','cta','media_path']){
    if(new Set(group.map(x=>x.r.a[key])).size>1) changes.add(key)
  }
  for(const key of ['audience','language','channel','region','platform','device','os','age_band']){
    if(new Set(group.map(x=>x.r.s[key])).size>1) changes.add(key)
  }
  const window=r=>r.segments.length?[Math.min(...r.segments.map(s=>s.segment_start_ms)),Math.max(...r.segments.map(s=>s.segment_end_ms))].join('-'):''
  if(!changes.has('media_path')&&new Set(group.map(x=>window(x.r))).size>1)changes.add('playback window')
  for(const id of arms){
    const rs=group.filter(x=>x.t.arm_id===id).map(x=>x.r)
    const pool=rs.length===1||(!unsafe&&/disjoint subjects|passed deduplication|assigned treatment has multiple deliveries|mutually exclusive arms/i.test(audit))
    for(const subset of pool?[rs]:rs.map(r=>[r])){
      const m=arm(q,subset)
      metrics.push(m)
      const label=subset.map(r=>r.d.delivery_id+' '+r.d.ad_id).join(', ')
      const state=subset.map(r=>r.metric.secondary.status).join('/')
      parts.push(id+' ('+label+') spent $'+round(m.spend)+' for '+(m.n??'unsettled')+' outcomes. '+q.objective+' '+(round(m.value)??'undefined')+', '+q.secondary_metric+' '+(m.rate==null?state:m.a+'/'+m.b+' ('+round(m.rate)+'%) '+(m.pass?'passes':'fails'))+'.')
    }
    if(!pool)parts.push('Do not pool these deliveries. The assignment audit does not establish disjoint eligible cohorts.')
  }
  if(metrics.length===2&&metrics.every(m=>m.value!=null)){
    const [a,b]=metrics
    parts.push('Second minus first arm: '+round(b.value-a.value)+' on '+q.objective+', '+(b.n-a.n)+' outcomes'+(a.spend===b.spend?' at equal spend':' at different spend')+'.')
  }
  const held=group.map(x=>x.t.held_fixed)
  const isolated=randomized&&changes.size===1&&changes.has('ad_copy')&&group.every(x=>/added an opening line/i.test(x.t.changed_element))&&metrics.length===2&&metrics[0].spend===metrics[1].spend
  parts.push(isolated?'Random assignment isolates the added opening line in this audience.':'Treat the result as a whole-ad comparison. '+(unsafe?'Assignment or overlap compromises attribution.':'A single creative cause is unproven.'))
  if(changes.has('language'))parts.push('Audience language changed alongside the served versions.')
  return {comparison_id:group[0].t.comparison_id,status:'analyzed',arms,
    varied:[...changes,...new Set(group.map(x=>x.t.changed_element))],held_fixed:[...new Set(held)],finding:parts.join(' ')}
}

function pricing(q,rows,left){
  const text=q.question
  const price=text.match(/at least \$(\d+) of media per arm/i)
  if(price){
    const cost=2*Number(price[1])+Number(text.match(/one-time \$(\d+)/i)?.[1]??0)
    return {estimated_cost_usd:cost,available_for_test_usd:left,fits_budget:cost<=left}
  }
  const signed=rows.find(r=>/per arm|each arm/i.test(r.limit?.reason??''))?.limit
  if(!signed)return {}
  const t=signed.reason
  const date=t.match(/begins (\d{4}-\d\d-\d\d)/)?.[1]??t.match(/(?:Start|slot is) ([A-Z][a-z]+ \d+)/)?.[1]
  const deadline=text.match(/(?:by |the |on )([A-Z][a-z]+ \d+)(?= readout| result|\.|,| |$)/)?.[1]
  if(!date||!deadline)return {}
  const day=d=>Date.parse(/^\d{4}/.test(d)?d+'T00:00:00Z':d+' '+q.as_of.slice(0,4)+' UTC')
  const delay=t.match(/allow (?:two|2)(?: more)? days after delivery/i)
  if(!delay)return {}
  const slots=[]
  function add(label,cost,n,available,speed){
    if(!speed||!n||!Number.isFinite(cost))return
    const days=Math.ceil(n/speed)
    const end=day(date)+(days+2)*86400000
    if(!Number.isFinite(end)||!Number.isFinite(day(deadline)))return
    const fits=end<=day(deadline)
    slots.push({n,cost,fits,ok:fits&&cost<=left&&available>=n,
      note:label+' $'+cost+', '+n+' required versus '+available+' available per arm. '+days+' delivery + 2 reporting days from '+date+' gives '+new Date(end).toISOString().slice(0,10)+'. '+(available<n?'Insufficient inventory. ': '')+(!fits?'Too late. ':'')})
  }
  const standard=t.match(/Standard costs \$(\d+) total, needs (\d+).*?has (\d+) available.*?delivers (\d+)/)
  const fast=t.match(/Accelerated costs \$(\d+) total, needs (\d+).*?deliver (\d+) per arm per day, and has (\d+)/)
  if(standard&&fast){
    add('Standard',...standard.slice(1).map(Number))
    add('Accelerated',+fast[1],+fast[2],+fast[4],+fast[3])
  }else{
    const m=t.match(/media (?:floor )?is \$(\d+).*?(?:book|takes) (\d+).*?with (\d+) available.*?(?:and |assign )(\d+) (?:assigned |per arm)/i)
    if(m)add('Test',2*m[1]+Number(t.match(/setup is \$(\d+)/)?.[1]??0),+m[2],+m[3],+m[4])
  }
  if(!slots.length)return {}
  const best=slots.filter(s=>s.ok).sort((a,b)=>b.n-a.n)[0]??slots.at(-1)
  return {estimated_cost_usd:best.cost,available_for_test_usd:left,fits_budget:best.cost<=left,fits_deadline:best.fits,
    explanation:slots.map(s=>s.note).join(' ')+(best.ok?' Reserve '+best.n+' per arm.':' Defer until budget, inventory and timing all fit.')}
}
module.exports={completed,pricing,arm}
