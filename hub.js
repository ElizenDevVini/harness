import express from 'express';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = 4880;
const HOST = '127.0.0.1';
const DIR = import.meta.dirname;
const ROOM_TTL_MS = 3 * 60 * 1000;
const SWEEP_MS = 30 * 1000;
const IDLE_EXIT_MS = 10 * 60 * 1000;
const OPEN_COOLDOWN_MS = 10 * 60 * 1000;

const TOOL_STATE = {
  Read: 'reading', Grep: 'reading', Glob: 'reading', LS: 'reading',
  WebFetch: 'reading', WebSearch: 'reading',
  Edit: 'typing', Write: 'typing', MultiEdit: 'typing', NotebookEdit: 'typing',
  Bash: 'running',
  Agent: 'thinking', Task: 'thinking',
  AskUserQuestion: 'waiting',
};

const rooms = new Map();
const clients = new Set();
// a session keeps the room of the first cwd it reported, so cd inside the session does not spawn rooms
const sessionKeys = new Map();
let lastOpen = 0;
let emptySince = null;

function realCwd(cwd) {
  try {
    return fs.realpathSync(cwd);
  } catch {
    return path.resolve(cwd);
  }
}

function broadcast(type, data) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(msg);
    } catch {
      clients.delete(res);
    }
  }
}

function pub(room) {
  const { timer, ...rest } = room;
  return rest;
}

function set(room, patch) {
  clearTimeout(room.timer);
  room.timer = null;
  if (patch.state && patch.state !== room.state) patch.since = Date.now();
  Object.assign(room, patch);
  room.seenAt = Date.now();
}

function schedule(room, next, ms) {
  clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    if (next.state && next.state !== room.state) next.since = Date.now();
    Object.assign(room, next);
    room.seenAt = Date.now();
    room.timer = null;
    broadcast('room', pub(room));
  }, ms);
}

function deleteRoom(key, room) {
  clearTimeout(room.timer);
  rooms.delete(key);
  for (const [sid, k] of sessionKeys) if (k === key) sessionKeys.delete(sid);
  broadcast('leave', { key });
}

function roomKey(agent, cwd, body) {
  const sid = body.type === 'hook' ? body.session_id : null;
  if (sid && sessionKeys.has(sid)) return sessionKeys.get(sid);
  const key = `${agent}:${realCwd(cwd)}`;
  if (sid) sessionKeys.set(sid, key);
  return key;
}

function summary(input) {
  if (!input) return '';
  if (input.file_path) return path.basename(input.file_path);
  if (input.command) return String(input.command).slice(0, 40);
  if (input.pattern) return input.pattern;
  if (input.description) return input.description;
  return '';
}

function hasError(response) {
  if (response == null) return false;
  let obj = response;
  if (typeof response === 'string') {
    try {
      obj = JSON.parse(response);
    } catch {
      // hook.js truncates tool_response to 500 chars, which can cut mid-JSON;
      // still catch is_error if it lands before the cut, else scan a short prefix
      return /"is_error"\s*:\s*true/.test(response) || /\berror\b/i.test(response.slice(0, 120));
    }
  }
  if (obj && typeof obj === 'object') return obj.is_error === true || Boolean(obj.error);
  return /\berror\b/i.test(String(obj).slice(0, 120));
}

function applyHook(room, ev) {
  const { event, tool_name, tool_input, tool_response, user_prompt, session_id } = ev;
  if (tool_name && tool_name.startsWith('mcp__harness__')) return;

  if (event === 'SessionStart') {
    if (session_id && !room.sessions.includes(session_id)) room.sessions.push(session_id);
    set(room, { state: 'idle', line: 'session started' });
  } else if (event === 'UserPromptSubmit') {
    set(room, { state: 'thinking', turn: room.turn + 1, line: String(user_prompt || '').slice(0, 60) });
  } else if (event === 'PreToolUse') {
    const state = TOOL_STATE[tool_name] || 'typing';
    const line = `${tool_name} ${summary(tool_input)}`.trim().slice(0, 80);
    set(room, { state, water: Math.min(100, room.water + 2), line });
  } else if (event === 'PostToolUse') {
    if (hasError(tool_response)) {
      set(room, { state: 'stumble' });
      schedule(room, { state: 'thinking' }, 1500);
    } else {
      set(room, { state: 'thinking' });
    }
  } else if (event === 'Notification') {
    set(room, { state: 'waiting' });
  } else if (event === 'Stop') {
    set(room, { state: 'done', water: 0 });
    schedule(room, { state: 'idle' }, 2000);
  } else if (event === 'SubagentStop') {
    room.seenAt = Date.now();
  } else if (event === 'SessionEnd') {
    room.sessions = room.sessions.filter((s) => s !== session_id);
    sessionKeys.delete(session_id);
    room.seenAt = Date.now();
  }
}

function applyMcp(room, type, ev) {
  if (type === 'task') {
    const title = String(ev.title || '').slice(0, 80);
    set(room, { task: title, state: 'thinking', line: `task: ${title}`.slice(0, 80) });
  } else if (type === 'status') {
    const note = ev.note ? String(ev.note).slice(0, 80) : '';
    set(room, { state: ev.state, line: note, water: Math.min(100, room.water + 5) });
    if (ev.state === 'stumble') schedule(room, { state: 'thinking' }, 1500);
  } else if (type === 'done') {
    const line = String(ev.summary || '').slice(0, 80);
    set(room, { state: 'done', water: 0, line });
    schedule(room, { state: 'idle' }, 2000);
  }
}

function createRoom(key, agent, cwd, body) {
  const now = Date.now();
  return {
    key, agent, cwd,
    name: body.name || path.basename(cwd),
    task: '', state: 'idle', since: now, line: '',
    water: 0, turn: 0, sessions: [], procs: 0,
    joinedAt: now, seenAt: now, timer: null,
  };
}

function maybeOpenBrowser() {
  if (process.env.HARNESS_NO_OPEN) return;
  if (clients.size > 0) return;
  const now = Date.now();
  if (now - lastOpen < OPEN_COOLDOWN_MS) return;
  lastOpen = now;
  spawn('open', [`http://${HOST}:${PORT}`], { stdio: 'ignore' }).unref();
}

const app = express();
app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(DIR, 'public')));

app.post('/api/event', (req, res) => {
  const body = req.body || {};
  const { agent, cwd, type } = body;
  if (!agent || !cwd || !type) {
    return res.status(400).json({ error: 'agent, cwd and type are required' });
  }
  const key = roomKey(agent, cwd, body);

  if (type === 'leave') {
    const room = rooms.get(key);
    if (room) {
      room.procs = Math.max(0, room.procs - 1);
      if (room.procs === 0) deleteRoom(key, room);
      else broadcast('room', pub(room));
    }
    return res.json({ ok: true });
  }

  let room = rooms.get(key);
  if (!room) {
    room = createRoom(key, agent, realCwd(cwd), body);
    rooms.set(key, room);
  }

  if (type === 'join') {
    room.procs += 1;
    if (body.name) room.name = body.name;
    room.seenAt = Date.now();
    maybeOpenBrowser();
  } else if (type === 'heartbeat') {
    room.seenAt = Date.now();
  } else if (type === 'hook') {
    applyHook(room, body);
    if (body.event === 'SessionEnd' && room.procs === 0) {
      deleteRoom(key, room);
      return res.json({ ok: true });
    }
  } else if (type === 'task' || type === 'status' || type === 'done') {
    applyMcp(room, type, body);
  }

  broadcast('room', pub(room));
  res.json({ ok: true });
});

app.get('/api/rooms', (req, res) => {
  res.json({ now: Date.now(), rooms: [...rooms.values()].map(pub) });
});

app.get('/api/stream', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    Connection: 'keep-alive',
  });
  res.flushHeaders();
  res.write(`event: snapshot\ndata: ${JSON.stringify({ now: Date.now(), rooms: [...rooms.values()].map(pub) })}\n\n`);
  clients.add(res);
  const cleanup = () => clients.delete(res);
  req.on('close', cleanup);
  req.on('error', cleanup);
});

setInterval(() => {
  for (const res of clients) {
    try {
      res.write(`event: time\ndata: ${Date.now()}\n\n`);
    } catch {
      clients.delete(res);
    }
  }
}, 25000);

setInterval(() => {
  const now = Date.now();
  for (const [key, room] of rooms) {
    if (now - room.seenAt > ROOM_TTL_MS) deleteRoom(key, room);
  }
  if (rooms.size === 0 && clients.size === 0) {
    if (emptySince === null) emptySince = now;
    else if (now - emptySince > IDLE_EXIT_MS) process.exit(0);
  } else {
    emptySince = null;
  }
}, SWEEP_MS);

const server = app.listen(PORT, HOST);
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') process.exit(0);
  console.error(`harness hub: ${err.message}`);
  process.exit(1);
});
