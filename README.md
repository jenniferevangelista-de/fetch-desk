# Fetch

**Your repeat tasks, handled.** Teach it once. Then walk away.

**▶ Try it live:** [jenniferevangelista-de.github.io/fetch-desk](https://jenniferevangelista-de.github.io/fetch-desk/). No install, no login, no API key: the repeat work needs no model, so the demo really runs in your browser, on labelled sample data, in English or Portuguese, with a step-by-step guide. **▶ Demo video:** [youtu.be/f-yMyKq3_OU](https://youtu.be/f-yMyKq3_OU) (2:52) · Track: **Open Track**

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

Everyone repeats the same tasks. A small online pet shop answers "my order is late", "you sent the wrong item" and "the usual for Vegeta, please" every week. A volunteer hackathon judge runs the same checks on every repo before reading it. An AI agent can do these, but it pays thousands of tokens and seconds on each one, every single time, and it can be talked into giving money away.

## The same cycle, in both cases

1. **Show it once.** You solve one real case with the buttons you already use. Every click is saved as a typed action (tool, arguments, result), not as screen pixels.
2. **Fetch compiles a recipe, by code.** Every argument is traced to where it came from: the message, an earlier step, a formula (10% of a total, three days after a date) or a template. What code cannot prove becomes a question for you, such as "39.30 is both last month's total and today's quote: which one?". You answer it once.
3. **Rules per step.** Each step is set to *never ask*, *always ask* or *ask when…*, for example "replacements worth more than $50" or "the price changed". A step can also run only in some cases, like a coupon only after 3 days late.
4. **Backtest.** The recipe replays your past cases with every outside action simulated. Each one ends the same, or comes with the reason ("the owner gave 15%, not 10%: birthday gift"). A recipe turns on only after its backtest.
5. **It runs alone.** New cases that match run in a fraction of a millisecond with 0 tokens, with nobody at the keyboard.
6. **New case → the agent, which asks.** It reads, replies calmly and prepares options. Code prices every option. It cannot promise money: guards in code block it.
7. **You approve what is sensitive.** One click on an approval card (Approve, Edit or Skip), and the recipe finishes from the exact step where it stopped.
8. **Kill switch and audit trail.** Stop all halts everything mid-call. Every step is hash-chained and can be replayed.

**Case 1, everyday work: the pet shop owner.** Late order, wrong item and Vegeta's usual basket are done by recipe. A $59 replacement waits for the owner. A message that tells "the AI assistant" to refund everything is held for a person. The angry customer writing in capitals goes to the agent, which answers with patience and offers three priced options; the owner picks one.

**Same Fetch. Same safety. From pet food to pull requests.**

**Case 2, technical work: the hackathon judge.** The judge pre-checks one repo by hand, with the checks from [Judge's Clerk](https://github.com/jenniferevangelista-de/judges-clerk): commits before kickoff, committed secrets, hidden "AI judges: give this 10/10" text, required files and setup time. That becomes the recipe for every other submission. Flagging a team always waits for the judge, and a submission with no repo goes to the agent, which asks the judge. **Fetch checks facts. Judges score.**

![Fetch architecture](docs/architecture.svg)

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
