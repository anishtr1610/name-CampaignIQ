"""Independent read-only audit: use source SQLite, not the agent's retrieval or metrics."""
import csv, json, sqlite3, re, math, operator
from pathlib import Path
from collections import defaultdict, Counter
from datetime import date,timedelta
ROOT=Path(__file__).resolve().parents[2]
DATA=ROOT/'dataset'
HERE=Path(__file__).resolve().parent
def load(name):
    with sqlite3.connect(f'file:{DATA/name}.sqlite?mode=ro',uri=True) as db:
        db.row_factory=sqlite3.Row
        return [dict(r) for r in db.execute('select * from '+name)]
def index(rows,key):
    result=defaultdict(list)
    for r in rows: result[r[key]].append(r)
    return result
def latest(rows,keys):
    return max(rows,key=lambda r:tuple(r[k] for k in keys),default=None)
def match(pattern,text): return re.search(pattern,text or '',re.I)
def eq(a,b): return a==b or (isinstance(a,(float,int)) and isinstance(b,(float,int)) and abs(a-b)<.011)
def cents(n): return round(n*100)
def fnum(x): return float(x or 0)
tables={n:load(n) for n in ('case_scopes','delivery_report','ads','outcome_reports','secondary_reports','ad_limits','ab_tests','video_segment_metrics')}
scopes=index(tables['case_scopes'],'case_id'); deliveries=index(tables['delivery_report'],'scope_id')
ads={a['ad_id']:a for a in tables['ads']}
outcomes=index(tables['outcome_reports'],'delivery_id'); secondary=index(tables['secondary_reports'],'delivery_id'); limits=index(tables['ad_limits'],'scope_id')
refs={}
for n,key in [('case_scopes','scope_id'),('delivery_report','delivery_id'),('ads','ad_id'),('outcome_reports','report_id'),('secondary_reports','report_id'),('ad_limits','limit_id'),('video_segment_metrics','segment_report_id'),('ab_tests','comparison_id')]:
    for r in tables[n]: refs.setdefault(r[key],[]).append(r)
ops={'<=':operator.le,'>=':operator.ge,'<':operator.lt,'>':operator.gt,'=':operator.eq,'==':operator.eq,'!=':operator.ne}
def audit(q,r,tr):
    errors=[]; review=[]; checks=Counter()
    def check(ok,msg,group):
        checks[group]+=1
        if not ok: errors.append(msg)
    cutoff=q['as_of']; question=q['question']; budget=cents(fnum(q['budget_usd']))
    block=bool(match('no partial blocks|full-budget alternatives',question))
    creative=bool(match('placement approval requires|cite the specific timestamp, image detail|check the actual|inspect the delivered',question))
    candidates={}; all_candidates=[]
    for s in scopes[q['case_id']]:
        for d in deliveries[s['scope_id']]:
            a=ads[d['ad_id']]
            if d['delivery_date']>cutoff or a['campaign_id']!=q['campaign_id'] or a['ad_source']!='campaign': continue
            o=latest([x for x in outcomes[d['delivery_id']] if x['reported_on']<=cutoff and x['event']==q['success_event'] and x['stage']=='outcome' and not match('operational dashboard',x['measurement_definition']) and (not match('latest signed seven-day reconciliation',question) or match('signed seven-day reconciliation',x['measurement_definition']))],['reported_on'])
            g=latest([x for x in secondary[d['delivery_id']] if x['reported_on']<=cutoff and x['metric']==q['secondary_metric']],['reported_on'])
            l=latest([x for x in limits[s['scope_id']] if x['ad_id']==a['ad_id'] and x['reported_on']<=cutoff and x['effective_on']<=cutoff],['effective_on','reported_on'])
            n=o['count'] if o else None; spend=d['spend_usd']; price=l['max_spend_usd'] if block and l else None if block else spend
            count=math.floor(cents(price)*n/cents(spend)) if block and price is not None and spend>0 and n is not None else None if block else n
            unit=float(q['outcome_value_usd']) if q['outcome_value_usd'] else None
            if unit is None:
                m=match(r'published and effective on ([\d-]+) are ([^.]+)',question)
                if m and m[1]<=cutoff:
                    for v,ad in re.findall(r'\$([\d.]+)(?: per qualifying unit)? for (ad_\d+)',m[2]):
                        if ad==a['ad_id']: unit=float(v)
                m=match(r'contribution is \$([\d.]+) per',l['reason'] if l else '')
                if m: unit=float(m[1])
            value=score=None
            if count is not None and price is not None and price>0:
                if q['objective']=='cost_per_outcome' and count>0: value=price/count; score=count/price
                elif q['objective']=='max_confirmed_outcomes': value=score=count
                elif q['objective']=='net_value' and unit is not None:
                    value=(count*(cents(unit)-cents(fnum(q['incentive_cost_usd'])))-cents(price))/100
                    score=value if block else value/price
            status='pending' if o and o['settles_on'] else 'unavailable' if value is None else 'projected' if block else 'confirmed'
            valid=g and g['numerator'] is not None and g['denominator'] and g['denominator']>0
            rate=100*g['numerator']/g['denominator'] if valid else None
            gs='pending' if g and g['settles_on'] else 'unavailable' if not valid else 'partial_window' if date.fromisoformat(d['delivery_date'])+timedelta(days=g['window_days'] or 0)>date.fromisoformat(cutoff) else 'confirmed'
            passes=ops[q['secondary_operator']](100*g['numerator'],fnum(q['secondary_limit_pct'])*g['denominator']) if gs=='confirmed' else None
            cap=min(s['max_spend_usd'] if s['max_spend_usd'] is not None else math.inf,l['max_spend_usd'] if l and l['max_spend_usd'] is not None else math.inf)
            if l and l['remaining_capacity'] is not None and not block and n and n>0: cap=min(cap,math.floor(l['remaining_capacity']*spend*100/n)/100)
            minimum=match(r'at least (\d+) confirmed outcomes',question)
            eligible=(s['eligible']==1 and cap>0 and not(l and l['remaining_capacity']==0) and n is not None and n>=int(minimum[1] if minimum else 1) and not o['settles_on'] and not match('rolling 14-day|review still open',o['measurement_definition']) and passes is True and score is not None and score>0 and (not block or price<=cap and cents(price)<=budget) and not creative and not (match("storefront image must run in full.*production is locked",question) and match("panchvati",question) and "nashik-scooping-parlour" in a["media_path"]))
            key=(s['scope_id'],a['ad_id'])
            all_candidates.append((key,(s,d,n,value,status,rate,gs,passes,g,cap,score,eligible,price,count)))
            candidates[key]=(s,d,n,value,status,rate,gs,passes,g,cap,score,eligible,price,count)
    metrics=r['decision_metrics_json']; keys=[(m['scope']['scope_id'],m['ad_variant_id']) for m in metrics]
    check(Counter(keys)==Counter(k for k,c in all_candidates if c[0]['eligible']),'candidate coverage mismatch','metrics')
    for m,k in zip(metrics,keys):
        if k not in candidates: continue
        s,d,n,v,st,rate,gs,p,g,cap,score,eligible,price,count=next((c for key,c in all_candidates if key==k and eq(c[1]['spend_usd'],m['spend_usd']) and eq(c[2],m['qualifying_outcomes'])),candidates[k])
        for actual,expected,label in [(m['spend_usd'],d['spend_usd'],'spend'),(m['qualifying_outcomes'],n,'count'),(m['primary']['value'],v,'primary value'),(m['primary']['status'],st,'primary status'),(m['secondary']['value'],rate,'rate'),(m['secondary']['status'],gs,'secondary status'),(m['secondary']['meets_limit'],p,'guardrail result'),(m['secondary'].get('numerator'),g['numerator'] if g else None,'numerator'),(m['secondary'].get('denominator'),g['denominator'] if g else None,'denominator'),(m['primary']['name'],q['objective'],'objective'),(m['secondary']['name'],q['secondary_metric'],'secondary name'),(m['secondary']['operator'],q['secondary_operator'],'operator'),(m['secondary']['limit'],fnum(q['secondary_limit_pct']),'threshold')]:
            check(eq(actual,expected),f'{k}: {label}: {actual} != {expected}','metrics')
        if block:
            check(eq(m.get('projected_outcomes'),count) and eq(m.get('reservation_usd'),price),f'{k}: block projection','metrics')
    pair=match(r'shared cap covers (ad_\d+) and (ad_\d+)',question)
    shared=sorted([(dt,float(v)) for dt,v in re.findall(r'shared cap published and effective on ([\d-]+) (?:was|is) \$([\d]+(?:\.\d+)?)',question,re.I) if dt<=cutoff],reverse=True)
    group=set(pair.groups()) if pair else set(); pool=cents(shared[0][1]) if shared else 0
    expected={}; room={}; left=budget
    for k,c in sorted(all_candidates,key=lambda x:(-(x[1][10] or 0),x[1][1]['delivery_id'])):
        if not c[11] or k in expected: continue
        s,d,*_=c; cap=c[9]; price=c[12]
        available=room.get(k[0],cents(s['max_spend_usd']) if s['max_spend_usd'] is not None else math.inf)
        amount=min(left,available,cents(cap) if math.isfinite(cap) else math.inf,pool if k[1] in group else math.inf)
        if block:
            if amount<cents(price): continue
            amount=cents(price)
        if amount<=0: continue
        expected[k]=amount; left-=amount; room[k[0]]=available-amount
        if k[1] in group: pool-=amount
        if not left or block or match('one more .* block',question): break
    allocations=r['allocations_json']; actual={}; usage=Counter()
    for a in allocations:
        k=(a['scope']['scope_id'],a['ad_variant_id']); amount=cents(a['allocation_usd'])
        check(k not in actual and amount>0 and k in candidates,f'invalid allocation {k}','constraints')
        actual[k]=amount; usage[k[0]]+=amount
        if k in candidates:
            c=next((c for key,c in all_candidates if key==k and c[11] and amount<=c[9]*100+.01),candidates[k]); check(c[11] and amount<=c[9]*100+.01,f'ineligible or over-cap allocation {k}','constraints')
            check(usage[k[0]]<=c[0]['max_spend_usd']*100+.01 if c[0]['max_spend_usd'] is not None else True,f'scope cap {k}','constraints')
    check(sum(actual.values())+cents(float(r['unallocated_budget_usd']))==budget and float(r['unallocated_budget_usd'])>=0,'budget conservation','constraints')
    check(actual==expected and cents(float(r['unallocated_budget_usd']))==left,f'priority allocation differs: actual={actual} expected={expected}','decision')
    for e in r['evidence_refs_json']:
        rid=e['source_id']; rs=refs.get(rid,[])
        if rid in (q['case_id'],q['campaign_id']): continue
        check(bool(rs),f'unknown evidence {rid}','evidence')
        if rs:
            check(any(x.get('reported_on',x.get('delivery_date',''))<=cutoff and x.get('effective_on','')<=cutoff for x in rs),f'future evidence {rid}','evidence')
    # Completed comparison references must exist by cutoff. Semantic judgments remain reviewable.
    for comp in r['comparisons_json']:
        raw=json.dumps(comp)
        for did in set(re.findall(r'delivery_\d+',raw)):
            check(did in refs and any(x.get('delivery_date','')<=cutoff for x in refs[did]),f'comparison delivery {did}','comparisons')
        for cid in set(re.findall(r'ab-test_\d+',raw)):
            check(cid in refs and any(x['reported_on']<=cutoff for x in refs[cid]),f'comparison assignment {cid}','comparisons')
        review.append('comparison interpretation/proposed design requires semantic review')
    if r['creative_recommendations_json'] or creative: review.append('creative interpretation requires visual/semantic review')
    if match('peer|benchmark',question): review.append('peer comparability requires semantic review')
    check(tr is not None and tr.get('case_id')==q['case_id'],'missing trace','trace')
    if tr:
        check(tr['request']==q,'trace request mismatch','trace')
        dec=tr['decision']
        for k in ['allocations_json','decision_metrics_json','creative_recommendations_json','comparisons_json','evidence_refs_json']:
            if k in dec: check(dec[k]==r[k],f'trace {k} mismatch','trace')
    return errors,sorted(set(review)),checks,len(candidates)
def main():
    requests={r['case_id']:r for r in csv.DictReader((DATA/'marketing_requests.csv').open(encoding='utf-8-sig'))}
    results=list(csv.DictReader((ROOT/'output.csv').open(encoding='utf-8-sig')))
    assert len(results)==500 and len({r['case_id'] for r in results})==500 and {r['case_id'] for r in results}==set(requests)
    traces={t['case_id']:t for t in map(json.loads,(HERE/'scored_traces.jsonl').open())}
    assert set(traces)==set(requests)
    report=['# Independent scored evaluation','', 'Read-only Python checker of the original SQLite evidence, report cutoffs, computed metrics, eligibility, caps, budget conservation, priority allocation, comparison references and trace presence. No scored answer key is supplied. REVIEW means additional qualitative assessment is not independently established; PASS means implemented checks passed, not official correctness.','']
    rows=[]; totals=Counter(); verdicts=Counter()
    for r in results:
        for k in list(r):
            if k.endswith('_json'): r[k]=json.loads(r[k])
        case=r['case_id']; errors,review,checks,n=audit(requests[case],r,traces.get(case))
        verdict='FAIL' if errors else 'REVIEW' if review else 'PASS'; verdicts[verdict]+=1; totals.update(checks)
        rows.append(f"- **{case} — {verdict}** | {n} candidates; {sum(checks.values())} checks; {len(r['allocations_json'])} funded; unallocated USD {r['unallocated_budget_usd']}. "+('; '.join(errors+review) or 'Source metrics, eligibility, spending and allocation priority agree.'))
    report += [f"Cases: {len(results)}. Verdicts: {dict(verdicts)}. Checks: {dict(totals)}.",'',*rows]
    (HERE/'evaluation.md').write_text('\n'.join(report)+'\n',encoding='utf-8')
    print(dict(verdicts),dict(totals))
    return int(verdicts['FAIL']>0)
if __name__=='__main__': raise SystemExit(main())
