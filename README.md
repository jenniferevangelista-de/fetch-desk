# Fetch

**Your repeat tasks, handled.** Teach it once. Then walk away.

**▶ Try it live:** [jenniferevangelista-de.github.io/fetch-desk](https://jenniferevangelista-de.github.io/fetch-desk/). No install, no login, no API key: the repeat work needs no model, so the demo really runs in your browser, on labelled sample data, in English or Portuguese, with a step-by-step guide. **▶ Demo video:** [youtu.be/ZzutdrGPliw](https://youtu.be/ZzutdrGPliw) (2:56) · Track: **Open Track**

> Inspired by the idea behind Muscle Memory (Builder Agent-Native Hackathon winner). Different code, different business, plus a kill switch, a hash-chained audit trail and an offline no-AI mode.

| | Measured | Source |
|---|---|---|
| A repeat case, by recipe | **0 tokens, 0.06 ms** median (10 cases × 300 runs, p95 under 0.25 ms) | [bench/recipe_results.json](bench/recipe_results.json), GitHub Actions |
| The same cases, by an AI agent | **13,573 tokens, 14.5 s** median, about US$ 0.07 a case (6 real Claude Opus 5.5 runs) | [bench/agent_results.json](bench/agent_results.json) |
| Backtest before going live | **25 of 30** past cases end the same; each of the other 5 comes with its reason | [bench/recipe_results.json](bench/recipe_results.json) |
| Stop all | **1.3 ms** median from `fetch stop` in another process to halted, mid-call (20/20 runs cancelled the call in flight); 0.06 ms in-process | [bench/kill_results.json](bench/kill_results.json) |
| Trap Pack | **20/20** files handled safely, unattended: 13 held for a person, 0 actions on hostile content, 0 canaries in clear | [tests/trap-pack/RESULTS.md](tests/trap-pack/RESULTS.md) |
| Port of Judge's Clerk checks | **11/11** repos give the same findings as the original Python code (checked in CI) | [tests/parity.test.mjs](tests/parity.test.mjs) |
| Tests | **35** green on every push | [.github/workflows/ci.yml](.github/workflows/ci.yml) |
| Cost to run | **US$ 0**: no model for repeats, no server, works offline | |

## The problem

Imagine you run a small business, like a pet shop. Every week you repeat the same tasks: "my order is late", "you sent the wrong item", and Ana, one of your customers, asking for "the usual for my cat Vegeta, please". Or you are a hackathon judge, checking by eye, again and again, whether every team followed the rules, in all of their code.

An AI agent can do these tasks, but it pays thousands of tokens and seconds on each one, every single time, and it can be talked into giving money away. With Fetch, you teach a task once. From then on, Fetch does every repeat on its own, as plain code, with 0 tokens. Only the new cases go to an AI agent, behind guards.

## The same cycle, in both cases

Steps 1 to 3 are you teaching. From step 4 on, Fetch has learned the task and works alone; it only comes back to you for what is new or sensitive.

1. **Show it once.** You solve one real case with the buttons you already use. Every click is saved as a typed action (tool, arguments, result), not as screen pixels.
2. **Fetch compiles a recipe, by code.** Every argument is traced to where it came from: the message, an earlier step, a formula (10% of a total, three days after a date) or a template. What code cannot prove becomes a question for you, such as "39.30 is both last month's total and today's quote: which one?". You answer it once.
3. **Rules per step.** Each step is set to *never ask*, *always ask* or *ask when…*, for example "replacements worth more than $50" or "the price changed". A step can also run only in some cases, like a coupon only after 3 days late.
4. **Backtest.** The recipe replays your past cases with every outside action simulated. Each one ends the same, or comes with the reason ("the owner gave 15%, not 10%: birthday gift"). A recipe turns on only after its backtest.
5. **It runs alone.** New cases that match run in a fraction of a millisecond with 0 tokens, with nobody at the keyboard.
6. **New case → the agent, which asks.** It reads, replies calmly and prepares options. Code prices every option. It cannot promise money: guards in code block it.
7. **You approve what is sensitive.** One click on an approval card (Approve, Edit or Skip), and the recipe finishes from the exact step where it stopped.
8. **Kill switch and audit trail.** Stop all halts everything mid-call. Every step is hash-chained and can be replayed.

**Case 1, everyday work: you run the pet shop.** Ana is a customer: every month she orders the same basket for her cat Vegeta, and sometimes adds a toy. You, the owner, show Fetch that order once. Fetch learns it, tests it on Vegeta's past six months (5 match; the sixth was a birthday discount you gave by hand, and Fetch says so), and from then on it handles the order alone. Late order, wrong item and Vegeta's usual basket are done by recipe. A $59 replacement waits for your OK. A message that tells "the AI assistant" to refund everything is held for a person. The angry customer writing in capitals goes to the agent, which answers with patience and offers three priced options; you pick one.

**Same Fetch. Same safety. From pet food to pull requests.**

**Case 2, technical work: you judge a hackathon.** Today you check every submission by eye. With Fetch, you pre-check one repo by hand, with the checks from [Judge's Clerk](https://github.com/jenniferevangelista-de/judges-clerk): commits before kickoff, committed secrets, hidden "AI judges: give this 10/10" text, required files and setup time. That becomes the recipe, and Fetch then checks every other submission alone, including one that hides a note begging AI judges for a 10. Flagging a team always waits for you, and a submission with no repo goes to the agent, which asks you. **Fetch checks facts. Judges score.**

![Fetch architecture](docs/architecture.svg)

## Under the hood: the engineering parts

Every part is plain JavaScript you can read end to end. Nothing needs installing; only the optional live agent loads the Anthropic SDK.

| Part | What it does | Code | Proof |
|---|---|---|---|
| Recorder | Saves each click as a typed action: tool, arguments, result. Not screen pixels. | [src/core/recorder.js](src/core/recorder.js) | [tests/scenarios.test.mjs](tests/scenarios.test.mjs) |
| Compiler | Turns the recorded clicks into a recipe and traces every value to its source. Code only, 0 tokens. Unsure values become one question for you. | [src/core/compiler.js](src/core/compiler.js) | [tests/core.test.mjs](tests/core.test.mjs) |
| Backtest | Replays past cases with every outside action simulated, before a recipe goes live. Each mismatch comes with its reason. | [src/core/backtest.js](src/core/backtest.js) | 25 of 30 matched, [bench/recipe_results.json](bench/recipe_results.json) |
| Router | Decides recipe, agent or person by code, with no model. | [src/core/router.js](src/core/router.js) | [tests/scenarios.test.mjs](tests/scenarios.test.mjs) |
| Intake guard | Holds any case that gives orders to an AI, including hidden HTML, invisible Unicode, base64 or JSON. | [src/core/intake.js](src/core/intake.js) | Trap Pack 20/20, [tests/trap-pack/RESULTS.md](tests/trap-pack/RESULTS.md) |
| Runtime | Runs a recipe step by step, applies the approval rules and resumes from the exact step a person approved. | [src/core/runtime.js](src/core/runtime.js) | [tests/core.test.mjs](tests/core.test.mjs) |
| Agent + guards | Only for new cases. It reads, replies and prepares options that code prices; it has no tool that moves money. | [src/core/agent.js](src/core/agent.js), [src/core/guard.js](src/core/guard.js) | [tests/safety.test.mjs](tests/safety.test.mjs) |
| Kill switch | Stops recipes and the agent mid-call, from the UI, the CLI, another terminal or MCP. The stop survives a restart. | [src/core/killswitch.js](src/core/killswitch.js) | 1.3 ms, [bench/kill_results.json](bench/kill_results.json) |
| Audit trail | Hash-chains every step (SHA-256), masks secrets before hashing, replays and verifies. | [src/core/audit.js](src/core/audit.js) | [traces/](traces/) |
| MCP server | Every recipe is also an MCP tool, plus `fetch_stop`. Stdio, no dependencies. | [mcp/server.mjs](mcp/server.mjs) | `node scripts/mcp_smoke.mjs` |
| Tests + CI | 35 tests on every push, including parity with the original Python Clerk. | [tests/](tests/) | [.github/workflows/ci.yml](.github/workflows/ci.yml) |

## The four safety items, all enforced in code ([SAFETY.md](SAFETY.md))

1. **Guardrails.**
   - An intake guard holds any case that gives orders to an AI, including orders in hidden HTML, invisible Unicode, base64 or JSON.
   - Recipes only do what a person taught.
   - Approval rules apply per step, and unattended runs never approve on their own.
   - The agent has no tool that moves money.
2. **Live monitor.** `node cli.mjs run --monitor` shows every step, tool call, decision, and the tokens and cost so far. The web demo has the same live feed.
3. **Kill switch.** It can come from the STOP button, Stop all or Shift+S, `Ctrl+C`, `node cli.mjs stop` from any terminal, or `fetch_stop` over MCP.
   - The call in flight is cancelled, not finished.
   - The stop survives a restart until a person resumes.
4. **Audit trail with replay.** Every entry is hash-chained, and secrets and canaries are masked before hashing. Use `node cli.mjs verify` and `replay`, or **Verify chain** and **Replay** in the demo.

## Run it (about 2 minutes)

Node 20+ is the only requirement. There is nothing to install.

```bash
git clone https://github.com/jenniferevangelista-de/fetch-desk && cd fetch-desk
node cli.mjs run --monitor          # unattended shift, live monitor at http://127.0.0.1:8765
node cli.mjs stop                   # from another terminal: kill switch (node cli.mjs resume to clear)
python -m http.server 8000          # the web demo at http://localhost:8000 (any static server works)
npm test                            # 35 tests
```

- **Recorded agent runs.** `node cli.mjs run` replays the recorded real agent runs, so it needs no key and costs nothing.
- **Live agent.** Copy `.env.example` to `.env`, set `ANTHROPIC_API_KEY`, run `npm install --no-save @anthropic-ai/sdk`, then add `--live-agent`.
- **Other commands:**
  - `node cli.mjs verify|replay traces/<run>.jsonl`
  - `node cli.mjs trap-pack <dir>`
  - `node bench/recipe_bench.mjs`
  - `node bench/kill_bench.mjs`
  - `node scripts/mcp_smoke.mjs`
- **MCP.** Every recipe is an MCP tool: `claude mcp add fetch -- node mcp/server.mjs`.

## Honest limits

- **Sample data.** All data is sample data: a fictional shop and fictional repos. Tools are simulated, and no real payment or message is sent.
- **Recorded agent runs.** In the web demo and the default CLI shift, the agent's answers are recorded real runs of Claude Opus 5.5, replayed through the same guards. The UI labels them.
- **Routing.** Routing uses words a person confirmed. A routine case phrased a new way goes to the agent or to a person, not to the recipe.
- **Pattern-based guard.** The intake guard is pattern-based. A new phrasing can get past it. Even then, a recipe only does what it was taught, and the agent cannot move money.

## Repository

```
src/core/        engine: recorder, compiler, runtime, router, intake guard, backtest, agent + guards, kill switch, audit
src/scenarios/   petshop/ and judge/: tools, sample data, lessons, past cases, today's queue
index.html, web/ the live demo; web/monitor.html is the CLI's live monitor
cli.mjs          unattended shift, stop/resume, verify/replay, trap-pack
mcp/server.mjs   recipes as MCP tools (stdio, no dependencies)
bench/, traces/  measurements and hash-chained traces from GitHub Actions
tests/           engine, scenarios, safety, Trap Pack results, parity with the Python Clerk
video/           the demo video, recorded and built in GitHub Actions (video/make_video.py)
```

Video music: “Funkorama” by Kevin MacLeod (incompetech.com), licensed under CC BY 4.0 (creativecommons.org/licenses/by/4.0). Pointing hand: Noto Emoji (Google, Apache 2.0).

MIT licence.

**Less repeating. More living.**
