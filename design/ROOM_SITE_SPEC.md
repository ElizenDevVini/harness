# harness room site: build spec

Remove the island entirely. The page is now about ONE thing: the room that reacts to a coding agent. Three parts: a live hero room, a plain explainer of how rooms work, and a live dashboard of every connected agent's room.

Edit ONLY public/index.html, public/style.css, public/app.js. Do not touch hub.js/mcp.js/hook.js/send.js/tools/design. Keep public/assets/{room.png,desk_front.png,character_f16_463x555_g4x4.png} and public/layout.json (room inputs). Delete public/island.json usage. Do not reference public/assets/island.png at all.

## Reuse (this already exists, do not rewrite)
The room renderer lives in design/room-grid-backup/app.js AND in the current public/app.js: loadImage, setupImages, STATES, NEON, tracePolygon, roundRect, drawCharacterFallback, drawCharacterLayer, drawDeskLayer, updateWater, drawRipples, drawWaterLayer, drawMonitorLayer, drawClockLayer, drawNeonLayer, drawBubbleLayer, renderRoom composition, and the SSE connect() (snapshot/room/leave/time, clockOffset, reconnect jitter). Keep all of it. The room draws one agent's cutaway into a canvas in 2048 pixel space from layout.json. Reuse it for: the hero room, the 8-state gallery, and every dashboard card.

## Data
SSE /api/stream gives rooms keyed agent:cwd with {agent,name,cwd,task,state,line,water,since,sessions}. Maintain the live Map as today.

## Page (single scroll, warm paper theme to match the room)
Palette: background #f5f4f2 (same paper as the room art so rooms sit seamlessly), cards #ffffff with a soft shadow, ink #26221f, one warm accent #d8663f used sparingly. Body/labels IBM Plex Mono; headings a friendly rounded or humanist font via Google Fonts (Fraunces or Baloo 2). No gradients, no ALL-CAPS hero, no emojis, no em dashes, no meaningless number rows.

### 1. Hero: a live room
A large single room canvas, centered, prominent. It features the most-recently-active connected room (max seenAt). If NO rooms are connected, show a built-in DEMO room that cycles through the 8 states on a timer (about 2.2s each) with sensible demo lines (e.g. reading "Read server.js", typing "Edit router.js", running "Bash npm test", waiting "", stumble "TypeError", done "done") and water that ramps while working and resets on the done step, so the hero is never static. When a real room connects, the hero switches to it. Above/beside: wordmark "harness" and one plain line: "a room that reacts to your coding agent, in real time". Under the room, a live caption line: agent · name · current line (or "demo" when showing the demo).

### 2. How rooms work (the explainer, use this copy close to verbatim)
Lead: "Each coding agent gets a room. The room reacts to what the agent does as it happens. Nothing on screen is scripted; every change is the agent actually working."

Then a labeled parts list (render as a small room image or the hero, with five titled callout cards next to it; do NOT draw hard-to-place SVG pointer lines, just titled cards is fine):
- Character: "acts out what the agent is doing right now: reading files, typing edits, running commands, thinking between steps, waiting on you, or finishing up."
- Water: "the floor floods as the agent works. Every tool call in the current turn raises the water a little. When the agent stops, it drains."
- Screen: "shows the last thing the agent touched, like the file it edited or the command it ran."
- Clock: "real wall-clock time."
- Sign: "glows in the color of the current state."

Then the 8-state gallery: each state a small room thumbnail (reuse renderer) with the state name and what triggers it:
idle "nothing running", thinking "between steps, or reading a result", reading "Read, Grep, Glob, or a web search", typing "Edit or Write", running "a Bash command", waiting "a question or a permission prompt", stumble "a tool came back with an error", done "the agent finished its turn".

Then one paragraph, "where it comes from": "Claude Code reports through hooks, so every tool call shows up without the agent having to remember. Codex reports through three MCP tools it can call itself. A small local hub collects the events and streams them to this page. Everything runs on your machine."

### 3. Dashboard: every room, live
Heading "dashboard" with a live count "N rooms". A responsive grid (repeat(auto-fill, minmax(360px, 1fr))) of room cards, one per connected session, each a room canvas + caption (agent · name, plus task or current line). Updates in real time from SSE: cards appear on join, update on activity, remove on leave. Zero-state line when empty: "no agents connected. start claude or codex in a project and its room appears here." The hero and the dashboard share the one requestAnimationFrame loop and the one updateWater per room per frame.

### 4. Install
Same content as README: git clone, claude mcp add + hooks JSON in a collapsible details, codex mcp add + the AGENTS.md paragraph + the Codex approval note. Copy the exact text from /Users/ash/harness/README.md.

### 5. Footer
Repo link https://github.com/ElizenDevVini/harness and "runs locally, nothing leaves your machine".

## Rules
Vanilla JS, no framework, no build. Functions under 50 lines. No comments restating code. No dead code. No island code left behind. Reuse the room functions rather than duplicating them.

## Verify
The hub runs on http://127.0.0.1:4880 and serves public/. Load it in claude-in-chrome. With zero rooms, confirm the hero demo cycles states and water. Then seed rooms via curl (join + hook PreToolUse with tool_name Read/Edit/Bash, a Notification, a Stop) and confirm the hero switches to the newest live room and the dashboard grid fills, updates, and removes on leave. Scroll every section, confirm the explainer and 8-state gallery render, read_console_messages(onlyErrors) is clean. Fix what breaks. Do not kill the hub. Do not commit. Report files+line counts, what each screenshot showed, console errors, anything unresolved.
