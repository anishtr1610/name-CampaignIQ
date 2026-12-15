"""Second-pass evidence audit. No claim of independent visual or semantic correctness."""
import csv,json,re,hashlib,sqlite3
from collections import Counter,defaultdict
from pathlib import Path
from datetime import date,timedelta
P=Path(__file__).resolve().parent
D=P.parents[1]/'dataset'
def table(name):
 with sqlite3.connect(f'file:{D/name}.sqlite?mode=ro',uri=True) as db:
  db.row_factory=sqlite3.Row
  return [dict(r) for r in db.execute('select * from '+name)]
def group(rows,key):
 d=defaultdict(list)
 for r in rows:d[r[key]].append(r)
 return d
ads={a['ad_id']:a for a in table('ads')}
delivery={d['delivery_id']:d for d in table('delivery_report')}
out=group(table('outcome_reports'),'delivery_id')
secondary=group(table('secondary_reports'),'delivery_id')
tests=group(table('ab_tests'),'comparison_id')
scopes={s['scope_id']:s for s in table('case_scopes')}
req={q['case_id']:q for q in csv.DictReader((D/'marketing_requests.csv').open(encoding='utf-8-sig'))}
cache=json.loads((P.parent/'observations.json').read_text())
hashes={k:((D/k).is_file() and hashlib.sha256((D/k).read_bytes()).hexdigest()==v['sha256']) for k,v in cache.items()}
def close(a,b):return abs(float(a)-float(b))<.011
def latest(rows,cut):return max((x for x in rows if x['reported_on']<=cut),key=lambda x:x['reported_on'],default=None)
stats=Counter(); rows=[]
for row in csv.DictReader((P.parents[1]/'output.csv').open()):
 q=req[row['case_id']];cut=q['as_of'];errors=[]; notes=[]; count=Counter()
 refs={x['source_id'] for x in json.loads(row['evidence_refs_json'])}
 def check(ok,msg):
  stats['checks']+=1
  if not ok: errors.append(msg)
 for c in json.loads(row['creative_recommendations_json']):
  stats['creative']+=1;count['creative']+=1
  a=ads.get(c['ad_variant_id'])
  check(a is not None,'unknown creative ad')
  check(bool(c['element'] and c['proposed_change']),'empty creative recommendation')
  if a:
   check(c['ad_variant_id'] in refs,'uncited creative ad')
   ref=c.get('reference') or ''
   if ref:
    files=(a.get('media_path') or '').splitlines()
    observed=[(t,n) for f in files if hashes.get(f) for t,n in cache[f]['observations']]
    matched=[(t,n) for t,n in observed if n in ref]
    if matched: count['cached references matched']+=1
    elif ref.strip() in (a.get('ad_copy') or ''): count['copy references matched']+=1
    else: notes.append('creative reference needs direct media/text adjudication')
 for c in json.loads(row['comparisons_json']):
  stats[c['status']]+=1;count[c['status']]+=1
  check(len(c['arms'])>=2 and bool(c['varied']) and bool(c['held_fixed']),'missing comparison design fields')
  if c['status']=='proposed':
   check(c['comparison_id'] is None and bool(c.get('decision_rule')),'invalid proposed design')
   if 'estimated_cost_usd' in c:
    cost=c['estimated_cost_usd']; available=c['available_for_test_usd']
    check(close(available,row['unallocated_budget_usd']),'test budget not equal to unallocated budget')
    check(c['fits_budget']==(cost<=available),'test budget arithmetic')
    m=re.search(r'at least \$(\d+) of media per arm',q['question'],re.I)
    if m:
     fee=re.search(r'one-time \$(\d+)',q['question'],re.I)
     check(close(cost,2*int(m[1])+int(fee[1] if fee else 0)),'test cost differs from quoted price')
   notes.append('experiment hypothesis/feasibility needs semantic adjudication')
  else:
   group_=[x for x in tests[c['comparison_id']] if x['reported_on']<=cut]
   check(set(c['arms'])=={x['arm_id'] for x in group_},'assignment arm mismatch')
   found=set()
   for arm,label,spend,n in re.findall(r'(arm_\d+) \(([^)]+)\) spent \$([\d.]+) for (\d+|unsettled) outcomes',c['finding']):
    ids=re.findall(r'delivery_\d+',label);found.update(ids)
    check(all(any(t['delivery_id']==d and t['arm_id']==arm for t in group_) for d in ids),'arm delivery mismatch')
    check(close(spend,sum(delivery[d]['spend_usd'] for d in ids)),'arm spend mismatch')
    reports=[latest([x for x in out[d] if x['event']==q['success_event'] and x['stage']=='outcome' and 'operational dashboard' not in (x['measurement_definition'] or '').lower()],cut) for d in ids]
    settled=all(x and x['count'] is not None and not x['settles_on'] for x in reports)
    check((n=='unsettled') if not settled else (n!='unsettled' and int(n)==sum(x['count'] for x in reports)),'arm qualifying outcome mismatch')
   check(found=={t['delivery_id'] for t in group_},'completed comparison delivery coverage')
   notes.append('causal interpretation / cohort pooling needs semantic adjudication')
 if re.search('peer|benchmark',q['question'],re.I):
  count['peer']+=1;stats['peer']+=1
  for a in json.loads(row['allocations_json']):
   check(ads[a['ad_variant_id']]['ad_source']=='campaign','peer funded')
  notes.append('peer contextual comparability needs semantic adjudication')
 if count:
  verdict='CHECK FLAG' if errors else 'EVIDENCE CHECKED'
  stats[verdict]+=1;rows.append(f"- {row['case_id']} — {verdict}: {dict(count)}. "+'; '.join(errors+sorted(set(notes))))
summary=['# Supplementary qualitative evidence audit','', 'This is a second-pass structured review, not a human visual inspection or answer-key score. It validates cached asset identities, reference linkage, experiment arms, spend/counts, quoted simple costs and peer funding isolation. Unchecked semantic interpretation remains unresolved.','',f'Asset hashes verified: {sum(hashes.values())}/{len(hashes)}.',f'Counts: {dict(stats)}.','',*rows]
(P/'qualitative_report.md').write_text('\n'.join(summary)+'\n',encoding='utf-8')
print('\n'.join(summary[:6]))
