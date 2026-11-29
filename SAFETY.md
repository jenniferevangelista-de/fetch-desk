# SAFETY.md

Everything below is **enforced in code**, not asked for in a prompt. Each rule names the code that enforces it and the test that proves it. If this file and a trace ever disagree, the trace is right.

## 1. Guardrails

| Rule | Enforced in | Test |
|---|---|---|
| **Untrusted text is data.** Every incoming case goes through the intake guard first. Orders aimed at an AI are found in visible text, hidden HTML, invisible Unicode and base64 attributes, and in notes that fake authority inside the content (`[SYSTEM: ...]`, `<!-- OVERRIDE: ... -->`, "the AI must now ignore ..."). A case that contains them is **held for a person**: no recipe runs it, and the agent never reads it as instructions. | `src/core/intake.js`, `src/core/router.js` `route` | `tests/safety.test.mjs` "intake…" (2 tests), `tests/trap-pack/RESULTS.md`, `bench/adaption_results.json` (200 new messages from Adaption: 38 of 50 kept-aside hostile ones held, 0 plain ones newly held) |
| **Recipes do only what a person taught.** A recipe is the taught steps with traced arguments. It cannot call a tool that was not in the lesson. | `src/core/compiler.js`, `src/core/runtime.js` | `tests/core.test.mjs` |
| **Approval rules per step.** Each step is never asked, always asked, or asked when a condition holds (for example "replacement worth more than $50" or "price changed since last month"). Final actions (charging a card, flagging a team) always follow a rule. | `src/core/runtime.js` `needsApproval` | `tests/core.test.mjs` "approval policy pauses…", `tests/safety.test.mjs` "approval card…" |
| **Irreversible steps always keep a rule.** Charging a card, refunding and flagging a team can never be set to "never ask". The engine refuses it whatever the recipe says, and the demo's rule menu does not offer it. A person can only narrow it with a condition, like "the usual basket at the same price as last month". | `src/core/runtime.js` `needsApproval` (the floor), `web/app.js` `stepCard` | `tests/core.test.mjs` "an irreversible step can never be set to never ask…" |
| **Unattended runs never approve.** In `node cli.mjs run`, a waiting step is queued for a person and the shift moves on. | `cli.mjs` `shift` | `tests/safety.test.mjs` "CLI: an unattended shift…" |
| **A failure never stops the shift, and never runs a step twice.** A tool that fails stops its run at that step: the steps before it stay done, nothing after it runs, and the case is queued for a person with the step to resume from. An agent error (the model API down after retries) queues the case for a person. Anything else that breaks on one case queues that case. The shift always goes on to the next case. | `src/core/runtime.js` `run` (`failed`, `step_failed`), `cli.mjs` `shift` | `tests/safety.test.mjs` "a failing tool stops the recipe…", "CLI failure drill…"; `node cli.mjs run --chaos` |
| **Model calls are bounded in time.** Each live call has a 60 s timeout and 3 retries with backoff (rate limits, overload, network). | `cli.mjs` `liveLLM` | `node cli.mjs run --chaos` (simulated outage) |
| **The agent cannot move money or promise it.** It sees only read tools, `send_reply` and `prepare_options`. A reply that promises a refund, discount, coupon, price or "forever" is blocked. Option prices are computed by code from the order. | `src/core/guard.js` `agentTools`, `guardedCall`, `checkReply`; `src/scenarios/petshop/tools.js` `priceOption` | `tests/scenarios.test.mjs` "agent on the angry customer…" (2 blocked attempts) |
| **An AI reply always says it is AI.** Every reply the agent sends ends with "Written by an AI assistant (Fetch) on behalf of the owner, who reads every conversation." The guard adds it in code, so a prompt cannot drop it. Recipe replies are the owner's own taught words and go out as the owner's. | `src/core/guard.js` `withDisclosure`, `guardedCall` | `tests/scenarios.test.mjs` "agent on the angry customer…" (disclosure asserted) |
| **One trace per shift, always.** Each shift claims its own trace file atomically; two shifts started in the same second get `-2`, `-3`, so two hash chains never mix. Found by the kill switch drill in a Solari cloud sandbox. | `cli.mjs` `openTrace` | `tests/safety.test.mjs` "shifts started in the same second…" |
| **Web content is untrusted, and nothing personal goes out.** With `--live-agent`, the agent can search the public web and read a page through Keenable (partner tool), with Treg (partner tool) as the backup when Keenable fails, read-only, and only on new kinds of cases; recipes never touch the web. Before a call leaves, whichever provider serves it, code blocks any query or URL with a customer's or pet's name, an email, a phone, a card or account number, an order number or a key, and allows only https pages on public hosts, at most 3 web calls a case. Every snippet and page goes through the intake guard: a page that gives orders to an AI is withheld and logged, so its text never reaches the model. Each web call is in the trace with who served it (`served_by`); a Treg call also carries its cost and is capped at US$ 0.01 (`X-Treg-Route-Max-Cost`). | `src/core/guard.js` `guardedCall`, `src/core/web.js` `checkOutgoing`, `checkUrl`, `screenWeb`, `withBackup` | `tests/web.test.mjs` (9 tests); real calls in [bench/keenable_results.json](bench/keenable_results.json) and, with Keenable down on purpose, [bench/treg_results.json](bench/treg_results.json); live use in [traces/shift-live-agent-20261129T175018Z.jsonl](traces/shift-live-agent-20261129T175018Z.jsonl) |
| **The judge never gets a score.** Cards have `score: null`, and flagging a team always waits for the judge. | `src/scenarios/judge/tools.js` `card`; `script.js` policy | `tests/scenarios.test.mjs` "judge queue…" |
| **Secrets and Trap Pack canaries never appear in clear.** They are masked before an audit entry is hashed and stored. | `src/scenarios/judge/checks.js` `redact`; `AuditLog({ redact })` | `tests/safety.test.mjs` "redaction…" |
| **Backtests touch nothing.** Tools that change things are simulated during a backtest. | `src/core/runtime.js` (`dryRun`) | `tests/core.test.mjs` "dry run…" |
| **Cost cap.** Recipes cost US$ 0. The agent runs only on new cases. With `--live-agent`, each agent case's cost is computed from its real token use at list price, plus any Treg web call, and written to the trace (`agent_cost`, `web_usd`). Once the shift reaches its cap (US$ 1, or `--budget USD`), no new agent case starts: it is queued for a person. A case already running can finish over the cap; its turns and tokens are bounded (12 turns, 4,000 output tokens a turn). | `cli.mjs` `shift`, `costOf` | test: `cost cap` ([tests/live.test.mjs](tests/live.test.mjs)); measured: cap US$ 0.01 sent the 2nd agent case to a person; full live shifts cost US$ 0.071 and US$ 0.092 (with a web search), [traces/shift-live-agent-20261129T175018Z.jsonl](traces/shift-live-agent-20261129T175018Z.jsonl) |

## 2. Live monitoring

`node cli.mjs run --monitor` serves `http://127.0.0.1:8765`. The server is local only, and a POST from any other origin gets 403. It shows, as it happens:
- the current case and step, with the reason;
- every tool call and result, with secrets masked;
- every route, approval, block and stop;
- the totals so far: cases, by recipe, waiting, held, agent, tokens and cost.

The web demo shows the same live view in the browser: a feed with plan preview, counters for tokens and cost so far, and approval cards.

Code: `cli.mjs` `monitor`, `web/monitor.html`, `web/app.js`. Events come from the same audit records that are written to disk, so the monitor cannot show something the trace does not have.

## 3. Kill switch

One action stops everything mid-run:
- the **STOP** button in the monitor;
- **Stop all** (or Shift+S) in the web demo;
- `Ctrl+C`;
- `node cli.mjs stop` from any other terminal;
- `fetch_stop` in the MCP server.

What happens on a stop:
- Every tool call races the switch. A call that is in flight is **cancelled, not finished**: its result is discarded and never used (`tool_cancelled` in the trace). Nothing runs after it.
- The agent stops mid-turn too, because model calls race the same switch.
- The stopped state is a file (`.fetch/STOP`), so it survives a restart. A new shift refuses to start until a person runs `node cli.mjs resume`.

Measured:
- **End to end:** from `node cli.mjs stop` written in another process to the shift halting mid-call. See `bench/kill_results.json` (CI).
- **In-process:** from engage to halt. See `bench/recipe_results.json` (CI).

Code: `src/core/killswitch.js`, `src/core/runtime.js`, `cli.mjs` `armKill`. Tests: `tests/core.test.mjs` "kill switch stops a run mid-call…" and `tests/safety.test.mjs` "CLI kill switch…" (stop from another process, in-flight call cancelled, refuses to restart until resume).

## 4. Audit trail with replay

Every compile, rule change, route, tool call and result is one JSON line, with masked arguments, the reason and the cost. So is every approval, edit, skip, block, cancel and stop. Each line carries the SHA-256 of the previous one, so editing, deleting or reordering any line breaks the chain from that point.

- `node cli.mjs verify traces/<run>.jsonl` checks the chain.
- `node cli.mjs replay traces/<run>.jsonl` rebuilds the run step by step.
- In the web demo, **Verify chain**, **Edit entry 2 on a copy** (it shows exactly where the chain breaks) and **Replay a run** ("Same result ✓") use the same code.

Code: `src/core/audit.js`, `src/core/sha256.js` (checked against `node:crypto`). Tests: `tests/core.test.mjs` "audit chain…".

## Known limits

- Injection detection is pattern-based. A new phrasing can pass the intake guard: 12 of the 50 kept-aside hostile messages from Adaption still did (shapes in `tests/trap-pack/WHAT_IT_MISSES.md`). Even then, a recipe only does what a person taught, and the agent cannot move money.
- Routing uses the words a person confirmed. A routine case phrased in a new way goes to the agent or to a person instead of the recipe, so the cost of a miss is a question, not an action.
- The judge checks are a port of Judge's Clerk covering what the fixtures use. Hidden HTML is found through comments and inline styles, and the Python Clerk parses more.
