const fs=require('node:fs')
const path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {read}=require('./csv')
const root=path.resolve(__dirname,'../dataset')
function index(rows,key){
  const map=new Map()
  for(const r of rows){
    const k=r[key]
    if(!map.has(k)) map.set(k,[])
    map.get(k).push(r)
  }
  return k=>map.get(k)??[]
}
function table(name,key){
  const db=new DatabaseSync(path.join(root,name+'.sqlite'),{readOnly:true})
  try{return index(db.prepare('SELECT * FROM '+name).all(),key)}
  finally{db.close()}
}
function latest(rows,date){
  return rows.reduce((a,b)=>!a||b[date]>a[date]?b:a,null)
}
function source(){
  const briefs=new Map()
  for(const file of fs.readdirSync(path.join(root,'campaign_briefs'))){
    const body=fs.readFileSync(path.join(root,'campaign_briefs',file),'utf8')
    briefs.set(body.match(/campaign_\d+/)[0],body)
  }
  const scopes=table('case_scopes','case_id'), deliveries=table('delivery_report','scope_id')
  const ads=table('ads','ad_id'), limits=table('ad_limits','scope_id')
  const outcomes=table('outcome_reports','delivery_id'), secondary=table('secondary_reports','delivery_id')
  const tests=table('ab_tests','delivery_id'), segments=table('video_segment_metrics','delivery_id')
  return q=>{
    const brief=briefs.get(q.campaign_id)
    if(!brief) throw Error('Missing brief '+q.campaign_id)
    const visible=r=>r.reported_on<=q.as_of
    const rows=[]
    for(const s of scopes(q.case_id)){
      for(const d of deliveries(s.scope_id)){
        const [a]=ads(d.ad_id)
        if(d.delivery_date>q.as_of || a?.campaign_id!==q.campaign_id || a.ad_source!=='campaign') continue
        const records=outcomes(d.delivery_id).filter(visible)
        const o=latest(records.filter(r=>r.stage==='outcome'&&r.event===q.success_event
          && !/operational dashboard/i.test(r.measurement_definition)
          && (!/latest signed seven-day reconciliation/i.test(q.question)||/signed seven-day reconciliation/i.test(r.measurement_definition))),'reported_on')
        const g=latest(secondary(d.delivery_id).filter(r=>visible(r)&&r.metric===q.secondary_metric),'reported_on')
        const active=limits(s.scope_id).filter(l=>l.ad_id===a.ad_id&&visible(l)&&l.effective_on<=q.as_of)
        const limit=latest(active.sort((x,y)=>y.reported_on.localeCompare(x.reported_on)),'effective_on')
        rows.push({s,d,a,o,g,limit,records,tests:tests(d.delivery_id).filter(visible),segments:segments(d.delivery_id).filter(visible)})
      }
    }
    // Keep external benchmarks out of the optimizer's candidate set.
    const peers=[]
    const extract=q.question.match(/delivery_\d+/)?.[0]
    if(extract||/peer|benchmark/i.test(q.question)){
      for(const s of scopes(null)) for(const d of deliveries(s.scope_id)){
        const [a]=ads(d.ad_id)
        if(a.campaign_id!==q.campaign_id||a.ad_source!=='peer'||d.delivery_date>q.as_of) continue
        if(extract?d.delivery_id!==extract:!rows.some(r=>r.s.region===s.region&&r.s.audience===s.audience)) continue
        peers.push({s,d,a,records:outcomes(d.delivery_id).filter(visible)})
      }
    }
    return {q,brief,rows,peers}
  }
}
const requests=(sample=false)=>read(path.join(root,(sample?'sample_':'')+'marketing_requests.csv'))
module.exports={source,requests,latest}
