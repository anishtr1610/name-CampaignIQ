# CampaignIQ • deterministic phase

Run from the checkout root with Node.js 24.11 or later in the Node 24 series and Python 3.12. Both use only standard libraries. Set CAMPAIGNIQ_PYTHON to an absolute interpreter path if python3.12, python3 and python are unavailable. Node may emit an experimental SQLite warning on stderr.

## Phase 2 analytics

The Node entry point batches cutoff-filtered evidence and settled allocations through analytics.js to analytics.py over UTF-8 standard input. The Python process runs in isolated mode, using rational arithmetic for comparisons and integer boundaries. It returns prose and supporting record references only. The bridge appends them to rationale and evidence_refs_json. Direct single-plan calls also run the analysis.

Use these commands from the repository root to run the baseline, integration and Python tests.

```powershell
node --test code/evaluation/regression.js code/evaluation/analytics.test.js
Push-Location code
python3.12 -B -m unittest discover -s evaluation
Pop-Location
```

The integration tests lock down the original allocation, balance and metric digests for both datasets. Update those expectations only after reviewing an intentional decision change. Hypotheticals assume a fixed reviewed cohort or unchanged observed spend. Pending dates are estimates. A passing worst-case bound does not release a pending placement. Additional funding suggestions assume existing commitments remain in place and do not alter current spend. Request matching is rule-based and only pools the selected cohorts when the question calls for an aggregate.

- `node code/analysis.js` regenerates classification.csv and sample_classification.csv in code/.
- `node --test code/evaluation/regression.js` checks the worked examples and scored invariants.
- `node code/main.js --samples` emits the 37 sample plans on stdout.
- `node code/main.js --scored` overwrites the root output.csv through the same run API. The current engine is a development baseline. Review limitations before using this command.

Use `require('./code/main').run(true)` for sample plans in memory or `run(false)` for scored plans. The engine never opens the worked output file. Only regression.js uses it.

## Decision model

Evidence is indexed from read-only SQLite connections. Each request has its own cutoff, budget and scope set. Only campaign deliveries can receive money. Reports are selected by stage, event or metric and publication date, excluding operational dashboard counts and honoring explicit signed reconciliation requirements. A report snapshot replaces earlier versions. The active limit is the latest effective record published by the cutoff, with publication date breaking ties.

The engine keeps pending counts distinct from zero. Rates use observed count pairs and decisions precede display rounding. For a positive remaining capacity without a direct currency conversion, the engine conservatively caps divisible spend at capacity times observed cost per qualifying outcome. Signed blocks already include capacity.

Divisible spend uses constant observed yield and a descending priority order. Cost efficiency uses outcomes per dollar. Historical net value uses net contribution per dollar. Confirmed-volume requests rank observed counts. Explicit indivisible blocks rank projected whole outcomes or total net contribution after incentives and media. The optimizer uses integer cents and debits the request, shared group and scope balances. The greedy method assumes the supplied simple budget groups. Arbitrary overlapping constraints or nonlinear response curves would require another optimizer.

## Classification and checks

Both classification files have one row per request. Objective and secondary constraint come directly from the input. Evidence flags describe visible database records. Operations are overlapping question-pattern tags and may miss paraphrases. An evidence flag indicates presence, not approval.

The 37 examples cover ordinary scope ranking, partial fills, ad-specific restrictions, failed and pending reviews, no-spend decisions, volume and net value, aggregate rates, sensitivity questions, peer creative, completed comparisons and priced follow-ups. Tests compare placements without array order, balances, the fields of every expected metric, required citation IDs and counts of creative and comparison objects. They do not grade the prose or guarantee causal validity.

## Phase boundaries

No model calls or media decoding occur in this phase. Creative approvals detected by the rules are deferred. Brief text is retrieved for context. The engine does not interpret every free-text condition, independently verify visual claims, fully assess peer comparability, pool multi-delivery experiments, or resolve every feasibility question. Test proposals cover selected question patterns. The regression suite is separate from the pending full trace evaluator and cost reporting workflow. No scored answer key is supplied.

## Phase 3 creative review

Run from the checkout root with the Phase 2 runtime. No API key, external model, media decoder or Python package is required at runtime.

- Run all Node tests with `node --test code/evaluation/regression.js code/evaluation/analytics.test.js code/evaluation/creative.test.js`. Run the Python tests as above.
- Run `node code/evaluation/coverage.js` for scored request counts and review IDs. Tags overlap and the request classifier uses language patterns.
- creative.js checks relative asset identity and SHA-256 against observations.json, memoizing verification by filesystem metadata. Entries contain only visual observations and original video seconds. A changed or missing file requires reinspection. The engine restricts frames to visible delivery segments where supplied. No decisions or performance reports enter this cache.
- During development Codex (GPT-6) reviewed local contact sheets of 37 stills and 62 frame samples across 24 video files, plus two full-size stills. Temporary Pillow 13.0.0 and imageio-ffmpeg 0.8.2 decoded local media. No audio review. Development token counts and cost are unavailable. CampaignIQ runtime model calls, input tokens, output tokens and API cost are all zero. No external inference fallback is configured.
- placement.js matches observed cues to signed requirements. A cue match alone is not clearance. Release warnings and zero rollouts require separate review. The existing numerical optimizer remains unchanged.
- experiments.js compares cutoff-filtered assigned deliveries, tests for roster evidence before pooling, and limits attribution to identifiable changes. Pricing supports the supplied media floors, fees, and signed inventory schedules with two reporting days. Inventory failures are explained separately from budget and deadline booleans. Experiment costs are separate from today's spend. Other wording or unseen media may require manual review.

## Submission reproduction and independent evaluation

Extract code.zip directly into a directory named code inside the original challenge checkout, alongside dataset/ (do not overwrite dataset). From the checkout root, run Node 24 and Python 3.12:

Linux/macOS:
```sh
CAMPAIGNIQ_TRACE=1 node code/main.js --scored
python3 code/evaluation/main.py
```
Windows Command Prompt:
```cmd
set CAMPAIGNIQ_TRACE=1
node code/main.js --scored
python code/evaluation/main.py
```

The first command regenerates output.csv and scored_traces.jsonl (500 actual case records); the evaluator regenerates evaluation/evaluation.md from raw SQLite and CSV. The independent evaluator supersedes the earlier pending-evaluator statement above. It validates metrics, caps, allocations, cutoff-visible records, referenced comparisons, and trace agreement, but does not independently grade creative prose, causal attribution, or all proposed experiments. It reports REVIEW where qualitative evidence requires assessment, not an official correct answer. The original 63 Node tests and four Python tests pass. See usage_report.md for scored usage.

Supplementary audit: run `python code/evaluation/qualitative.py` after scored generation to regenerate the qualitative evidence report. This checks source linkage, cached media hashes, completed experiment assignment and numerical evidence, simple quoted costing and peer funding isolation. Semantic review is not replaced by the structured audit.

Final visual/strategic review: evaluation/semantic_review.md documents direct inspection of all 99 cached sampled observations, distinct recommendation-pattern critique, and the intentional production-lock correction. The scored numerical digest was updated only after comparing prior and corrected CSVs: only the locked artwork case changes allocation. The 64 Node and 4 Python tests pass.
