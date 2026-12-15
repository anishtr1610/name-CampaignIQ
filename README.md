# CampaignIQ

Evidence-driven campaign budget decision support, built for HackerRank Orchestrate (December 2026).

CampaignIQ turns a campaign planner's budget, objective, eligibility requirements and cutoff-visible reporting evidence into an auditable allocation recommendation. It can withhold unsupported spend, compare ads and recommend creative or experimental follow-ups.

## Snapshot and results

This repository is a portfolio preparation of the available CampaignIQ v1 development snapshot, not a verified byte-for-byte copy of the later final HackerRank upload. It uses a deterministic Node.js engine, Python analytics and independent evaluation, and cached AI-assisted media observations. ChatGPT and Codex assisted development and testing.

On this snapshot, all 64 Node.js tests and 4 Python tests passed. Earlier regression milestones were 37/37 worked sample allocations and 270/270 candidate metric matches. The earlier 500-case evaluator reported 175 PASS, 325 REVIEW and no detected FAIL; these are local check results, not official accuracy or rankings. REVIEW means additional qualitative verification is needed.

## Architecture

```text
Campaign requests + SQLite evidence
        |
        v
Cutoff-aware evidence retrieval
        |
        v
Metric calculation -> eligibility and constraints
        |
        v
Deterministic budget optimizer
        |
        +-> Python analytical layer
        +-> Cached creative observations and A/B comparisons
        |
        v
CSV recommendations + scored traces
        |
        v
Independent evaluation
```

Key modules are `code/main.js` (entry point), `evidence.js`, `metrics.js`, `eligibility.js`, `optimizer.js`, `analytics.py`, `creative.js`, `experiments.js` and `code/evaluation/main.py`.

## Run locally

Requirements: Node.js 24, Python 3.12 and the original HackerRank challenge dataset. There are no third-party runtime packages or model API keys required. Obtain the dataset from the [official challenge repository](https://github.com/interviewstreet/hackerrank-orchestrate-december26) and place its unmodified `dataset/` folder beside `code/`. The third-party dataset and media assets are not redistributed here.

From this repository's root:

```sh
node --test code/evaluation/regression.js code/evaluation/analytics.test.js code/evaluation/creative.test.js
(cd code && python3 -B -m unittest discover -s evaluation)
node code/main.js --samples
CAMPAIGNIQ_TRACE=1 node code/main.js --scored
python3 code/evaluation/main.py
python3 code/evaluation/qualitative.py
```

On Windows Command Prompt, set the trace flag with `set CAMPAIGNIQ_TRACE=1` before running the scored command. See [implementation notes](code/README.md) for detailed setup and reproduction. Generated scored CSVs, transcripts, logs, case traces and local dataset assets are excluded from Git.

## Known limitations

- Free-text interpretation relies on pattern matching and is not guaranteed to generalize to paraphrased requests or unrecognized constraints.
- Greedy optimization is not guaranteed globally optimal with arbitrarily overlapping constraints.
- Limited observations of media are cached; unseen creatives and full audio require additional review.
- Small outcome counts can produce unstable historical performance estimates.
- The evaluator verifies implemented numerical and structural checks, not full semantic correctness.
- No external LLM inference occurs at runtime in this snapshot.

A future version should add structured LLM intent extraction, fail-closed validation, statistical uncertainty, broader media interpretation and independent semantic evaluation.

## Attribution

Challenge requirements, original starter material and dataset originate from the [HackerRank Orchestrate challenge repository](https://github.com/interviewstreet/hackerrank-orchestrate-december26). CampaignIQ is an AI-assisted hackathon implementation by Anish T R. No license or permission to redistribute the original dataset, branded assets or third-party materials is asserted.
