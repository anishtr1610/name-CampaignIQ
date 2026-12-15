"""Exact post-decision calculations using only the supplied evidence snapshot."""
from fractions import Fraction
from math import ceil, floor
import json
import re
import sys


def num(x):
    return Fraction(str(x))


def fmt(x):
    return f"{float(x):.2f}".rstrip("0").rstrip(".")


def money(x):
    return "$" + fmt(x)


def boundary(size, limit, op):
    cut = num(limit)*size/100
    return {"<=": floor(cut), "<": ceil(cut)-1,
            ">=": ceil(cut), ">": floor(cut)+1}[op]


def sensitivity(n, size, limit, op, changes=1):
    if size <= 0 or not 0 <= n <= size or changes < 0:
        raise ValueError("Invalid cohort")
    direction = 1 if op.startswith("<") else -1
    end = boundary(size, limit, op)
    stressed = n + direction*changes
    valid = 0 <= stressed <= size
    return dict(endpoint=end, margin=direction*(num(limit)-Fraction(100*n, size)),
                allowed=direction*(end-n), stressed=stressed,
                rate=Fraction(100*stressed, size) if valid else None,
                passes=direction*(end-stressed) >= 0 if valid else None)


def funnel(r, pattern):
    events = [x for x in r["records"] if x["stage"] == "funnel"
              and re.search(pattern, x["event"])]
    return max(events, key=lambda x: x["reported_on"], default=None)


def aggregate(rows):
    unique = {r["d"]["delivery_id"]: r for r in rows}.values()
    return (sum(r["o"]["count"] for r in unique),
            sum(num(r["d"]["spend_usd"]) for r in unique),
            sum(r["g"]["numerator"] for r in unique),
            sum(r["g"]["denominator"] for r in unique))


def name(r):
    return r["d"]["ad_id"] + " in " + (r["s"]["region"] or r["s"]["country"])


def cost(r):
    if r["o"] and r["o"]["count"] and not r["o"]["settles_on"]:
        return num(r["d"]["spend_usd"])/r["o"]["count"]


def capacity(rows, pool):
    scope, spent = {}, {}
    group = None if pool["balance"] is None else num(pool["balance"])/100
    for r in rows:
        s, a = r["d"]["scope_id"], r["d"]["ad_id"]
        amount = num(r["amount"])
        scope[s] = scope.get(s, 0) + amount
        spent[s,a] = spent.get((s,a), 0) + amount
        if a in pool["ads"]:
            group -= amount
    for r in rows:
        s, a = r["d"]["scope_id"], r["d"]["ad_id"]
        limits = {}
        if r["s"]["max_spend_usd"] is not None:
            limits["scope"] = num(r["s"]["max_spend_usd"])-scope[s]
        ad = (r["limit"] or {}).get("max_spend_usd")
        if ad is not None:
            limits["ad"] = num(ad)-spent[s,a]
        if (r["limit"] or {}).get("remaining_capacity") is not None and r["cap"] is not None:
            limits["capacity"] = num(r["cap"])-spent[s,a]
        if a in pool["ads"]:
            limits["shared"] = group
        yield r, limits


def capacity_notes(rows, pool, question, left):
    binding, available = [], []
    for r, limits in capacity(rows, pool):
        bounds = [k for k,v in limits.items() if v == 0]
        if bounds and r["amount"]:
            binding.append(name(r)+" ("+"/".join(bounds)+")")
        room = min(limits.values(), default=None)
        if not r["reasons"] and not r["block"] and (room is None or room>0):
            available.append((r,room))
        if ("reopen" in question and left and bounds==["ad"]
                and r["reasons"]==["no capacity"] and cost(r)):
            amount = min(left,limits.get("scope",left),limits.get("shared",left))
            yield f"If reopened, {name(r)} at {money(cost(r))} per outcome could absorb up to {money(amount)} with fresh approval."
    if binding:
        yield "Caps reached on "+", ".join(binding)+"."
    closed = sorted({r["s"]["region"] for r in rows if r["s"]["max_spend_usd"]==0 and r["s"]["region"]})
    if closed:
        yield "No scope capacity in "+", ".join(closed)+"."
    if re.search(r"another dollar|could still expand|additional funding|new money", question):
        if available:
            r, room = max(available, key=lambda pair: pair[0]["score"])
            yield "Send new funding to "+name(r)+" first"+(", up to another "+money(room) if room else " subject to capacity confirmation")+"."
        else:
            yield "No approved expansion capacity remains."


def analyze(payload):
    q, left = payload["q"], payload["left"]
    question = q["question"].lower()
    op, limit = q["secondary_operator"], num(q["secondary_limit_pct"])
    ceiling = op.startswith("<")
    endpoint = "maximum" if ceiling else "minimum"
    unit = "failures" if ceiling else "successes"
    if ceiling:
        for label in ("return","substitution","misroute","uninstall","late order"):
            if label in q["secondary_metric"].replace("_"," "):
                unit = label+"s"
                break

    def units(count):
        return {"successes":"success"}.get(unit,unit[:-1]) if count==1 else unit
    rows = [r for r in payload["rows"] if r["s"]["eligible"]]
    funded = [r for r in rows if r["amount"]]
    notes, refs = [], []

    def cite(event):
        refs.append(dict(source_id=event["report_id"], detail=event["delivery_id"]+" "+
                         event["event"]+" "+str(event["count"])+" on "+event["reported_on"]))

    stress = re.search(r"stress.test|additional return|second substitution|failed review|one more failure|reversed success", question)
    for r in funded:
        g, n = r["g"], r["o"]["count"]
        size = g["denominator"]
        if stress or re.search(r"cushion|headroom|how close|tolerable", question):
            x = sensitivity(g["numerator"], size, limit, op)
            text = (f"{name(r)} has a {fmt(x['margin'])} percentage-point cushion. "
                    f"The {endpoint} is {x['endpoint']} {units(x['endpoint'])} in {size}.")
            if stress and x["rate"] is not None:
                result = "passes" if x["passes"] else "fails"
                text += f" One hypothetical adverse change gives {x['stressed']}/{size} ({fmt(x['rate'])}%), which {result}."
                if x["passes"]:
                    text += f" Approval fails after {x['allowed']+1} adverse changes."
            notes.append(text)
        if "per $100" in question:
            notes.append(f"{name(r)} produced {fmt(n*100/num(r['d']['spend_usd']))} claims per $100.")
        if "attendance rates" in question:
            notes.append(f"{name(r)} attendance was {fmt(Fraction(100*(size-g['numerator']),size))}%.")
        if re.search(r"order starts|funnel conversion|form.submission",question):
            event = funnel(r, "form_submitted" if "form" in question else "order_started")
            if event and event["count"]:
                cite(event)
                notes.append(f"{name(r)} converted {n}/{event['count']} ({fmt(Fraction(100*n,event['count']))}%) to qualifying outcomes.")
        if r["unit"] is not None and q["objective"]=="net_value" and not r["block"]:
            contribution = num(r["unit"])-num(q["incentive_cost_usd"] or 0)
            spend = num(r["d"]["spend_usd"])
            net = contribution*n-spend
            text = f"{name(r)} netted {money(net/spend)} per dollar spent."
            if "reversed" in question:
                text += f" Reversing one would reduce net by {money(contribution)} to {money(net-contribution)}."
            notes.append(text)

    if funded and re.search(r"combined historical|one cost-per-download|weighted|pooled rate", question):
        n, spend, a, b = aggregate(funded)
        notes.append(f"Combined {money(spend)} for {n} outcomes ({money(spend/n)} each). Reviewed rate {a}/{b} ({fmt(Fraction(100*a,b))}%).")

    if left or re.search(r"capacity|cap binds|ad cap|shared cap|another dollar|could still expand|additional funding|new money",question):
        notes.extend(capacity_notes(rows,payload["pool"],question,left))

    gate = re.search(r"at least (\d+) confirmed outcomes",question)
    if gate:
        required = int(gate[1])
        for r in rows:
            n = (r["o"] or {}).get("count")
            if n is not None and n >= required:
                continue
            if n is None:
                text = f"{name(r)} lacks a settled count. Reconsider at {required} or more confirmed outcomes."
                due = (r["o"] or {}).get("settles_on")
                if due:
                    text += f" Settlement expected {due}, "+("after" if due>q["decision_deadline"] else "by")+" the deadline."
            else:
                text = f"{name(r)} has {n} confirmed outcomes and needs {required-n} more to reach {required}."
            if funded and q["objective"]=="cost_per_outcome" and cost(funded[0]):
                beat = floor(num(r["d"]["spend_usd"])/cost(funded[0]))+1
                text += f" At unchanged spend it would need at least {max(required,beat)} in total to qualify and beat the first booking on cost, subject to review and capacity."
            notes.append(text)

    zero = re.search(r"test for (ad_\d+) only if .*settled count of zero",question)
    if zero:
        for r in rows:
            if r["d"]["ad_id"] != zero[1]:
                continue
            o = r["o"]
            if o and o["count"]==0 and not o["settles_on"]:
                notes.append(name(r)+" has a settled zero. The requested follow-up test can proceed separately from rollout.")
            else:
                notes.append(name(r)+" has no settled zero. Defer the follow-up test.")

    for scope in dict.fromkeys(r["s"]["scope_id"] for r in rows):
        local = [r for r in rows if r["s"]["scope_id"]==scope]
        winner = next((r for r in local if r["amount"]),None)
        if local[0]["s"]["max_spend_usd"]==0:
            continue
        if re.search(r"most eligible fulfilled|volume leader|most confirmed|winner on fulfilled|most installs",question):
            by_install = "most installs" in question
            def volume(r):
                source = funnel(r,"install") if by_install else r["o"]
                return (source or {}).get("count") or 0
            leader = max(local,key=volume)
            g = leader["g"]
            if by_install and funnel(leader,"install"):
                cite(funnel(leader,"install"))
            if g and g["denominator"] and g["numerator"] is not None and leader["metric"]["secondary"]["status"]=="confirmed":
                size = g["denominator"]
                x = sensitivity(g["numerator"],size,limit,op)
                status = "fails" if x["allowed"]<0 else "passes"
                notes.append(f"{name(leader)} leads with {volume(leader)} {'installs' if by_install else 'outcomes'} and {status} the review at {g['numerator']}/{size}. The {endpoint} is {x['endpoint']} {units(x['endpoint'])}. Gap of {fmt(abs(x['margin']))} percentage points.")
            elif by_install:
                notes.append(f"{name(leader)} leads with {volume(leader)} installs but lacks a settled review.")
        if "blank" in question:
            zero = next((r for r in local if r["g"] and r["g"]["numerator"]==0 and r["metric"]["secondary"]["status"]=="confirmed"),None)
            if zero:
                notes.append(f"{name(zero)} has a confirmed zero in {zero['g']['denominator']} reviews. A blank cannot establish approval.")
        if not re.search(r"\bpending|unfinished|revisit|reconsider|blank|could become|would beat|rejected candidate|worst-case|volume leader|most eligible fulfilled",question):
            continue
        candidates = [r for r in local if r["reasons"] in (["secondary pending"],["secondary failed"]) and cost(r)]
        if not candidates:
            continue
        if re.search(r"volume leader|most eligible fulfilled",question):
            if leader not in candidates:
                continue
            r = leader
        else:
            r = min(candidates,key=lambda r:(r["g"]["settles_on"] is None,cost(r)))
        g = r["g"]
        size, due = g["denominator"],g["settles_on"]
        if not size:
            continue
        text = name(r)+(f" is pending until {due}. " if due else " failed review. ")
        if due and due>q["decision_deadline"]:
            text += "Expected after the deadline."
        else:
            count = boundary(size,limit,op)
            text += f"Reconsider only after confirmation with a {endpoint} of {count} {units(count)} in {size}."
            if winner and q["objective"]=="max_confirmed_outcomes":
                text += f" It recorded {r['o']['count']} outcomes versus {winner['o']['count']} for the booking."
            elif winner and cost(winner) and q["objective"]=="cost_per_outcome":
                better = cost(r)<cost(winner)
                text += f" At {money(cost(r))} versus {money(cost(winner))} per outcome it would "+("beat" if better else "not beat")+" the booking."
        notes.append(text)

    audit = re.search(r"fixed (\d+)-checkout cohort.*?(\d+) have been adjudicated.*?records (\d+) misroutes",question)
    if audit and ceiling:
        size, reviewed, n = map(int,audit.groups())
        if any(r["metric"]["secondary"]["status"]=="pending" and r["g"]["denominator"]==size for r in rows):
            x = sensitivity(n,size,limit,op,size-reviewed)
            notes.append(f"Pending audit bounds are {fmt(Fraction(n*100,size))}% to {fmt(x['rate'])}%. Up to {x['allowed']} additional misroutes are tolerable. The worst case "+("passes" if x["passes"] else "fails")+f". A confirmed count above {x['endpoint']} would breach the limit.")
    return dict(notes=notes,refs=refs)


if __name__ == "__main__":
    json.dump([analyze(p) for p in json.load(sys.stdin)],sys.stdout,allow_nan=False)
