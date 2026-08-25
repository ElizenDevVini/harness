import { post } from './send.js';

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function trimStrings(input) {
  if (!input || typeof input !== 'object') return input;
  const out = {};
  for (const [k, v] of Object.entries(input)) {
    out[k] = typeof v === 'string' ? v.slice(0, 200) : v;
  }
  return out;
}

async function main() {
  const raw = await readStdin();

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return;
  }

  const {
    session_id, cwd, hook_event_name, tool_name, tool_input,
    tool_response, reason, user_prompt,
  } = payload;

  await post({
    agent: 'claude',
    cwd,
    type: 'hook',
    session_id,
    event: hook_event_name,
    tool_name,
    tool_input: trimStrings(tool_input),
    tool_response: tool_response == null ? null : JSON.stringify(tool_response).slice(0, 500),
    reason: reason ?? null,
    user_prompt: typeof user_prompt === 'string' ? user_prompt.slice(0, 200) : null,
  }, { retries: 0, spawnHub: false });
}

main()
  .catch((err) => console.error(`harness hook.js: ${err.message}`))
  .finally(() => process.exit(0));
