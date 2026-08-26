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

  const roomsEl = document.getElementById('rooms');
  const emptyEl = document.getElementById('empty');
  const rooms = new Map();
  const images = {};
  let layout = null;
  let clockOffset = 0;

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

  function captionText(room) {
    let text = room.agent + ' · ' + room.name;
    if (room.task) text += ' · ' + room.task;
    if (room.sessions.length > 1) text += ' ·x' + room.sessions.length;
    return text;
  }

  function createRoomEntry(room) {
    const figure = document.createElement('figure');
    figure.className = 'room';
    const canvas = document.createElement('canvas');
    const caption = document.createElement('figcaption');
    figure.appendChild(canvas);
    figure.appendChild(caption);
    roomsEl.appendChild(figure);
    return { room, canvas, ctx: canvas.getContext('2d'), shown: 0, figure, caption };
  }

  function upsertRoom(room) {
    let entry = rooms.get(room.key);
    if (!entry) {
      entry = createRoomEntry(room);
      rooms.set(room.key, entry);
    }
    entry.room = room;
    entry.caption.textContent = captionText(room);
  }

  function removeRoom(key) {
    const entry = rooms.get(key);
    if (!entry) return;
    entry.figure.remove();
    rooms.delete(key);
  }

  function syncEmpty() {
    emptyEl.hidden = rooms.size > 0;
  }

  function connect() {
    const es = new EventSource('/api/stream');
    es.addEventListener('snapshot', (e) => {
      const d = JSON.parse(e.data);
      clockOffset = d.now - Date.now();
      const keys = new Set(d.rooms.map((r) => r.key));
      for (const key of [...rooms.keys()]) if (!keys.has(key)) removeRoom(key);
      for (const room of d.rooms) upsertRoom(room);
      syncEmpty();
    });
    es.addEventListener('room', (e) => {
      upsertRoom(JSON.parse(e.data));
      syncEmpty();
    });
    es.addEventListener('leave', (e) => {
      removeRoom(JSON.parse(e.data).key);
      syncEmpty();
    });
    es.addEventListener('time', (e) => {
      clockOffset = Number(e.data) - Date.now();
    });
    es.onerror = () => {
      es.close();
      setTimeout(connect, 3000 + Math.random() * 3000);
    };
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

  function renderRoom(entry, t) {
    const { ctx, canvas } = entry;
    const k = canvas.width / layout.size[0];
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

  function sizeCanvas(entry) {
    const dpr = window.devicePixelRatio || 1;
    const backing = Math.floor(entry.canvas.clientWidth * dpr);
    if (backing > 0 && entry.canvas.width !== backing) {
      entry.canvas.width = backing;
      entry.canvas.height = backing;
    }
  }

  let lastFrame = performance.now();
  function draw(now) {
    requestAnimationFrame(draw);
    const dt = (now - lastFrame) / 1000;
    lastFrame = now;
    const serverT = (Date.now() + clockOffset) / 1000;
    for (const entry of rooms.values()) {
      sizeCanvas(entry);
      updateWater(entry, dt);
      renderRoom(entry, serverT);
    }
  }

  fetch('layout.json')
    .then((r) => r.json())
    .then((l) => {
      layout = l;
      setupImages();
      requestAnimationFrame(draw);
    });
  connect();
})();
