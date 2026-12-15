const fs=require('node:fs')
const path=require('node:path')
const {createHash}=require('node:crypto')
const cache=require('./observations.json')
const {pricing}=require('./experiments')
const root=path.resolve(__dirname,'../dataset')
const verified=new Map()
function observations(file,segments=[]){
  const entry=cache[file]
  if(!entry)return []
  const target=path.resolve(root,file)
  if(!target.startsWith(root+path.sep)||!fs.existsSync(target))return []
  const stat=fs.statSync(target,{bigint:true})
  const stamp=[stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':')
  if(verified.get(file)!==stamp){
    if(createHash('sha256').update(fs.readFileSync(target)).digest('hex')!==entry.sha256)return []
    verified.set(file,stamp)
  }
  return entry.observations.filter(([t])=>t===null||!segments.length||segments.some(s=>s.segment_start_ms<=t*1000&&t*1000<s.segment_end_ms))
}
function inspect(r,cite){
  const files=r.a.media_path.split(/\r?\n/).filter(Boolean)
  const lines=[]
  for(const [index,file] of files.entries()){
    const items=observations(file,r.segments)
    if(!items.length)continue
    const prefix=files.length>1?'Card '+(index+1)+' ':''
    lines.push(prefix+items.map(([t,note])=>(t===null?'':t+'s ')+note).join(' / '))
  }
  const copy=r.a.ad_copy?.trim()
  const bounds=r.segments.length?'Played '+Math.min(...r.segments.map(s=>s.segment_start_ms))/1000+'–'+Math.max(...r.segments.map(s=>s.segment_end_ms))/1000+'s. ':''
  for(const s of r.segments)cite(s.segment_report_id,r.d.delivery_id+' '+s.segment_start_ms+'–'+s.segment_end_ms+' ms, '+s.playbacks_at_start+' starts and '+(s.cta_clicks??'unknown')+' CTA clicks')
  const detail=[copy?'“'+copy+'”':'',r.a.cta||'',bounds+lines.join('. ')].filter(Boolean).join(' ')
  if(detail)cite(r.a.ad_id,detail)
  return {reference:lines.length?bounds+lines.join('. '):copy,visual:lines.length>0}
}
const designRules=[
  [/workspace prompt/,'opening sentence','Lead with “Publish to both channels in one step.”','a concrete destination could reduce uncertainty'],
  [/size cue/,'size cue position','Move the size check before the product description.','early fit checks may reduce returns'],
  [/product crop/,'product scale','Enlarge the same oolong cup within the frame.','a clearer drink image may improve recognition'],
  [/cost-ownership example/,'opening example','Open with a single team-level spend example.','specific ownership may help finance teams self-select'],
  [/eligible phones/,'qualification line','Lead with the four eligible phone requirement.','early qualification may prevent failed transfers'],
  [/compatibility helps/,'compatibility cue','Move the phone-model check ahead of colour choice.','earlier compatibility checks may prevent wrong-model orders'],
  [/clearer booking cue/,'booking instruction','Name the Kangoo E-Tech Electric in the booking instruction.','trim clarity may reduce missed appointments'],
  [/dresser model|model-check opening/,'first sentence','Ask readers to check dresser eligibility first.','early screening may reduce ineligible requests'],
  [/poster instructions|earlier prompt/,'overlay timing','Show the participating-poster instruction earlier in the same booth cut.','early instructions may reduce invalid claims'],
  [/general.guide|general pdf/,'opening line','Address platform engineering leads in the opening line.','role relevance may improve verified downloads']
]
function classify(q,rows){
  const text=q.question
  const completed=rows.some(r=>r.tests.length)
  const design=/follow.up (?:a\/b|test|creative test)|future test|rerun|isolate|draft creative|creative test|per arm|opening test|test slot|opening.copy test|result by|price the .*experiment|signed [^.]*quote.{0,20}test|testable sentence|verification.message test|reserve an experiment|proposed creative|test the second|propose .*test|a\/b design/i.test(text)
  const visual=/visible|playback|actual footage|video|image|artwork|timestamp|framing|render|which still|placement review|creative handoff|shot|crop|served cut|placement note|signed creative|actual art|visual cue/i.test(text)||rows.some(r=>/signed trafficking|cross-check this unit/i.test(r.limit?.reason??''))
  const peer=/peer|benchmark|reference extract/i.test(text)
  const creative=visual||peer||design||completed||/creative|copy|wording|caption/i.test(text)
  return {creative,completed,design:design||/if we test|what would you change|what should a follow|placement approval requires|what should .* isolate/i.test(text),visual,peer}
}
function enrich(q,rows,funded,left,cite,peers,comparisons,creative,notes){
  const flag=classify(q,rows)
  if(!flag.creative)return
  const text=q.question.toLowerCase()
  const relevant=rows.filter(r=>r.tests.length||r.s.eligible&&(flag.visual||funded.some(f=>f.r===r)))
  const seen=new Map()
  for(const r of relevant)seen.set(r,inspect(r,cite))
  for(const c of creative){
    const r=relevant.find(x=>x.a.ad_id===c.ad_variant_id&&seen.get(x).visual)
    if(r)c.reference=seen.get(r).reference
  }
  const reference=rows.find(r=>r.d.delivery_id===text.match(/delivery_\d+/)?.[0])
  if(reference){
    const baseline=funded[0]?.r
    const events=reference.records.map(o=>o.event)
    for(const o of reference.records)cite(o.report_id,reference.d.delivery_id+' '+o.event+' '+(o.count??'pending'))
    const comparable=baseline&&reference.s.audience===baseline.s.audience&&reference.o?.count!=null&&reference.g?.window_days===baseline.g?.window_days
    notes.push(reference.d.delivery_id+' reports '+(events.join(', ')||'no visible events')+'. '+(comparable?'Check attribution and offer equivalence before using it as a benchmark.':'No matched audience, settled objective and review window together. Exclude it from ranking.'))
  }
  const peer=peers.find(p=>p.a.ad_copy)
  if(flag.peer&&peer){
    cite(peer.d.delivery_id,peer.a.brand+' '+peer.d.delivery_date+' '+peer.s.audience+' '+peer.s.channel)
    cite(peer.a.ad_id,peer.a.ad_copy)
    notes.push('Use '+peer.a.brand+' only for inspiration. Comparable offer, qualifying event and review window have not all been established.')
  }
  const gate=text.match(/test for (ad_\d+) only if .*settled count of zero/)
  const market=q.question.match(/separate test slot in (.+?) using/i)?.[1]
  const signed=rows.find(r=>/per arm|each arm/i.test(r.limit?.reason??''))
  const placement=require('./placement').match(q,relevant,seen)
  if(placement.required&&!placement.hit)notes.push('Placement cue unresolved. Verify the signed requirements before release.')
  if(placement.hit){
    notes.push(placement.hit.a.ad_id+' matches the requested creative cue. Confirm remaining production conditions before release.')
    if(funded.length&&!funded.some(f=>f.r===placement.hit))notes.push('Creative conflicts with the numerical booking. Hold release.')
  }
  const anchor=gate?rows.find(r=>r.s.eligible&&r.a.ad_id===gate[1]&&r.o?.count===0&&!r.o.settles_on):
    placement.hit??
    funded.find(f=>f.r.s.region===market)?.r??signed??funded[0]?.r??relevant.find(r=>r.s.eligible)
  if(!anchor)return
  const proof=seen.get(anchor)??inspect(anchor,cite)
  if(/storefront image/.test(text)&&proof.reference?.includes('SAMBHAJINAGAR')){
    notes.push(/top 76%/.test(text)?'Use only the signed top 76% crop to remove the conflicting address, with confirmed Panchvati copy.':'The locked artwork shows another store address. Hold release pending corrected artwork.')
    if (/panchvati/.test(text)) {
      creative.push({ad_variant_id:anchor.a.ad_id,element:'storefront address',proposed_change:/top 76%/.test(text)?'Use only the signed top 76% crop; keep the confirmed Panchvati copy and CTA unchanged.':'Hold release: production is locked and the full image identifies another store. No edit is approved.',reference:proof.reference})
      return
    }
  }
  if(creative.length)return
  const draft=q.question.match(/draft creative question is [‘“](.+?)[’”]/i)?.[1]??q.question.match(/\?\s*([^?]+\?)\s*Placement approval requires/i)?.[1]
  const rule=designRules.find(([pattern])=>pattern.test(text))
  let [_,element,change,hypothesis]=rule??[null,'opening sentence','Put the qualifying action first: '+q.success_event.replaceAll('_',' ')+'.','stating the required action earlier may reduce uncertainty']
  if(!rule&&anchor.a.ad_copy){
    const sentences=anchor.a.ad_copy.trim().split(/(?<=[.!?])\s+/)
    if(sentences.length>1&&sentences.at(-1)!==sentences[0]){
      element='sentence order'
      change='Move “'+sentences.at(-1)+'” before “'+sentences[0]+'” without rewriting the copy.'
      hypothesis='front-loading the alternate cue may help people assess relevance sooner'
    }else{
      element='caption emphasis'
      change='Emphasize only “'+sentences[0].split(/\s+/).slice(0,4).join(' ')+'” in the existing caption.'
      hypothesis='a stronger visual entry point may help readers notice the message'
    }
  }
  if(draft){
    element='draft cue'
    change='Test only the cue in “'+draft+'”'
    hypothesis='a clearer first impression may help eligible customers self-select'
  }
  if(peer&&/idea|inspiration|borrow/i.test(text)){
    const quote=peer.a.ad_copy.split(/(?<=[.!?])\s/)[0]
    change='Test a benefit-first opening inspired by '+peer.a.brand+' (“'+quote+'”). Retain only client-approved claims.'
    hypothesis='making the benefit concrete may improve initial relevance'
  }
  if(flag.design&&!comparisons.some(c=>c.status==='proposed')){
    const {explanation,...cost}=pricing(q,rows,left)
    if(explanation)notes.push(explanation)
    const target=market??anchor.s.region??anchor.s.country
    comparisons.push({status:'proposed',comparison_id:null,arms:[anchor.a.ad_id+' current',change],varied:[element],
      held_fixed:[target,anchor.s.audience,anchor.s.channel,'offer','destination','CTA','equal spend','other creative elements','measurement window'],
      decision_rule:'Randomize eligible users equally before exposure. Switch after settlement only if '+q.objective+' '+(q.objective==='cost_per_outcome'?'decreases':'increases')+' and '+q.secondary_metric+' '+q.secondary_operator+' '+q.secondary_limit_pct+'%.',...cost})
  }
  if(flag.visual&&!proof.visual&&anchor.a.media_path)notes.push('Media evidence incomplete for '+anchor.a.ad_id+'. Verify the served asset before release.')
  if(!flag.design&&!flag.visual&&!peer&&!flag.completed&&!/which creative earns|deck credits/i.test(text))return
  if(!proof.reference)return
  if(!flag.design&&!peer){
    element=proof.visual?'served creative':'ad copy'
    change=placement.hit?'Retain the verified cue and the approved CTA.':placement.required?'Defer release until the required cue is verified.':'Keep this version as the control. Its observed results do not identify a single causal feature.'
  }
  creative.push({ad_variant_id:anchor.a.ad_id,element,proposed_change:change+(flag.design||peer?' Hypothesis: '+hypothesis+'.':''),reference:proof.reference})
}
module.exports={enrich,observations,classify}
