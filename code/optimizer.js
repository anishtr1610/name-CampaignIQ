const cents=x=>Math.round(x*100)
function shared(q){
  const pair=q.question.match(/shared cap covers (ad_\d+) and (ad_\d+)/i)
  const terms=[...q.question.matchAll(/shared cap published and effective on ([\d-]+) (?:was|is) \$([\d]+(?:\.\d+)?)/gi)]
    .filter(m=>m[1]<=q.as_of).sort((a,b)=>b[1].localeCompare(a[1]))
  return {ads:pair?.slice(1)??[],balance:pair?cents(Number(terms[0]?.[2]??0)):Infinity}
}
function optimize(q,rows){
  let left=cents(Number(q.budget_usd))
  const pool=shared(q), room=new Map(), used=new Set(), funded=[]
  // Unit yield is constant within each divisible placement. Spend in
  // descending marginal yield, debiting each enclosing budget once.
  const candidates=rows.filter(r=>!r.reasons.length).sort((a,b)=>b.score-a.score||a.d.delivery_id.localeCompare(b.d.delivery_id))
  for(const r of candidates){
    const {scope_id:id,ad_id:ad}=r.d
    const key=id+'/'+ad
    if(used.has(key)) continue
    const available=room.get(id)??cents(r.s.max_spend_usd??Infinity)
    const grouped=pool.ads.includes(ad)
    let amount=Math.min(left,available,cents(r.cap),grouped?pool.balance:Infinity)
    if(r.block){
      if(amount<cents(r.price)) continue
      amount=cents(r.price)
    }
    if(amount<=0) continue
    funded.push({r,allocation:{ad_variant_id:ad,scope:{scope_id:id},allocation_usd:amount/100}})
    room.set(id,available-amount)
    used.add(key)
    left-=amount
    if(grouped) pool.balance-=amount
    if(!left||r.block||/one more .* block/i.test(q.question)) break
  }
  return {funded,left:left/100}
}
module.exports={optimize,shared}
