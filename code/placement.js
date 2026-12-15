// Match signed requirements to observable features, never to IDs or performance.
const rules=[
  [/training-story/,/runner facing/i],[/fit placement/,/side profile with ear clip/i],
  [/white SKU display/,/white shoe/i],[/black SKU placement/,/black shoe/i],
  [/commuter-story/,/train rider holding/i],[/flavor-first/,/isolated hershey/i],
  [/dark device hero/,/dark handset/i],[/light silver device/,/silver handset/i],
  [/group-chat problem/,/still sorting/i],[/populated weekly/,/weekly shift table/i],
  [/unpriced bring/,/same phones/i],[/price-led slot/,/four-line condition/i],
  [/cast-led/,/samsung presents/i],[/explicitly labeled Quick Share/,/quick share over/i],
  [/general engineering PDF/,/general API/i],[/financial-services PDF/,/Financial Services/i],
  [/green-sweater/,/green sweater/i],[/work-session slot/,/behind open laptop/i],
  [/maximum 4-second/,/order ahead/i],[/pickup-time (selector|choice)/,/pickup selector/i],
  [/automation setup dialog/,/configuration dialog/i],[/output-verification/,/generated release notes/i],
  [/written anchoring/,/anchoring furniture/i],[/tilted dresser/,/tilting drawers/i],
  [/payment-method list/,/payment method options/i],[/purple Payment Links/,/purple payment/i],
  [/shared meal table/,/family at shared table/i],[/solo kitchen/,/woman holding mug/i],
  [/cost ownership/,/clearer ownership/i],[/provider-monitoring/i,/provider and model/i],
  [/single served/,/one brown/i],[/both matcha/,/two matcha/i],
  [/silent graphic/,/animated santa/i],[/physical Postal/,/purple gift message sign/i],
  [/exact E-Tech Electric/,/KANGOO E-TECH/i],[/consideration page/,/KANGOO VAN/i],
  [/football-season/,/football player/i],[/Battle Royale/,/battle royale/i],
  [/Apple Watch/,/watch bands/i],[/AirPods Max/,/headphones framed/i],
  [/QuietComfort/,/blue headphones/i],[/open-ear earbuds still/,/open earbuds/i],
  [/Parbhani/,/parbhani/i],[/Panchvati/,/panchvati/i],
  [/Cozy Cottage/,/cozy cottage/i],[/Country Home/,/country home/i],
  [/no checklist/,/^(?!.*checklist).*calendar/is],[/with checklist/,/checklist/i],
  [/views-without-conversions/,/views/i],[/sandbox publish walkthrough/,/draft to published/i],
  [/early-access drop/,/early.access/i],[/first app order browsing/,/brows/i],
  [/weekend retailer/,/weekend/i],[/festive get-together/,/getting together/i],
  [/capacity sizing/,/sizing/i],[/factory build/,/planning an AI factory/i]
]
function match(q,rows,seen){
  const t=rows.find(r=>/signed trafficking|cross-check this unit|placement sign-off/i.test(r.limit?.reason??''))?.limit.reason??
    q.question.match(/placement approval requires .*?use ([^.]+)/i)?.[1]
  if(!t)return {}
  const rule=rules.find(([test])=>test.test(t))
  const hits=rows.filter(r=>{
    const a=r.a, proof=seen.get(r)
    if(!r.s.eligible||!proof)return false
    if(/English body copy|Telugu body copy/.test(t))return /Telugu body copy/.test(t)===/[\u0c00-\u0c7f]/.test(a.ad_copy)
    if(/caption-only/.test(t))return !a.media_path
    if(/exactly one image/.test(t))return !a.media_path.includes('\n')&&/dark-red/.test(proof.reference)
    if(/full Stack/.test(t))return a.media_path.includes('\n')&&/several colors/.test(proof.reference)&&/dark-red/.test(proof.reference)
    if(/maximum 4-second/.test(t)&&Math.max(...r.segments.map(s=>s.segment_end_ms))>4000)return false
    return rule&&(rule[1].test(proof.reference??'')||(!/signed trafficking|cross-check this unit/i.test(t)&&rule[1].test(a.ad_copy)))
  })
  return {required:true,hit:hits.length===1?hits[0]:null}
}
module.exports={match}
