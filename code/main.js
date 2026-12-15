const fs=require('node:fs')
const {source,requests}=require('./evidence')
const {plan,output}=require('./engine')
function run(sample=false){
  const get=source()
  const batch=[]
  const retrieved=[]
  const plans=requests(sample).map(q=>{const e=get(q); if(!sample) retrieved.push(e); return plan(e,batch)})
  require('./analytics').enrich(batch)
  if(!sample && process.env.CAMPAIGNIQ_TRACE==="1"){
    const path=require("node:path"); const dir=path.join(__dirname,"evaluation");
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,"scored_traces.jsonl"),plans.map((p,i)=>JSON.stringify({case_id:p.case_id,request:retrieved[i].q,brief:retrieved[i].brief,retrieval:retrieved[i].rows,peers:retrieved[i].peers,analysis:batch[i].input,decision:p})).join("\n")+"\n");
  }
  return plans
}
if(require.main===module){
  if(process.argv[2]==='--samples') process.stdout.write(output(run(true)))
  else if(process.argv[2]==='--scored') fs.writeFileSync(require('node:path').join(__dirname,'../output.csv'),output(run()))
  else throw Error('Select --samples (stdout) or --scored (root output.csv)')
}
module.exports={run}
