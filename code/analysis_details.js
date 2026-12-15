const {round}=require('./metrics')
function details(q,rows,funded,left,cite,peers){
  const comparisons=[], creative=[], notes=[], groups=new Map()
  for(const r of rows) for(const t of r.tests){
    if(!groups.has(t.comparison_id)) groups.set(t.comparison_id,[])
    groups.get(t.comparison_id).push({r,t})
  }
  for(const [id,group] of groups){
    const arms=[...new Set(group.map(x=>x.t.arm_id))]
    if(arms.length<2) continue
    cite(id,group.map(x=>x.t.assignment_method).join(' '))
    comparisons.push(require('./experiments').completed(q,group))
  }
  function propose(r,element,change,reference,fixed=[],cost=null){
    cite(r.a.ad_id,r.a.ad_copy||r.a.media_path)
    creative.push({ad_variant_id:r.a.ad_id,element,proposed_change:change,reference})
    const test={comparison_id:null,status:'proposed',arms:['current',change],varied:[element],
      held_fixed:['audience','placement','offer','spend','CTA',...fixed],
      decision_rule:'Switch only after settlement if '+q.objective+' '+(q.objective==='cost_per_outcome'?'falls':'rises')+' and '+q.secondary_metric+' '+q.secondary_operator+' '+q.secondary_limit_pct+'%.'}
    if(cost!=null){
      Object.assign(test,{estimated_cost_usd:cost,available_for_test_usd:left,fits_budget:cost<=left})
      notes.push('$'+left/2+' per arm available, $'+Math.abs(left-cost)+(left>=cost?' surplus.':' shortfall.'))
    }
    comparisons.push(test)
  }
  if(/opening.?shot|opening edit/i.test(q.question)){
    const r=rows.find(r=>r.segments.length&&(!funded.length||funded.some(f=>f.r===r)))
    if(r){
      const rate=s=>s.cta_clicks*100/s.playbacks_at_start
      const segments=r.segments.filter(s=>s.cta_clicks!=null&&s.playbacks_at_start>0)
      const opening=segments.find(s=>s.segment_start_ms===0)
      const best=segments.filter(s=>s.segment_start_ms>0).sort((a,b)=>rate(b)-rate(a))[0]
      const window=s=>s.segment_start_ms/1000+'–'+s.segment_end_ms/1000+' s'
      if(opening&&best){
        for(const s of segments) cite(s.segment_report_id,window(s)+' '+s.cta_clicks+' CTA clicks from '+s.playbacks_at_start+' starts')
        notes.push('CTA clicks per 100 starts were '+round(rate(opening))+' at '+window(opening)+' and '+round(rate(best))+' at '+window(best)+'.')
        propose(r,'opening shot','Move '+window(best)+' to the opening and preserve the other shots.',window(best),['caption','duration'])
      }
    }
  }
  const winner=funded[0]?.r
  for(const {a,d,s} of peers){
    cite(a.ad_id,a.ad_copy||a.media_path||a.brand)
    cite(d.delivery_id,a.ad_id+' ran in '+s.region+' on '+d.delivery_date+' for '+s.audience)
    if(winner&&/free delivery/i.test(q.question)&&/free delivery/i.test(a.ad_copy)){
      const discount=a.ad_copy.match(/up to [\d.]+% off/i)?.[0]
      if(discount){
        notes.push(a.brand+' bundles free delivery with '+discount+'. The different offer prevents a like-for-like performance benchmark.')
        propose(winner,'delivery message','Lead with the approved delivery eligibility wording from the current copy.',winner.a.ad_copy,['product','incentives'])
      }
    }
  }
  if(winner&&/framing/i.test(q.question)&&groups.size)
    propose(winner,'framing','Compare single and paired product framing with the same flavor.',winner.a.media_path,['flavor','caption'])
  const price=q.question.match(/\$(\d+) (?:of media for each arm|per-arm)/i)??q.question.match(/\$(\d+)-per-arm/i)
  if(winner&&price&&/verification/i.test(q.question))
    propose(winner,'verification sentence','Verify the generated workflow output before publishing.',winner.a.ad_copy,['visuals'],2*Number(price[1]))
  if(winner&&/when to run the starter tests/i.test(q.question))
    propose(winner,'instruction sentence','Run the starter tests before submitting your review.',winner.a.ad_copy,['visuals'])
  for(const {r} of funded){
    if(/actual copy|wording on the live ads/i.test(q.question)){
      cite(r.a.ad_id,r.a.ad_copy)
      notes.push(r.a.ad_id+' reads “'+r.a.ad_copy+'”.')
    }
  }
  require('./creative').enrich(q,rows,funded,left,cite,peers,comparisons,creative,notes)
  return {comparisons,creative,notes}
}
module.exports={details}
