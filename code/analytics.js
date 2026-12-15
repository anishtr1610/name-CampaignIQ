const {spawnSync}=require('node:child_process')
const {shared}=require('./optimizer')
let python=process.env.CAMPAIGNIQ_PYTHON
function calculate(inputs){
  const args=['-I','-X','utf8',require('node:path').join(__dirname,'analytics.py')]
  const options={input:JSON.stringify(inputs),encoding:'utf8',maxBuffer:32*1024*1024,windowsHide:true}
  for(const exe of python?[python]:['python3.12','python3','python']){
    const p=spawnSync(exe,args,options)
    if(p.error?.code==='ENOENT') continue
    if(p.error||p.status!==0) throw p.error||Error(p.stderr)
    python=exe
    return JSON.parse(p.stdout)
  }
  throw Error('Set CAMPAIGNIQ_PYTHON to a Python 3.12 executable')
}
function enrich(jobs){
  const results=calculate(jobs.map(j=>j.input))
  results.forEach(({notes,refs},i)=>{
    const plan=jobs[i].plan
    plan.rationale=[plan.rationale,...notes].join(' ')
    const ids=new Set(plan.evidence_refs_json.map(x=>x.source_id))
    for(const ref of refs) if(!ids.has(ref.source_id)){
      ids.add(ref.source_id)
      plan.evidence_refs_json.push(ref)
    }
  })
}
function analyze(plan,q,candidates,funded,batch){
  const amounts=new Map(funded.map(f=>[f.r,f.allocation.allocation_usd]))
  const rows=candidates.map(({a,tests,segments,...r},i)=>({...r,amount:amounts.get(candidates[i])??0}))
  const job={plan,input:{q,rows,pool:shared(q),left:plan.unallocated_budget_usd}}
  if(batch) batch.push(job)
  else enrich([job])
  return plan
}
module.exports={analyze,enrich}
