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
  const SAMPLES = {
    idle: { line: '', water: 0 },
    thinking: { line: '', water: 10 },
    reading: { line: 'Read server.js', water: 25 },
    typing: { line: 'Edit router.js', water: 40 },
    running: { line: 'Bash npm test', water: 65 },
    waiting: { line: '', water: 55 },
    stumble: { line: 'TypeError', water: 45 },
    done: { line: 'done', water: 0 },
  };
  const TRIGGERS = {
    idle: 'nothing running',
    thinking: 'between steps, or reading a result',
    reading: 'Read, Grep, Glob, or a web search',
    typing: 'Edit or Write',
    running: 'a Bash command',
    waiting: 'a question or a permission prompt',
    stumble: 'a tool came back with an error',
    done: 'the agent finished its turn',
  };

  const images = {};
  let layout = null;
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

  function renderRoom(ctx, entry, t) {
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

  function sizeCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const backing = Math.floor(canvas.clientWidth * dpr);
    if (backing > 0 && canvas.width !== backing) {
      canvas.width = backing;
      canvas.height = backing;
    }
  }

  // ---- live rooms + dashboard cards ----

  const roomEntries = new Map();
  const cardEls = new Map();
  const dashboardEl = document.getElementById('dashboardGrid');
  const dashboardEmptyEl = document.getElementById('dashboardEmpty');
  const dashboardCountEl = document.getElementById('dashboardCount');

  function cardCaption(room) {
    let text = room.agent + ' · ' + room.name;
    const extra = room.task || room.line;
    if (extra) text += ' · ' + extra;
    return text;
  }

  function createCard(key) {
    const figure = document.createElement('figure');
    figure.className = 'room-card';
    const canvas = document.createElement('canvas');
    const caption = document.createElement('figcaption');
    figure.appendChild(canvas);
    figure.appendChild(caption);
    dashboardEl.appendChild(figure);
    cardEls.set(key, { figure, canvas, ctx: canvas.getContext('2d'), caption });
  }

  function removeCard(key) {
    const card = cardEls.get(key);
    if (!card) return;
    card.figure.remove();
    cardEls.delete(key);
  }

  function syncDashboard() {
    const n = roomEntries.size;
    dashboardEmptyEl.hidden = n > 0;
    dashboardCountEl.textContent = n + (n === 1 ? ' room' : ' rooms');
  }

  function upsertRoom(room) {
    let entry = roomEntries.get(room.key);
    if (!entry) {
      entry = { room, shown: 0 };
      roomEntries.set(room.key, entry);
      createCard(room.key);
    } else {
      entry.room = room;
    }
    cardEls.get(room.key).caption.textContent = cardCaption(room);
    syncDashboard();
  }

  function leaveRoom(key) {
    roomEntries.delete(key);
    removeCard(key);
    syncDashboard();
  }

  function syncSnapshot(d) {
    clockOffset = d.now - Date.now();
    const keys = new Set(d.rooms.map((r) => r.key));
    for (const key of [...roomEntries.keys()]) if (!keys.has(key)) leaveRoom(key);
    for (const room of d.rooms) upsertRoom(room);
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

  // ---- hero: newest live room, or a self-cycling demo ----

  const heroCanvas = document.getElementById('heroRoom');
  const heroCtx = heroCanvas.getContext('2d');
  const heroCaptionEl = document.getElementById('heroCaption');
  const demoEntry = { room: { agent: 'demo', name: '', state: 'idle', line: '', water: 0, since: Date.now() }, shown: 0 };
  let demoIndex = 0;

  function tickDemo() {
    demoIndex = (demoIndex + 1) % STATES.length;
    const state = STATES[demoIndex];
    const sample = SAMPLES[state];
    Object.assign(demoEntry.room, { state, line: sample.line, water: sample.water, since: Date.now() });
  }

  function pickHeroEntry() {
    if (roomEntries.size === 0) return demoEntry;
    let best = null;
    for (const entry of roomEntries.values()) {
      if (!best || entry.room.seenAt > best.room.seenAt) best = entry;
    }
    return best;
  }

  function heroCaption(entry) {
    if (entry === demoEntry) return 'demo';
    const r = entry.room;
    let text = r.agent + ' · ' + r.name;
    if (r.line) text += ' · ' + r.line;
    return text;
  }

  function renderHero(t) {
    const entry = pickHeroEntry();
    sizeCanvas(heroCanvas);
    renderRoom(heroCtx, entry, t);
    heroCaptionEl.textContent = heroCaption(entry);
  }

  function renderDashboard(t) {
    for (const [key, entry] of roomEntries) {
      const card = cardEls.get(key);
      if (!card) continue;
      sizeCanvas(card.canvas);
      renderRoom(card.ctx, entry, t);
    }
  }

  // ---- explainer room + 8-state gallery (static samples) ----

  function buildStaticRoom(container, room, water) {
    const canvas = document.createElement('canvas');
    container.appendChild(canvas);
    return { canvas, ctx: canvas.getContext('2d'), entry: { room, shown: water } };
  }

  const explainerRoom = buildStaticRoom(
    document.getElementById('explainerRoom'),
    { state: 'running', line: 'Bash npm test', water: 65, since: Date.now() },
    65
  );

  let staticGallery = [];

  function buildGallery() {
    const el = document.getElementById('gallery');
    staticGallery = STATES.map((state) => {
      const sample = SAMPLES[state];
      const figure = document.createElement('figure');
      figure.className = 'gallery-item';
      const holder = document.createElement('div');
      holder.className = 'gallery-canvas';
      const caption = document.createElement('figcaption');
      caption.innerHTML = '<strong>' + state + '</strong><span>' + TRIGGERS[state] + '</span>';
      figure.appendChild(holder);
      figure.appendChild(caption);
      el.appendChild(figure);
      const room = { state, line: sample.line, water: sample.water, since: Date.now() - 65000 };
      return buildStaticRoom(holder, room, sample.water);
    });
  }

  let lastStaticRender = 0;

  function renderStaticRooms(t, now) {
    if (!(images.room.loaded && images.sheet.loaded)) return;
    if (now - lastStaticRender < 125) return;
    lastStaticRender = now;
    sizeCanvas(explainerRoom.canvas);
    renderRoom(explainerRoom.ctx, explainerRoom.entry, t);
    for (const g of staticGallery) {
      sizeCanvas(g.canvas);
      renderRoom(g.ctx, g.entry, t);
    }
  }

  // ---- main loop ----

  let lastFrame = performance.now();

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = (now - lastFrame) / 1000;
    lastFrame = now;
    const serverT = (Date.now() + clockOffset) / 1000;
    for (const entry of roomEntries.values()) updateWater(entry, dt);
    updateWater(demoEntry, dt);
    renderHero(serverT);
    renderDashboard(serverT);
    renderStaticRooms(serverT, now);
  }

  fetch('layout.json')
    .then((r) => r.json())
    .then((l) => {
      layout = l;
      setupImages();
      buildGallery();
      requestAnimationFrame(animate);
    });

  syncDashboard();
  tickDemo();
  setInterval(tickDemo, 2200);
  connect();
})();
