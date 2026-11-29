# Graph Report - fetch-desk  (2026-11-29)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 622 nodes · 1478 edges · 17 communities (16 shown, 1 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 46 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f7e8a375`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- app.js
- checks.js
- cli.mjs
- core.test.mjs
- compiler.js
- t
- steps
- steps
- steps
- with
- safety.test.mjs
- steps
- make_voices.py
- steps
- server.mjs
- package.json
- voice.js

## God Nodes (most connected - your core abstractions)
1. `t()` - 34 edges
2. `run()` - 26 edges
3. `runQueue()` - 20 edges
4. `S()` - 19 edges
5. `now()` - 19 edges
6. `C()` - 18 edges
7. `esc()` - 18 edges
8. `makePetshop()` - 17 edges
9. `makeJudge()` - 16 edges
10. `route()` - 16 edges

## Surprising Connections (you probably didn't know these)
- `openTrace()` --indirect_call--> `redact()`  [INFERRED]
  cli.mjs → src/scenarios/judge/checks.js
- `cond()` --indirect_call--> `describeCond()`  [INFERRED]
  web/app.js → src/core/runtime.js
- `armKill()` --calls--> `KillSwitch`  [EXTRACTED]
  cli.mjs → src/core/killswitch.js
- `doTeach()` --calls--> `Recorder`  [EXTRACTED]
  web/app.js → src/core/recorder.js
- `shift()` --calls--> `verify()`  [EXTRACTED]
  cli.mjs → src/core/audit.js

## Import Cycles
- None detected.

## Communities (17 total, 1 thin omitted)

### Community 0 - "app.js"
Cohesion: 0.06
Nodes (83): out, verify(), act(), agentCase(), answer(), applyStatic(), audit, barLive() (+75 more)

### Community 1 - "checks.js"
Cohesion: 0.05
Nodes (63): file, HARD, inspect(), K, sha256Hex(), AI, base64Attributes(), BLOCK (+55 more)

### Community 2 - "cli.mjs"
Cohesion: 0.05
Nodes (44): cfg, client, fresh, NEW, out, resultsFile, ROUTINE, runsFile (+36 more)

### Community 3 - "core.test.mjs"
Cohesion: 0.08
Nodes (44): backtests, cases, judgeRecipe, lat, median(), out, p95(), petRecipes (+36 more)

### Community 4 - "compiler.js"
Cohesion: 0.07
Nodes (53): bindArg(), brief(), compile(), contentWords(), describeBinding(), exactMatches(), explain(), FILTERS (+45 more)

### Community 5 - "t"
Cohesion: 0.08
Nodes (50): agentView(), answerText(), approvalCard(), auditRow(), btView(), chip(), cond(), condEditor() (+42 more)

### Community 6 - "steps"
Cohesion: 0.07
Nodes (27): concurrency, cancel-in-progress, group, environment, if, runs-on, steps, name (+19 more)

### Community 7 - "steps"
Cohesion: 0.08
Nodes (23): run_id, jobs, small, name, on, workflow_dispatch, permissions, actions (+15 more)

### Community 8 - "steps"
Cohesion: 0.09
Nodes (21): FETCH_FONTS, jobs, record, name, on, workflow_dispatch, permissions, contents (+13 more)

### Community 9 - "with"
Cohesion: 0.10
Nodes (20): jobs, test, name, on, pull_request, push, workflow_dispatch, permissions (+12 more)

### Community 10 - "safety.test.mjs"
Cohesion: 0.14
Nodes (11): CLI, lat, N, out, s, call(), rpc(), srv (+3 more)

### Community 11 - "steps"
Cohesion: 0.11
Nodes (18): GRAPHIFY_BACKEND, runs-on, steps, jobs, graph, name, on, workflow_dispatch (+10 more)

### Community 13 - "steps"
Cohesion: 0.12
Nodes (16): jobs, run, name, on, workflow_dispatch, permissions, contents, runs-on (+8 more)

### Community 14 - "server.mjs"
Cohesion: 0.17
Nodes (13): audit, callTool(), inputSchema(), kill, listTools(), load(), pending, ready (+5 more)

### Community 15 - "package.json"
Cohesion: 0.15
Nodes (12): description, engines, node, license, name, private, scripts, bench (+4 more)

### Community 16 - "voice.js"
Cohesion: 0.36
Nodes (6): next(), norm(), onTap(), queue, setSpeaking(), voice

## Knowledge Gaps
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `run()` connect `core.test.mjs` to `app.js`, `cli.mjs`, `compiler.js`, `safety.test.mjs`, `server.mjs`?**
  _High betweenness centrality (0.019) - this node is a cross-community bridge._
- **Are the 3 inferred relationships involving `runQueue()` (e.g. with `app.js` and `.write()`) actually correct?**
  _`runQueue()` has 3 INFERRED edges - model-reasoned connections that need verification._
- **Should `app.js` be split into smaller, more focused modules?**
  _Cohesion score 0.061872909698996656 - nodes in this community are weakly interconnected._
- **Why does `AuditLog` connect `cli.mjs` to `app.js`, `safety.test.mjs`, `core.test.mjs`, `server.mjs`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `checks.js` be split into smaller, more focused modules?**
  _Cohesion score 0.05308641975308642 - nodes in this community are weakly interconnected._
- **Why does `KillSwitch` connect `core.test.mjs` to `app.js`, `cli.mjs`, `server.mjs`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `cli.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.05336538461538461 - nodes in this community are weakly interconnected._