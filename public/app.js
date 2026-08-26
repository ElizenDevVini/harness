(function () {
  const STATES = ['idle', 'thinking', 'reading', 'typing', 'running', 'waiting', 'stumble', 'done'];
  const NEON = {
    idle: '#ff9ac6', thinking: '#b48cff', reading: '#6ec3ff', typing: '#5ff2d8',
    running: '#ffb84d', waiting: '#ffe66d', stumble: '#ff4d4d', done: '#7dff8a',
  };
  const RIPPLES = [
    { dx: -220, dy: 40, phase: 0 },
    { dx: 260, dy: -30, phase: 1.4 },
    { dx: -60, dy: 160, phase: 2.7 },
    { dx: 320, dy: 120, phase: 4.1 },
  ];
  const GALLERY_SAMPLES = {
    idle: { line: '', water: 0 },
    thinking: { line: 'weighing the approach', water: 15 },
    reading: { line: 'Read src/app.js', water: 30 },
    typing: { line: 'Edit style.css', water: 45 },
    running: { line: 'Bash npm test', water: 65 },
    waiting: { line: 'needs your input', water: 55 },
    stumble: { line: 'command failed', water: 40 },
    done: { line: 'shipped the change', water: 85 },
  };

  const images = {};
  let layout = null;
  let island = null;
  let clockOffset = 0;

  // ---- room renderer, reused unchanged from the grid-of-rooms build ----

  function loadImage(src) {
    const img = new Image();
    img.loaded = false;
    img.onload = () => { img.loaded = true; };
    img.src = src;
    return img;
  }

  function setupImages() {
    images.room = loadImage(layout.room);
    images.desk = loadImage(layout.desk.src);
    images.sheet = loadImage(layout.sheet);
    const [, w, h] = layout.sheet.match(/_(\d+)x(\d+)_/);
    layout.cellW = Number(w);
    layout.cellH = Number(h);
  }

  function tracePolygon(ctx, points) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.closePath();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawRoomLayer(ctx) {
    if (images.room.loaded) {
      ctx.drawImage(images.room, 0, 0, layout.size[0], layout.size[1]);
      return;
    }
    ctx.fillStyle = '#f08aa6';
    ctx.fillRect(0, 0, layout.size[0], layout.size[1]);
    ctx.fillStyle = '#f4a8c0';
    tracePolygon(ctx, layout.floor);
    ctx.fill();
  }

  function drawCharacterFallback(ctx, c, state) {
    const r = c.h * 0.28;
    ctx.fillStyle = NEON[state];
    ctx.beginPath();
    ctx.arc(c.x, c.y - r, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a1a22';
    ctx.font = '72px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(state, c.x, c.y - r);
    ctx.textAlign = 'left';
  }

  function drawCharacterLayer(ctx, entry, t) {
    const state = entry.room.state;
    const fps = state === 'stumble' ? 4 : 2;
    const frame = STATES.indexOf(state) * 2 + (Math.floor(t * fps) % 2);
    const c = layout.character;
    if (!images.sheet.loaded) {
      drawCharacterFallback(ctx, c, state);
      return;
    }
    const cw = layout.cellW, ch = layout.cellH;
    const sx = (frame % 4) * cw;
    const sy = Math.floor(frame / 4) * ch;
    const h = c.h;
    const w = h * (cw / ch);
    ctx.drawImage(images.sheet, sx, sy, cw, ch, c.x - w / 2, c.y - h, w, h);
  }

  function drawDeskLayer(ctx) {
    const d = layout.desk;
    if (images.desk.loaded) {
      ctx.drawImage(images.desk, d.x, d.y, images.desk.width * d.scale, images.desk.height * d.scale);
      return;
    }
    ctx.fillStyle = '#3a2a30';
    roundRect(ctx, d.x, d.y, 340 * d.scale, 160 * d.scale, 18);
    ctx.fill();
  }

  function updateWater(entry, dt) {
    const target = entry.room.water;
    if (target > entry.shown) {
      entry.shown += (target - entry.shown) * 0.2;
    } else {
      entry.shown = Math.max(target, entry.shown - 33 * dt);
    }
  }

  function drawRipples(ctx, t, h) {
    const cx = layout.floor.reduce((s, p) => s + p[0], 0) / layout.floor.length;
    const cy = layout.floor.reduce((s, p) => s + p[1], 0) / layout.floor.length - h;
    ctx.strokeStyle = 'rgba(220,240,255,0.4)';
    ctx.lineWidth = 3;
    for (const rp of RIPPLES) {
      const r = 30 + 14 * Math.sin(t * 1.6 + rp.phase);
      ctx.beginPath();
      ctx.ellipse(cx + rp.dx, cy + rp.dy, r, r * 0.35, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawWaterLayer(ctx, entry, t) {
    const h = (entry.shown / 100) * layout.waterMax;
    if (h <= 0) return;
    ctx.save();
    tracePolygon(ctx, layout.interior);
    ctx.clip();
    const floorBottom = Math.max(...layout.floor.map((p) => p[1]));
    const interiorBottom = Math.max(...layout.interior.map((p) => p[1]));
    ctx.fillStyle = 'rgba(88,170,235,0.35)';
    ctx.fillRect(0, floorBottom - h, layout.size[0], interiorBottom - (floorBottom - h));
    ctx.fillStyle = 'rgba(160,215,255,0.30)';
    tracePolygon(ctx, layout.floor.map((p) => [p[0], p[1] - h]));
    ctx.fill();
    drawRipples(ctx, t, h);
    ctx.restore();
  }

  function truncateToWidth(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let cut = text;
    while (cut.length > 0 && ctx.measureText(cut + '…').width > maxWidth) cut = cut.slice(0, -1);
    return cut + '…';
  }

  function drawMonitorLayer(ctx, entry, t) {
    const m = layout.monitor;
    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.transform(1, m.skew, 0, 1, 0, 0);
    ctx.beginPath();
    ctx.rect(0, 0, m.w, m.h);
    ctx.clip();
    ctx.fillStyle = '#0a1f1a';
    ctx.fillRect(0, 0, m.w, m.h);
    ctx.fillStyle = '#9ff';
    ctx.font = '30px "IBM Plex Mono", monospace';
    ctx.textBaseline = 'top';
    const line = truncateToWidth(ctx, entry.room.line, m.w - 24);
    ctx.fillText(line, 8, 8);
    if (Math.floor(t * 2) % 2 === 0) {
      const w = ctx.measureText(line).width;
      ctx.fillRect(8 + w + 4, 8, 12, 30);
    }
    ctx.restore();
  }

  function drawClockLayer(ctx, serverT) {
    const c = layout.clock;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.transform(1, c.skew, 0, 1, 0, 0);
    ctx.fillStyle = '#241417';
    ctx.fillRect(0, 0, c.w, c.h);
    const d = new Date(serverT * 1000);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const colon = Math.floor(serverT) % 2 === 0 ? ':' : ' ';
    ctx.fillStyle = '#ff5a3c';
    ctx.font = '22px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hh + colon + mm, c.w / 2, c.h / 2);
    ctx.restore();
  }

  function drawNeonLayer(ctx, entry, t) {
    const n = layout.neon;
    const state = entry.room.state;
    if (state === 'waiting' && Math.floor(t * 2) % 2 === 0) return;
    const glow = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r);
    glow.addColorStop(0, NEON[state] + 'b0');
    glow.addColorStop(1, NEON[state] + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(n.x - n.r, n.y - n.r, n.r * 2, n.r * 2);
  }

  function drawBubbleLayer(ctx, entry, t) {
    const b = layout.bubble;
    const state = entry.room.state;
    ctx.fillStyle = '#2a1a22';
    ctx.font = '60px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    if (state === 'thinking') {
      ctx.fillText('.'.repeat((Math.floor(t * 2) % 3) + 1), b.x, b.y);
    } else if (state === 'waiting') {
      ctx.fillText('?', b.x, b.y);
    } else if (state === 'stumble') {
      ctx.fillText('!', b.x, b.y);
    } else if (state === 'idle' && Date.now() + clockOffset - entry.room.since > 60000) {
      const rise = (t * 20) % 60;
      ctx.globalAlpha = 1 - rise / 60;
      ctx.fillText('z z z', b.x, b.y - rise);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'left';
  }

  function renderRoomFrame(ctx, entry, t) {
    const k = ctx.canvas.width / layout.size[0];
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, layout.size[0], layout.size[1]);
    drawRoomLayer(ctx);
    drawCharacterLayer(ctx, entry, t);
    drawDeskLayer(ctx);
    drawWaterLayer(ctx, entry, t);
    drawMonitorLayer(ctx, entry, t);
    drawClockLayer(ctx, t);
    drawNeonLayer(ctx, entry, t);
    drawBubbleLayer(ctx, entry, t);
  }

  function sizeSquareCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const backing = Math.floor(canvas.clientWidth * dpr);
    if (backing > 0 && canvas.width !== backing) {
      canvas.width = backing;
      canvas.height = backing;
    }
  }

  // ---- rooms + plot assignment ----

  const roomEntries = new Map();
  const plotAssign = new Array(7).fill(null);
  const keyToPlot = new Map();

  function assignPlot(key) {
    if (keyToPlot.has(key)) return;
    const idx = plotAssign.indexOf(null);
    if (idx === -1) return;
    plotAssign[idx] = key;
    keyToPlot.set(key, idx);
  }

  function upsertRoom(room) {
    let entry = roomEntries.get(room.key);
    if (!entry) {
      entry = { room, shown: 0 };
      roomEntries.set(room.key, entry);
      assignPlot(room.key);
    } else {
      entry.room = room;
    }
  }

  function leaveRoom(key) {
    roomEntries.delete(key);
    const idx = keyToPlot.get(key);
    if (idx !== undefined) {
      plotAssign[idx] = null;
      keyToPlot.delete(key);
    }
    if (zoomKey === key) closeZoom();
  }

  function syncSnapshot(d) {
    clockOffset = d.now - Date.now();
    const keys = new Set(d.rooms.map((r) => r.key));
    for (const key of [...roomEntries.keys()]) if (!keys.has(key)) leaveRoom(key);
    const known = d.rooms.filter((r) => roomEntries.has(r.key));
    const fresh = d.rooms.filter((r) => !roomEntries.has(r.key)).sort((a, b) => a.joinedAt - b.joinedAt);
    for (const room of known) upsertRoom(room);
    for (const room of fresh) upsertRoom(room);
  }

  function connect() {
    const es = new EventSource('/api/stream');
    es.addEventListener('snapshot', (e) => syncSnapshot(JSON.parse(e.data)));
    es.addEventListener('room', (e) => upsertRoom(JSON.parse(e.data)));
    es.addEventListener('leave', (e) => leaveRoom(JSON.parse(e.data).key));
    es.addEventListener('time', (e) => { clockOffset = Number(e.data) - Date.now(); });
    es.onerror = () => {
      es.close();
      setTimeout(connect, 3000 + Math.random() * 3000);
    };
  }

  // ---- island canvas ----

  const islandCanvas = document.getElementById('island');
  const islandCtx = islandCanvas.getContext('2d');
  const TIDE_R0 = 34;

  function sizeIslandCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.floor(islandCanvas.clientWidth * dpr);
    const h = Math.floor(islandCanvas.clientHeight * dpr);
    if (w > 0 && (islandCanvas.width !== w || islandCanvas.height !== h)) {
      islandCanvas.width = w;
      islandCanvas.height = h;
    }
  }

  function drawTideRing(ctx, plot, entry, t) {
    const r = TIDE_R0 + (entry.shown / 100) * plot.tideMax;
    const [bx, by] = plot.base;
    ctx.fillStyle = 'rgba(84,182,182,0.26)';
    ctx.beginPath();
    ctx.ellipse(bx, by, r, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(190,236,228,0.32)';
    ctx.beginPath();
    ctx.ellipse(bx, by, r * 0.55, r * 0.55 * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    const pulse = 0.5 + 0.5 * Math.sin(t * 1.6);
    ctx.strokeStyle = `rgba(215,246,240,${0.2 + 0.2 * pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(bx, by, r * 0.82, r * 0.82 * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawBeacon(ctx, plot, state, t) {
    const r = 66 * (0.72 + 0.28 * Math.sin(t * 3));
    const color = NEON[state];
    const glow = ctx.createRadialGradient(plot.x, plot.y, 0, plot.x, plot.y, r);
    glow.addColorStop(0, color + 'c0');
    glow.addColorStop(1, color + '00');
    ctx.fillStyle = glow;
    ctx.fillRect(plot.x - r, plot.y - r, r * 2, r * 2);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(plot.x, plot.y, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawDimMarker(ctx, plot) {
    ctx.fillStyle = 'rgba(38,48,74,0.22)';
    ctx.beginPath();
    ctx.arc(plot.x, plot.y, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawPlot(ctx, plot, i, t) {
    const key = plotAssign[i];
    if (!key) {
      drawDimMarker(ctx, plot);
      return;
    }
    const entry = roomEntries.get(key);
    drawTideRing(ctx, plot, entry, t);
    drawBeacon(ctx, plot, entry.room.state, t);
  }

  function drawIsland(t) {
    const k = islandCanvas.width / island.size[0];
    islandCtx.setTransform(k, 0, 0, k, 0, 0);
    islandCtx.imageSmoothingEnabled = true;
    islandCtx.clearRect(0, 0, island.size[0], island.size[1]);
    if (images.island.loaded) {
      islandCtx.drawImage(images.island, 0, 0, island.size[0], island.size[1]);
    } else {
      islandCtx.fillStyle = island.bg;
      islandCtx.fillRect(0, 0, island.size[0], island.size[1]);
    }
    island.plots.forEach((plot, i) => drawPlot(islandCtx, plot, i, t));
  }

  function handleIslandClick(e) {
    const rect = islandCanvas.getBoundingClientRect();
    const ix = ((e.clientX - rect.left) / rect.width) * island.size[0];
    const iy = ((e.clientY - rect.top) / rect.height) * island.size[1];
    let bestKey = null;
    let bestDist = 90;
    island.plots.forEach((plot, i) => {
      const key = plotAssign[i];
      if (!key) return;
      const d = Math.hypot(plot.x - ix, plot.y - iy);
      if (d < bestDist) {
        bestDist = d;
        bestKey = key;
      }
    });
    if (bestKey) openZoom(bestKey);
  }

  // ---- status bubbles (DOM) ----

  const bubblesEl = document.getElementById('bubbles');
  const bubbleEls = new Map();

  function makeBubbleEl() {
    const el = document.createElement('div');
    el.className = 'bubble';
    el.innerHTML = '<div class="pill"><span class="dot"></span><span class="text">' +
      '<span class="name"></span><span class="line"></span></span></div><div class="stem"></div>';
    bubblesEl.appendChild(el);
    return el;
  }

  function syncBubbleEls() {
    for (const key of [...bubbleEls.keys()]) {
      if (!keyToPlot.has(key)) {
        bubbleEls.get(key).remove();
        bubbleEls.delete(key);
      }
    }
    for (const key of keyToPlot.keys()) {
      if (!bubbleEls.has(key)) bubbleEls.set(key, makeBubbleEl());
    }
  }

  function updateBubble(key, el, plot, entry, scaleX, scaleY) {
    const state = entry.room.state;
    el.style.left = plot.bubble[0] * scaleX + 'px';
    el.style.top = plot.bubble[1] * scaleY + 'px';
    el.className = 'bubble' + (state === 'waiting' ? ' state-waiting' : '');
    el.querySelector('.dot').style.background = NEON[state];
    el.querySelector('.name').textContent = entry.room.name;
    el.querySelector('.line').textContent = entry.room.line || state;
  }

  function positionBubbles() {
    syncBubbleEls();
    const scaleX = islandCanvas.clientWidth / island.size[0];
    const scaleY = islandCanvas.clientHeight / island.size[1];
    for (const [key, el] of bubbleEls) {
      const idx = keyToPlot.get(key);
      const entry = roomEntries.get(key);
      updateBubble(key, el, island.plots[idx], entry, scaleX, scaleY);
    }
  }

  // ---- offshore strip ----

  const offshoreEl = document.getElementById('offshore');
  const offshoreChips = new Map();

  function makeOffshoreChip() {
    const chip = document.createElement('div');
    chip.className = 'offshore-chip';
    chip.innerHTML = '<span class="dot"></span><span></span>';
    offshoreEl.appendChild(chip);
    return chip;
  }

  function renderOffshore() {
    const overflow = [...roomEntries.keys()].filter((key) => !keyToPlot.has(key));
    for (const key of [...offshoreChips.keys()]) {
      if (!overflow.includes(key)) {
        offshoreChips.get(key).remove();
        offshoreChips.delete(key);
      }
    }
    for (const key of overflow) {
      if (!offshoreChips.has(key)) offshoreChips.set(key, makeOffshoreChip());
      const entry = roomEntries.get(key);
      const chip = offshoreChips.get(key);
      chip.querySelector('.dot').style.background = NEON[entry.room.state];
      chip.querySelector('span:last-child').textContent = entry.room.agent + ' · ' + entry.room.name;
    }
    offshoreEl.hidden = overflow.length === 0;
  }

  // ---- zoom overlay ----

  const overlayEl = document.getElementById('overlay');
  const zoomCanvas = document.getElementById('zoom');
  const zoomCtx = zoomCanvas.getContext('2d');
  const zoomCaptionEl = document.getElementById('zoomCaption');
  let zoomKey = null;

  function openZoom(key) {
    zoomKey = key;
    overlayEl.hidden = false;
  }

  function closeZoom() {
    zoomKey = null;
    overlayEl.hidden = true;
  }

  function zoomCaption(room) {
    let text = room.agent + ' · ' + room.name;
    const extra = room.task || room.line;
    if (extra) text += ' · ' + extra;
    return text;
  }

  function renderZoom(t) {
    if (!zoomKey) return;
    const entry = roomEntries.get(zoomKey);
    if (!entry) {
      closeZoom();
      return;
    }
    sizeSquareCanvas(zoomCanvas);
    renderRoomFrame(zoomCtx, entry, t);
    zoomCaptionEl.textContent = zoomCaption(entry.room);
  }

  overlayEl.addEventListener('click', (e) => { if (e.target === overlayEl) closeZoom(); });
  document.getElementById('zoomClose').addEventListener('click', closeZoom);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && zoomKey) closeZoom(); });

  // ---- states gallery ----

  let gallery = [];

  function buildGallery() {
    const el = document.getElementById('gallery');
    gallery = STATES.map((state) => {
      const sample = GALLERY_SAMPLES[state];
      const figure = document.createElement('figure');
      figure.className = 'gallery-item';
      const canvas = document.createElement('canvas');
      const caption = document.createElement('figcaption');
      caption.textContent = state;
      figure.appendChild(canvas);
      figure.appendChild(caption);
      el.appendChild(figure);
      const room = { state, line: sample.line, water: sample.water, since: Date.now() - 65000 };
      return { canvas, ctx: canvas.getContext('2d'), entry: { room, shown: sample.water } };
    });
  }

  let lastGalleryRender = 0;

  function renderGallery(t, now) {
    if (!(images.room.loaded && images.sheet.loaded)) return;
    if (now - lastGalleryRender < 125) return;
    lastGalleryRender = now;
    for (const g of gallery) {
      sizeSquareCanvas(g.canvas);
      renderRoomFrame(g.ctx, g.entry, t);
    }
  }

  function buildStateKey() {
    const el = document.getElementById('stateKey');
    for (const state of STATES) {
      const item = document.createElement('div');
      item.className = 'state-key-item';
      item.innerHTML = '<span class="dot"></span><span></span>';
      item.querySelector('.dot').style.background = NEON[state];
      item.querySelector('span:last-child').textContent = state;
      el.appendChild(item);
    }
  }

  // ---- count text ----

  const countEl = document.getElementById('count');
  const emptyEl = document.getElementById('empty');

  function updateCount() {
    const n = roomEntries.size;
    emptyEl.hidden = n > 0;
    countEl.textContent = n > 0 ? n + (n === 1 ? ' agent' : ' agents') + ' on the island' : '';
  }

  // ---- main loop ----

  let lastFrame = performance.now();

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = (now - lastFrame) / 1000;
    lastFrame = now;
    const serverT = (Date.now() + clockOffset) / 1000;
    for (const entry of roomEntries.values()) updateWater(entry, dt);
    sizeIslandCanvas();
    drawIsland(serverT);
    positionBubbles();
    renderOffshore();
    renderZoom(serverT);
    renderGallery(serverT, now);
    updateCount();
  }

  islandCanvas.addEventListener('click', handleIslandClick);
  window.addEventListener('resize', sizeIslandCanvas);

  Promise.all([
    fetch('layout.json').then((r) => r.json()),
    fetch('island.json').then((r) => r.json()),
  ]).then(([l, isl]) => {
    layout = l;
    island = isl;
    setupImages();
    images.island = loadImage(island.image);
    buildGallery();
    buildStateKey();
    requestAnimationFrame(animate);
  });

  connect();
})();
