import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import path from 'node:path';
import { post } from './send.js';

const args = process.argv.slice(2);
const agentFlag = args.indexOf('--agent');
const agent = agentFlag !== -1 && args[agentFlag + 1] === 'codex' ? 'codex' : 'claude';

const cwd = process.cwd();
const name = path.basename(cwd);
const STATES = ['idle', 'thinking', 'reading', 'typing', 'running', 'waiting', 'stumble', 'done'];

function ok() {
  return { content: [{ type: 'text', text: 'ok' }] };
}

function unreachable() {
  return {
    content: [{ type: 'text', text: 'harness hub unreachable, continuing without visualization' }],
    isError: false,
  };
}

const pending = new Set();

async function report(event) {
  const call = post({ agent, cwd, ...event }, { spawnHub: true });
  pending.add(call);
  const reached = await call;
  pending.delete(call);
  return reached ? ok() : unreachable();
}

const server = new McpServer({ name: 'harness', version: '1.0.0' });

server.registerTool(
  'harness_task',
  {
    description: 'Set the current task title shown in the harness room.',
    inputSchema: {
      title: z.string().max(80).describe('Short task title, at most 80 characters'),
    },
  },
  async ({ title }) => report({ type: 'task', title }),
);

server.registerTool(
  'harness_status',
  {
    description: 'Report the current activity state shown in the harness room.',
    inputSchema: {
      state: z.enum(STATES).describe('Current activity state'),
      note: z.string().max(120).optional().describe('One-line note, at most 120 characters'),
    },
  },
  async ({ state, note }) => report({ type: 'status', state, note }),
);

server.registerTool(
  'harness_done',
  {
    description: 'Report the task as finished with a one-line summary.',
    inputSchema: {
      summary: z.string().max(120).describe('One-line summary, at most 120 characters'),
    },
  },
  async ({ summary }) => report({ type: 'done', summary }),
);

let left = false;
async function leaveAndExit() {
  if (left) return;
  left = true;
  // drain in-flight tool-call reports first so a status/task/done sent right
  // before teardown still lands, instead of racing the hub spawn it kicked off
  await Promise.allSettled(pending);
  await post({ agent, cwd, type: 'leave' }, { spawnHub: false, retries: 0 });
  process.exit(0);
}

process.stdin.on('end', leaveAndExit);
process.stdin.on('close', leaveAndExit);
process.on('SIGTERM', leaveAndExit);
process.on('SIGINT', leaveAndExit);
process.on('SIGHUP', leaveAndExit);

await server.connect(new StdioServerTransport());
console.error(`[harness] mcp server ready on stdio, agent=${agent}, room=${name}`);

await post({ agent, cwd, type: 'join', name, pid: process.pid }, { spawnHub: true });

setInterval(() => {
  post({ agent, cwd, type: 'heartbeat' }, { spawnHub: false, retries: 0 });
}, 30000).unref();
