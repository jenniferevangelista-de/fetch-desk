# Asking the graph

Real output of the Graphify CLI on this repository, from GitHub Actions.

## graphify path "shift()" "runAgent()"

```text
Shortest path (1 hops):
  shift() --calls [EXTRACTED]--> runAgent()
Path confidence: EXTRACTED (weakest hop 1: calls)
```

## graphify path "runAgent()" "checkReply()"

```text
Shortest path (2 hops):
  runAgent() --calls [EXTRACTED]--> guardedCall() --calls [EXTRACTED]--> checkReply()
Path confidence: EXTRACTED (weakest hop 1: calls)
```

## graphify path "guardedCall()" "withDisclosure()"

```text
Shortest path (1 hops):
  guardedCall() --calls [EXTRACTED]--> withDisclosure()
Path confidence: EXTRACTED (weakest hop 1: calls)
```

## graphify path "src/core/runtime.js::run()" "needsApproval()"

```text
Shortest path (1 hops):
  run() --calls [EXTRACTED]--> needsApproval()
Path confidence: EXTRACTED (weakest hop 1: calls)
```

## graphify explain "KillSwitch"

```text
Node: KillSwitch
  ID:        src_core_killswitch_killswitch
  Source:    src/core/killswitch.js L14
  Type:      code
  Community: core.test.mjs
  Degree:    15

Connections (15):
  <-- app.js [imports] [EXTRACTED] web/app.js:L12
  <-- cli.mjs [imports] [EXTRACTED] cli.mjs:L16
  <-- core.test.mjs [imports] [EXTRACTED] tests/core.test.mjs:L6
  <-- recipe_bench.mjs [imports] [EXTRACTED] bench/recipe_bench.mjs:L10
  <-- server.mjs [imports] [EXTRACTED] mcp/server.mjs:L12
  <-- measureHere() [calls] [EXTRACTED] web/app.js:L363
  <-- killswitch.js [contains] [EXTRACTED] src/core/killswitch.js:L14
  --> .engage() [method] [EXTRACTED] src/core/killswitch.js:L30
  <-- armKill() [calls] [EXTRACTED] cli.mjs:L61
  --> .reset() [method] [EXTRACTED] src/core/killswitch.js:L19
  --> .resume() [method] [EXTRACTED] src/core/killswitch.js:L39
  --> .constructor() [method] [EXTRACTED] src/core/killswitch.js:L15
  --> .check() [method] [EXTRACTED] src/core/killswitch.js:L43
  --> .acknowledge() [method] [EXTRACTED] src/core/killswitch.js:L48
  --> .race() [method] [EXTRACTED] src/core/killswitch.js:L54
```

## graphify explain "AuditLog"

```text
Node: AuditLog
  ID:        src_core_audit_auditlog
  Source:    src/core/audit.js L11
  Type:      code
  Community: cli.mjs
  Degree:    13

Connections (13):
  <-- app.js [imports] [EXTRACTED] web/app.js:L11
  <-- cli.mjs [imports] [EXTRACTED] cli.mjs:L15
  <-- core.test.mjs [imports] [EXTRACTED] tests/core.test.mjs:L5
  <-- server.mjs [imports] [EXTRACTED] mcp/server.mjs:L11
  <-- scenarios.test.mjs [imports] [EXTRACTED] tests/scenarios.test.mjs:L9
  <-- agent_bench.mjs [imports] [EXTRACTED] bench/agent_bench.mjs:L12
  <-- safety.test.mjs [imports] [EXTRACTED] tests/safety.test.mjs:L11
  <-- audit.js [contains] [EXTRACTED] src/core/audit.js:L11
  --> .write() [method] [EXTRACTED] src/core/audit.js:L24
  <-- openTrace() [calls] [EXTRACTED] cli.mjs:L53
  --> .subscribe() [method] [EXTRACTED] src/core/audit.js:L19
  --> .constructor() [method] [EXTRACTED] src/core/audit.js:L12
  --> .toJSONL() [method] [EXTRACTED] src/core/audit.js:L36
```

## graphify affected "src/core/guard.js::checkReply()"

```text
Affected nodes for checkReply()
Relations: calls, indirect_call, references, imports, imports_from, dynamic_import, re_exports, inherits, extends, implements, uses, mixes_in, embeds, defines, requires
Depth: 2
- guardedCall() [calls] src/core/guard.js:L37
- scenarios.test.mjs [imports] tests/scenarios.test.mjs:L11
- runAgent() [calls] src/core/agent.js:L42
- agent.js [imports] src/core/agent.js:L7
```
