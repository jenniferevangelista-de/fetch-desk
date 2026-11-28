// End-to-end kill switch: a shift runs with slow tools (300 ms per call, like a
// slow carrier API); another process runs `node cli.mjs stop` at a random
// moment. Latency = from the stop request being written to the run halting,
// mid-call. Writes bench/kill_results.json.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const N = Number(process.env.N || 20);
const lat = [];
let cancelled = 0;
for (let i = 0; i < N; i++) {
  const dir = mkdtempSync(join(tmpdir(), 'fetch-kill-'));
  const child = spawn(process.execPath, [CLI, 'run', '--slow', '300'], { cwd: dir, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 900 + Math.random() * 1500));
  spawnSync(process.execPath, [CLI, 'stop', 'bench'], { cwd: dir });
  await new Promise((r) => child.on('exit', r));
  const entries = readFileSync(join(dir, 'traces', readdirSync(join(dir, 'traces'))[0]), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const halt = entries.find((e) => e.kind === 'halt');
  if (halt) lat.push(halt.data.latency_ms);
  if (entries.some((e) => e.kind === 'tool_cancelled')) cancelled += 1;
}
const s = [...lat].sort((a, b) => a - b);
const out = { measured_at: new Date().toISOString(), node: process.version, platform: `${process.platform} ${process.arch}`, runs: N, halted: lat.length, cancelled_mid_call: cancelled, median_ms: s[Math.floor(s.length / 2)], p95_ms: s[Math.floor(s.length * 0.95)], max_ms: s.at(-1), what: 'from `node cli.mjs stop` writing the request in another process to the shift halting mid tool call' };
writeFileSync(new URL('./kill_results.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(`kill switch end to end: median ${out.median_ms} ms, p95 ${out.p95_ms} ms, max ${out.max_ms} ms; ${lat.length}/${N} halted, ${cancelled} mid-call`);
