# harness island: build spec

Evolve the harness page from a grid of cutaway rooms into a live isometric island world plus an extensive scrolling site, in the flat-shaded iso style of `design/island_ref.png`. Higgsfield generates the island; everything live (bubbles, tide, glyphs, zoom room) is drawn in canvas/DOM.

## Mental model
- The **island** is the overview. It has a fixed set of **plots** (zones: fortress, forest, mountain, cave, pond, grove...). Coordinates for each plot live in `public/island.json`.
- Each connected **agent session** (a room from the SSE `/api/stream`, keyed `agent:cwd`) is assigned to the next free plot in join order. When it leaves, the plot frees.
- Each active plot shows: a floating **status bubble** (rounded pill with a state glyph + the agent name and current line, like the reference's floating bubbles), a soft **activity beacon** pulsing in the state color, and a **tide ring** at the plot base whose radius grows with the room's `water` (0..100) and drains on stop. Empty plots are dim.
- Clicking an active plot opens the **zoom room**: the existing cutaway-room renderer for that one agent, in an overlay. This reuses all the room draw code.

## Reuse (do not rewrite)
The current `public/app.js` already contains a full room renderer: `drawRoomLayer, drawCharacterLayer, drawDeskLayer, drawWaterLayer, drawMonitorLayer, drawClockLayer, drawNeonLayer, drawBubbleLayer`, the `STATES` and `NEON` tables, `loadImage/setupImages`, and the SSE `connect()` with `snapshot/room/leave/time` listeners. Keep the room drawing functions and the SSE wiring. Replace only the top-level layout (was: one canvas per room in a grid) with: one island canvas + a zoom overlay that calls the room functions for the selected room. Room assets stay in `public/assets/` (`room.png`, `desk_front.png`, `character_f16_...png`) and `public/layout.json` stays the room coordinate file.

## Files
- `public/index.html` — the site shell (sections below).
- `public/style.css` — flat-iso palette, periwinkle background sampled from the island (`--bg`), off-white cards, one accent per state. No gradients except flat shadow tones. IBM Plex Mono for UI text, a rounded sans (e.g. Baloo 2 / Quicksand from Google Fonts) for headings to match the playful map look.
- `public/app.js` — island renderer + plot assignment + bubbles/tide/beacon + zoom overlay reusing room functions + SSE.
- `public/island.json` — `{ image, size:[w,h], plots:[ {id, name, x, y, bubble:[bx,by], base:[fx,fy], tideMax} ... ] }`. Coordinates are in island-image pixel space. Measured on the generated island (filled in separately, placeholders provided).
- `public/assets/island.png` — the generated flat-iso island.

## Sections (single scrolling page, island palette)
1. **Hero: live island.** Full-viewport-width island canvas centered on the periwinkle. Small overlaid wordmark "harness" top-left and a one-line tagline. Below the island, a quiet line: "N agents on the island" (live count), and the empty state when zero: "no agents connected — start claude or codex in a project".
2. **Legend.** A row of small cards: bubble = current activity, beacon color = state, tide = how deep into the task, click a plot to enter its room. Plus a compact key of the 8 states with their colors and one-word poses.
3. **How it works.** The flow claude/codex → hooks/mcp → hub → island, drawn as a simple flat-iso styled diagram (CSS/SVG boxes in the palette, no external images). Three short paragraphs: hooks mirror Claude's tool calls; mcp tools let either agent report; the hub streams to this page over SSE. Everything local.
4. **States gallery.** The 8 character states, each a small framed room thumbnail (render each state once to an offscreen canvas from the room functions, or show the montage). Label each.
5. **Install.** The two commands for Claude and two for Codex, the hooks JSON (collapsible), the Codex approval note. Copy from README.
6. **Footer.** Repo link, "runs locally, nothing leaves your machine".

## Island rendering detail (app.js)
- One `<canvas id="island">` sized to its CSS width x dpr; draw in island-image pixel space via `setTransform(k,...)`, `k = backingWidth / island.size[0]`. `imageSmoothingEnabled = true`.
- Draw order per frame: island.png; then for each plot: if assigned to a room, tide ring at `base` (translucent teal ellipse, radius = `r0 + water/100 * tideMax`, plus a lighter inner ellipse, gentle ripple), beacon glow at `x,y` in `NEON[state]` pulsing with t, and a small state glyph; if unassigned, a dim marker. Bubbles are DOM elements (absolutely positioned over the canvas, updated each frame from plot screen coords) so their text stays crisp: a rounded pill showing a state icon, the agent name, and the truncated `line`; pill border/tint = `NEON[state]`; `waiting` pill pulses. Anchor the pill above `bubble[bx,by]` with a little stem.
- Plot assignment: keep `Map<roomKey, plotIndex>` and a free list. On `snapshot` rebuild; on `room` upsert (assign if new); on `leave` free. If agents exceed plots, extra rooms list in a small "waiting offshore" strip under the island (name + state dot), no plot.
- Hit testing: click on the canvas maps to the nearest assigned plot within a radius → open zoom overlay for that room. Esc or a close button exits.
- Zoom overlay: a centered card with a `<canvas>` at the room's 2048 space; run the existing room draw functions for the selected room each frame while open; caption `agent · name · task/line`. Keep updating from live SSE so the room animates in real time. Reuse `layout.json` and room assets.

## Behavior parity
Keep: SSE reconnect with jitter, `time` clockOffset, snapshot rebuild, leave removal, the room state→frame animation, water easing (rise 0.2/frame, drain ~33/s), neon colors, glyphs. Water on the island tide uses the same eased value.

## Constraints (user's rules)
Vanilla JS, no framework, no build. No gradients on UI (flat fills + one shadow tone), no ALL-CAPS hero, no meaningless stat rows, no emojis, no em dashes, functions under 50 lines, no dead code, comments only for non-obvious why. Keep it quiet and legible; the island is the content.
