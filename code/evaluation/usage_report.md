# Usage report — scored generation

Observed execution: 500 requests through Node.js 24.24.0 and the existing Python analytical bridge (Python 3.12.16). The scored run writes output.csv and 500 JSONL traces. Runtime uses local read-only SQLite and cached creative observations. No inference call is made in the runtime code.

| Measure | Actual scored generation |
|---|---:|
| External model calls | 0 |
| Input tokens billed by external models | 0 |
| Output tokens billed by external models | 0 |
| External model API cost | USD 0 |

Development assistant usage is separate: full original Codex development cost and hosted assistant token accounting are not available. Cached creative observations are based on earlier local frame inspection; no audio analysis. No new external runtime calls were made to fill qualitative gaps. The evaluator is deterministic and uses Python's standard library.
