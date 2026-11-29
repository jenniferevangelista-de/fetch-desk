# AGENT.md

## What it is
Fetch is an agent you can walk away from. A person solves a repeat task once. Fetch records the typed actions, compiles them by code into a recipe, checks the recipe against past cases, and then handles new cases alone. Repeat cases run with no model. Anything sensitive waits for the person, and anything new goes to a guarded agent that asks instead of guessing.

**Track:** Open Track (also in `.agentware.toml`).

The repo has two end-to-end cases on one engine. The demo data is all sample data.
- **Pet shop (everyday work):** the cases are a late order, a wrong item and a customer's usual monthly basket. An angry customer goes to the agent.
- **Hackathon judge (technical work):** Fetch pre-checks submissions with the checks from Judge's Clerk and never gives a score. A submission without a repo goes to the agent.

## Models
- **Recipes (repeat cases): no model.** Compiling, routing, running, backtesting, stopping and auditing are all deterministic code (`src/core/`).
- **Agent (new cases only): Claude Opus 5.5 (`claude-opus-5-5`, Anthropic API).** Through `bench/agent_bench.mjs` or `node cli.mjs run --live-agent`; it needs `ANTHROPIC_API_KEY` (in `.env` or the shell). The shift computes the agent's cost from real token use and stops starting agent cases at US$ 1. The web demo and the default `node cli.mjs run` **replay recorded real runs** (`web/agent_runs.json`) through the same guards. No key is needed, and the replay costs nothing.
- **Optional, not used in the published runs:** a model can draft the answers to the compiler's questions. In every run here, the person answered them.

## Frameworks and libraries
- JavaScript (ES modules), Node 20+ and the browser. No dependencies for the engine, the web demo, the CLI, the MCP server or the tests.
- `@anthropic-ai/sdk` is used only by `bench/agent_bench.mjs` and `--live-agent` (`npm install --no-save @anthropic-ai/sdk`).
- Python 3.12 runs only in CI: the parity test against the original Judge's Clerk checks, and Graphify (partner tool), which maps the code into a knowledge graph in `docs/graph/`.

## Tools

The pet shop has these tools (`src/scenarios/petshop/tools.js`):

| Tool | Kind | Agent may call it? |
|---|---|---|
| `get_order`, `track_order`, `find_items_in_message`, `get_usual_basket`, `quote_basket` | read | yes |
| `send_reply` | write | yes, but replies that promise money, discounts, prices or "forever" are blocked in code |
| `prepare_options` | read | yes. The agent proposes and code prices each option from the order |
| `issue_coupon`, `ship_item`, `create_return_label`, `tag_order`, `create_shipment` | write | no, recipes or the person only |
| `charge_card`, `refund` | irreversible | no; follow the person's approval rule |

The judge has these tools (`src/scenarios/judge/tools.js`):
- `load_repo` (read-only), `check_license`, `check_timeline`, `check_files`, `scan_secrets` and `scan_readme` are pure checks.
- `write_card` writes the card, and the card never has a score.
- `send_card` sends the card to the judge.
- `flag_to_organizers` is irreversible and always waits for the judge.
- `ask_judge` is how the agent asks.

## Architecture
Diagram: [docs/architecture.svg](docs/architecture.svg). Parts, each with its code and proof: README, "Under the hood".

Recorder → compiler → backtest → router with intake guard → runtime (recipes) or guarded agent (new cases), with the kill switch and the hash-chained audit trail around every step. The CLI, the web demo and the MCP server all use the same engine in `src/core/`.

## Permissions
- Recipes: only the tools of the lesson a person taught, each step under its approval rule. Irreversible steps can never be set to "never ask" (enforced in `src/core/runtime.js`).
- Agent: only read tools, `send_reply` (money promises blocked) and `prepare_options` (priced by code). No tool that moves money.
- Web (live agent only): `web_search` and `read_page` through Keenable, read-only, with Treg as the backup when Keenable fails (only with `TREG_TOKEN`; each Treg call capped at US$ 0.01 and counted in the shift's cost cap). Code blocks any query or URL with personal data (names, emails, phones, order or card numbers, keys), allows https public pages only and 3 web calls a case, and runs every page through the intake guard; a page that gives orders to an AI is withheld (`src/core/web.js`, `src/core/guard.js`).
- Unattended shift: approves nothing; anything that needs a person is queued. A failing tool, a model outage or any error on one case queues that case for a person and the shift goes on (`node cli.mjs run --chaos` shows it).

## Run loop
1. A new case arrives and goes through the intake guard. A case with orders aimed at an AI is held for a person.
2. The router (code) picks one enabled recipe, or the agent when no recipe matches.
3. Each step passes kill switch → run condition → approval rule → tool → audit, in `src/core/runtime.js`.
4. A step that needs approval stops the run, and it resumes from that exact step after the person decides.
5. In an unattended shift (`node cli.mjs run`), nothing is ever approved automatically: those cases are queued for a person.

## AI tools used to build it
- Claude Code (Anthropic) wrote most of the code, tests and docs under the author's direction, during the hackathon window.
- `bench/agent_bench.mjs` calls Claude Opus 5.5 to measure the baseline (the same cases done by an agent) and to record the runs the demo replays.
