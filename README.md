# harness

A browser room that shows Claude Code and Codex working.

Each connected agent session gets an isometric room with a character at a desk. The character's pose follows what the agent is doing (reading, typing, running commands, thinking, waiting on you, tripping over an error, finishing). Water rises with every tool call in the current turn and drains when the agent stops.

Everything runs locally. No accounts, no database, nothing leaves the machine.

## How it works

```
claude code  --hooks-->  hook.js  --POST-->
claude code  --stdio-->  mcp.js   --POST-->  hub.js :4880  --SSE-->  browser
codex        --stdio-->  mcp.js   --POST-->
```

- `hub.js` is a small express server on `127.0.0.1:4880`. It keeps rooms in memory, runs the state machine, and streams changes to the page over SSE.
- `mcp.js` is a stdio MCP server both agents launch. It registers a room for the session and exposes three tools: `harness_task`, `harness_status`, `harness_done`. If the hub is not running it starts it and opens the page.
- `hook.js` mirrors every Claude Code tool call into the room so Claude does not have to remember to report. Codex has no hooks, so it reports through the MCP tools only.

Rooms are keyed by agent and project directory. A room disappears when its session ends or goes silent for three minutes. The hub exits after ten idle minutes.

## Install

```
git clone https://github.com/ElizenDevVini/harness
cd harness
npm install
```

Claude Code:

```
claude mcp add -s user harness -- node "$PWD/mcp.js" --agent claude
```

Then add hooks to `~/.claude/settings.json` (replace the path):

```json
"hooks": {
  "SessionStart":     [{ "hooks": [{ "type": "command", "command": "node /path/to/harness/hook.js", "timeout": 5 }] }],
  "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "node /path/to/harness/hook.js", "timeout": 5 }] }],
  "PreToolUse":       [{ "matcher": "", "hooks": [{ "type": "command", "command": "node /path/to/harness/hook.js", "timeout": 5 }] }],
  "PostToolUse":      [{ "matcher": "", "hooks": [{ "type": "command", "command": "node /path/to/harness/hook.js", "timeout": 5 }] }],
  "Notification":     [{ "hooks": [{ "type": "command", "command": "node /path/to/harness/hook.js", "timeout": 5 }] }],
  "Stop":             [{ "hooks": [{ "type": "command", "command": "node /path/to/harness/hook.js", "timeout": 5 }] }],
  "SessionEnd":       [{ "hooks": [{ "type": "command", "command": "node /path/to/harness/hook.js", "timeout": 5 }] }]
}
```

Codex:

```
codex mcp add harness -- node "$PWD/mcp.js" --agent codex
```

Then append this to `~/.codex/AGENTS.md` so Codex knows when to report:

> A harness room visualizes this session. When you begin a task call harness_task with a short title. When your activity changes (reading, typing, running, thinking, waiting) call harness_status with that state and a one-line note. When finished call harness_done with a one-line summary.

The same paragraph in `~/.claude/CLAUDE.md` gives Claude rooms a task title in the caption. Hooks already cover the poses, so it is optional.

Codex gates MCP tool calls behind approval. In an interactive `codex` session you approve them once and the room updates. Under `codex exec` (non-interactive) there is no one to approve, so the calls are cancelled and the room stays idle. The room still appears and disappears with the session; only the status updates need the approval. Set your Codex approval policy to allow the harness tools if you want them to fire unattended.

Open `http://127.0.0.1:4880`. The hub opens it for you the first time a session joins. Set `HARNESS_NO_OPEN=1` to stop that.

## States

`idle` `thinking` `reading` `typing` `running` `waiting` `stumble` `done`

Hook mapping: Read, Grep, Glob, WebFetch, WebSearch are reading; Edit, Write, NotebookEdit are typing; Bash is running; Agent is thinking; AskUserQuestion and permission prompts are waiting. A tool result that looks like an error trips the character for a moment. Stop celebrates, drains the water, and settles back to idle.

## Art

Generated with Higgsfield from a single reference illustration. `design/gen.sh` runs the three jobs (room, desk, 4x4 character grid) with one style formula inserted byte-identical into every prompt. `tools/key.py` keys the green background, `tools/slice.py` detects the grid from the alpha projections and packs a uniform sprite sheet. Coordinates live in `public/layout.json`; regenerating art means re-measuring that file, not touching code.

## Run without agents

```
node hub.js
curl -X POST localhost:4880/api/event -H 'content-type: application/json' \
  -d '{"agent":"claude","cwd":"/tmp/demo","type":"join","name":"demo"}'
curl -X POST localhost:4880/api/event -H 'content-type: application/json' \
  -d '{"agent":"claude","cwd":"/tmp/demo","type":"hook","event":"PreToolUse","tool_name":"Edit","tool_input":{"file_path":"a.js"}}'
```
