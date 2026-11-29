# Graph Report - fetch-desk  (2026-11-29)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 621 nodes · 1474 edges · 19 communities (17 shown, 2 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 46 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c536daf5`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- app.js
- checks.js
- core.test.mjs
- cli.mjs
- petshop/script.js
- scenarios.test.mjs
- compiler.js
- steps
- steps
- steps
- with
- i18n.js
- safety.test.mjs
- steps
- make_voices.py
- steps
- package.json
- voice.js
- list_guide.mjs

## God Nodes (most connected - your core abstractions)
1. `t()` - 34 edges
2. `run()` - 26 edges
3. `runQueue()` - 20 edges
4. `S()` - 19 edges
5. `now()` - 19 edges
6. `C()` - 18 edges
7. `esc()` - 17 edges
8. `makePetshop()` - 17 edges
9. `makeJudge()` - 16 edges
10. `route()` - 16 edges

## Surprising Connections (you probably didn't know these)
- `cond()` --indirect_call--> `describeCond()`  [INFERRED]
  web/app.js → src/core/runtime.js
- `openTrace()` --indirect_call--> `redact()`  [INFERRED]
  cli.mjs → src/scenarios/judge/checks.js
- `armKill()` --calls--> `KillSwitch`  [EXTRACTED]
  cli.mjs → src/core/killswitch.js
- `doTeach()` --calls--> `Recorder`  [EXTRACTED]
  web/app.js → src/core/recorder.js
- `shift()` --calls--> `replayer()`  [EXTRACTED]
  cli.mjs → src/core/agent.js

## Import Cycles
- None detected.

## Communities (19 total, 2 thin omitted)

### Community 0 - "app.js"
Cohesion: 0.06
Nodes (112): replayer(), act(), agentCase(), agentView(), answer(), answerText(), applyStatic(), approvalCard() (+104 more)

### Community 1 - "checks.js"
Cohesion: 0.06
Nodes (53): file, HARD, inspect(), AI, base64Attributes(), BLOCK, CANARY, checkMeta() (+45 more)

### Community 2 - "core.test.mjs"
Cohesion: 0.08
Nodes (42): backtests, cases, judgeRecipe, lat, median(), out, p95(), petRecipes (+34 more)

### Community 3 - "cli.mjs"
Cohesion: 0.07
Nodes (38): armKill(), costOf(), decode(), flag(), liveLLM(), monitor(), openTrace(), PRICE (+30 more)

### Community 4 - "petshop/script.js"
Cohesion: 0.11
Nodes (33): K, sha256Hex(), addDays(), daysBetween(), round2(), buildOrders(), CATALOG, CUSTOMERS (+25 more)

### Community 5 - "scenarios.test.mjs"
Cohesion: 0.08
Nodes (23): cfg, client, fresh, NEW, out, resultsFile, ROUTINE, runsFile (+15 more)

### Community 6 - "compiler.js"
Cohesion: 0.11
Nodes (31): bindArg(), brief(), compile(), contentWords(), describeBinding(), exactMatches(), explain(), formulaMatches() (+23 more)

### Community 7 - "steps"
Cohesion: 0.07
Nodes (27): concurrency, cancel-in-progress, group, environment, if, runs-on, steps, name (+19 more)

### Community 8 - "steps"
Cohesion: 0.08
Nodes (23): run_id, jobs, small, name, on, workflow_dispatch, permissions, actions (+15 more)

### Community 9 - "steps"
Cohesion: 0.09
Nodes (21): FETCH_FONTS, jobs, record, name, on, workflow_dispatch, permissions, contents (+13 more)

### Community 10 - "with"
Cohesion: 0.10
Nodes (20): jobs, test, name, on, pull_request, push, workflow_dispatch, permissions (+12 more)

### Community 11 - "i18n.js"
Cohesion: 0.11
Nodes (15): CONDS, date(), EXACT, LANG, line(), money(), MONTHS, MONTHS_EN (+7 more)

### Community 12 - "safety.test.mjs"
Cohesion: 0.14
Nodes (11): CLI, lat, N, out, s, call(), rpc(), srv (+3 more)

### Community 13 - "steps"
Cohesion: 0.11
Nodes (18): GRAPHIFY_BACKEND, runs-on, steps, jobs, graph, name, on, workflow_dispatch (+10 more)

### Community 15 - "steps"
Cohesion: 0.12
Nodes (16): jobs, run, name, on, workflow_dispatch, permissions, contents, runs-on (+8 more)

### Community 16 - "package.json"
Cohesion: 0.15
Nodes (12): description, engines, node, license, name, private, scripts, bench (+4 more)

### Community 17 - "voice.js"
Cohesion: 0.36
Nodes (6): next(), norm(), onTap(), queue, setSpeaking(), voice

## Knowledge Gaps
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `run()` connect `core.test.mjs` to `app.js`, `cli.mjs`, `petshop/script.js`, `scenarios.test.mjs`, `safety.test.mjs`?**
  _High betweenness centrality (0.019) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `runQueue()` (e.g. with `app.js` and `.write()`) actually correct?**
  _`runQueue()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.05697194131890044 - nodes in this community are weakly interconnected._
- **Why does `AuditLog` connect `cli.mjs` to `app.js`, `core.test.mjs`, `safety.test.mjs`, `scenarios.test.mjs`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `checks.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06095481670929241 - nodes in this community are weakly interconnected._
- **Why does `KillSwitch` connect `core.test.mjs` to `app.js`, `cli.mjs`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `core.test.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.08135593220338982 - nodes in this community are weakly interconnected._