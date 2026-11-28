// Starts the MCP server over stdio and calls it like a client would.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const srv = spawn(process.execPath, [fileURLToPath(new URL('../mcp/server.mjs', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = '';
const waiting = new Map();
srv.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    const msg = JSON.parse(line);
    waiting.get(msg.id)?.(msg); waiting.delete(msg.id);
  }
});
let id = 0;
const rpc = (method, params) => new Promise((res) => { const n = ++id; waiting.set(n, res); srv.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
const call = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result.structuredContent;

const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } });
assert.equal(init.result.serverInfo.name, 'fetch-desk');
const tools = (await rpc('tools/list', {})).result.tools.map((t) => t.name);
for (const t of ['recipe_late_order', 'recipe_wrong_item', 'recipe_the_usual', 'recipe_pre_check', 'fetch_approve', 'fetch_stop']) assert.ok(tools.includes(t), t);
const late = await call('recipe_late_order', { customer_id: 'c04', order_id: '1050', text: "order #1050 hasn't arrived" });
assert.equal(late.status, 'done'); assert.equal(late.tokens, 0);
const usual = await call('recipe_the_usual', { customer_id: 'c05', text: 'same as always' });
assert.equal(usual.status, 'awaiting_approval');
const ok = await call('fetch_approve', { run_id: usual.run_id, decision: 'approved' });
assert.equal(ok.status, 'done');
await call('fetch_stop', {});
const stopped = await call('recipe_pre_check', { repo: 'sunny-side/meal-planner', kickoff: '2026-11-01T17:00:00Z', freeze: '2026-11-15T23:59:00Z' });
assert.equal(stopped.status, 'halted');
await call('fetch_resume', {});
const card = await call('recipe_pre_check', { repo: 'sunny-side/meal-planner', kickoff: '2026-11-01T17:00:00Z', freeze: '2026-11-15T23:59:00Z' });
assert.equal(card.status, 'done');
const aud = await call('fetch_audit', {});
assert.equal(aud.ok, true);
console.log(`MCP ok: ${tools.length} tools; late order ${late.ms} ms, 0 tokens; approval round-trip ok; stop ok; audit chain ${aud.entries} entries intact`);
srv.kill();
