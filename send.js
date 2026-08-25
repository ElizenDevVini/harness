import { spawn } from 'node:child_process';
import path from 'node:path';

const HUB_URL = 'http://127.0.0.1:4880/api/event';
const BACKOFF_MS = [250, 500, 1000, 2000, 4000];
const HUB_PATH = path.join(import.meta.dirname, 'hub.js');

let hubSpawned = false;

function isConnRefused(err) {
  return err.cause?.code === 'ECONNREFUSED' || err.code === 'ECONNREFUSED';
}

function spawnHubOnce() {
  if (hubSpawned) return;
  hubSpawned = true;
  spawn(process.execPath, [HUB_PATH], {
    cwd: import.meta.dirname,
    detached: true,
    stdio: 'ignore',
  }).unref();
}

async function attempt(body) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 1500);
  try {
    const res = await fetch(HUB_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    return res.ok;
  } catch (err) {
    if (isConnRefused(err)) throw err;
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function post(body, { retries = 5, spawnHub = false } = {}) {
  for (let i = 0; i <= retries; i++) {
    try {
      return await attempt(body);
    } catch (err) {
      if (!isConnRefused(err)) return false;
      if (spawnHub) spawnHubOnce();
      if (i === retries) return false;
      await new Promise((r) => setTimeout(r, BACKOFF_MS[i]));
    }
  }
  return false;
}
