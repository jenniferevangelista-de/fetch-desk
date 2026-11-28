#!/usr/bin/env node
// Fetch recipes as MCP tools (stdio, JSON-RPC 2.0, no dependencies).
// Every enabled recipe becomes a tool. Calls run on the SAMPLE DATA toolboxes,
// with 0 tokens; a step that needs approval returns "awaiting_approval" and a
// run id, and only fetch_approve (a person's decision) continues it.
//   claude mcp add fetch -- node mcp/server.mjs
import { createInterface } from 'node:readline';
import { buildAll, makePetshop } from '../src/scenarios/petshop/index.js';
import { buildRecipe as buildJudge, makeJudge } from '../src/scenarios/judge/index.js';
import { run } from '../src/core/runtime.js';
import { AuditLog, verify } from '../src/core/audit.js';
import { KillSwitch } from '../src/core/killswitch.js';

const audit = new AuditLog();
const kill = new KillSwitch();
const toolboxes = { petshop: makePetshop(), judge: makeJudge() };
const recipes = [];
const pending = new Map();
let seq = 0;

async function load() {
  for (const { recipe } of Object.values(await buildAll())) recipes.push({ ...recipe, enabled: true });
  recipes.push({ ...(await buildJudge()).recipe, enabled: true });
}

const toolName = (r) => 'recipe_' + r.id.replace(/-/g, '_');

function inputSchema(r) {
  const props = {};
  for (const req of r.matcher.requires) props[req.split('.')[1]] = { type: 'string' };
  if (r.matcher.any.length) props.text = { type: 'string', description: 'the customer message' };
  return { type: 'object', properties: props, required: Object.keys(props) };
}

function listTools() {
  return [
    ...recipes.map((r) => ({ name: toolName(r), description: `${r.name}. ${r.description} Runs without AI (0 tokens) on sample data. Steps that need a person return awaiting_approval.`, inputSchema: inputSchema(r) })),
    { name: 'fetch_approve', description: 'A person approves or rejects a step that is waiting.', inputSchema: { type: 'object', properties: { run_id: { type: 'string' }, decision: { type: 'string', enum: ['approved', 'rejected'] } }, required: ['run_id', 'decision'] } },
    { name: 'fetch_stop', description: 'Kill switch: stop every run now. fetch_resume clears it.', inputSchema: { type: 'object', properties: {} } },
    { name: 'fetch_resume', description: 'Clear the kill switch (a person decides).', inputSchema: { type: 'object', properties: {} } },
    { name: 'fetch_audit', description: 'Verify the hash-chained audit trail of this server and return its last entries.', inputSchema: { type: 'object', properties: {} } },
  ];
}

function report(res, runId) {
  const out = { status: res.status, run_id: runId, tokens: 0, ms: Math.round(res.ms * 1000) / 1000, actions: res.actions.map((a) => a.tool) };
  if (res.status === 'awaiting_approval') Object.assign(out, { waiting_for: res.pending, why: res.why, next: 'call fetch_approve with this run_id' });
  return out;
}

async function callTool(name, args = {}) {
  if (name === 'fetch_stop') { kill.engage('stop via MCP'); return { stopped: true }; }
  if (name === 'fetch_resume') { kill.resume(); return { resumed: true }; }
  if (name === 'fetch_audit') return { ...verify(audit.entries), last: audit.entries.slice(-5).map((e) => ({ seq: e.seq, kind: e.kind, hash: e.hash.slice(0, 12) })) };
  if (name === 'fetch_approve') {
    const p = pending.get(args.run_id);
    if (!p) throw new Error('no run waiting with that id');
    pending.delete(args.run_id);
    const res = await run(p.recipe, p.trigger, toolboxes[p.recipe.scenario], { audit, kill, resumeFrom: p.state, approvals: { ...p.approvals, [p.at]: args.decision }, approver: 'person via MCP' });
    if (res.status === 'awaiting_approval') pending.set(args.run_id, { ...p, state: res.state, at: res.at, approvals: { ...p.approvals, [p.at]: args.decision } });
    return report(res, args.run_id);
  }
  const r = recipes.find((x) => toolName(x) === name);
  if (!r) throw new Error('unknown tool ' + name);
  if (kill.engaged) return { status: 'halted', why: 'kill switch is on' };
  const trigger = { kind: r.matcher.kind, ...args };
  const runId = 'run-' + ++seq;
  const res = await run(r, trigger, toolboxes[r.scenario], { audit, kill });
  if (res.status === 'awaiting_approval') pending.set(runId, { recipe: r, trigger, state: res.state, at: res.at, approvals: {} });
  return report(res, runId);
}

const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
const ready = load();

createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); }
  const { id, method, params } = msg;
  if (id === undefined) return; // notification
  try {
    await ready;
    if (method === 'initialize') return send({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fetch-desk', version: '0.1.0' } } });
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: listTools() } });
    if (method === 'tools/call') {
      try {
        const out = await callTool(params.name, params.arguments);
        return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out } });
      } catch (e) {
        return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(e.message || e) }], isError: true } });
      }
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found: ' + method } });
  } catch (e) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } });
  }
});
