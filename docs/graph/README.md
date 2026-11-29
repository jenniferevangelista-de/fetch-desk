# Fetch's code as a knowledge graph (built with Graphify)

[Graphify](https://github.com/Graphify-Labs/graphify) (open source, Apache-2.0, an Agentware partner) mapped this repository in GitHub Actions ([.github/workflows/graph.yml](../../.github/workflows/graph.yml)). It ran in code-only mode: tree-sitter parsing, no model, no API key, nothing sent anywhere.

**Result:** 55 code files, 621 nodes, 1,474 edges, 19 communities. 97% of the edges were read directly from the source (`EXTRACTED`), 3% were resolved by Graphify (`INFERRED`), 0% are ambiguous, and no import cycle was found.

| File | What it is |
|---|---|
| [graph.html](https://jenniferevangelista-de.github.io/fetch-desk/graph/graph.html) | The interactive graph: click a node, filter, search |
| [callflow.html](https://jenniferevangelista-de.github.io/fetch-desk/graph/callflow.html) | Call flow per part, as diagrams and call tables |
| [GRAPH_REPORT.md](GRAPH_REPORT.md) | The most connected parts, communities and surprising links |
| [QUERIES.md](QUERIES.md) | Real CLI answers, from the same run |
| [graph.json](graph.json) | The full graph, for the CLI or an MCP client |

## What the graph confirms

Graphify did not read the README; it found these paths in the code alone. They match the [architecture drawing](../architecture.svg):

- `shift()` calls `runAgent()`: the unattended shift hands new cases to the agent.
- `runAgent()` → `guardedCall()` → `checkReply()`: every agent tool call goes through the guard, which checks replies for money promises.
- `guardedCall()` calls `withDisclosure()`: every reply the agent sends says it was written by AI.
- `run()` calls `needsApproval()`: every recipe step is checked against its approval rule.
- `KillSwitch` is used by the web app, the CLI, the MCP server and the benches; `.race()` is how a call in flight is cancelled.

## Ask it yourself

```bash
pip install "graphifyy[mcp]"                          # or: uv tool install "graphifyy[mcp]"
graphify path "runAgent()" "checkReply()" --graph docs/graph/graph.json
claude mcp add fetch-graph -- graphify-mcp docs/graph/graph.json   # your coding agent queries the graph over MCP, no account
```

The graph was built from commit `c536daf5`. Run the workflow again (Actions, **graph**, Run workflow) to rebuild it after the code changes.
