// Full-screen HUD canvas: coordinate grid that tracks the map, radar sweep and connected telemetry particles.

const ACCENTS = ['6,182,212', '16,185,129', '245,158,11'];

export function startBackground(canvas, map) {
  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let w = 0;
  let h = 0;
  let dpr = 1;
  let particles = [];
  const mouse = { x: -9999, y: -9999 };
  const gridOffset = { x: 0, y: 0 };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(90, (w * h) / 22000));
    particles = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.25,
      r: Math.random() * 1.4 + 0.6,
      c: ACCENTS[Math.floor(Math.random() * ACCENTS.length)],
      glow: 0,
    }));
  }

  // Keep the grid locked to the map while panning, so it reads as a coordinate overlay.
  if (map) {
    let anchor = map.getCenter();
    let base = map.latLngToContainerPoint(anchor);
    const track = () => {
      const pt = map.latLngToContainerPoint(anchor);
      gridOffset.x += pt.x - base.x;
      gridOffset.y += pt.y - base.y;
      base = pt;
    };
    map.on('move', track);
    map.on('zoomend', () => { anchor = map.getCenter(); base = map.latLngToContainerPoint(anchor); });
  }

  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
  window.addEventListener('pointerleave', () => { mouse.x = mouse.y = -9999; });
  resize();

  const SWEEP_PERIOD = 6000;

  function drawGrid() {
    const step = 64;
    const ox = ((gridOffset.x % step) + step) % step;
    const oy = ((gridOffset.y % step) + step) % step;
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(56,189,248,0.05)';
    ctx.beginPath();
    for (let x = ox; x < w; x += step) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
    for (let y = oy; y < h; y += step) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
    ctx.stroke();
    // brighter major lines + crosshair ticks
    ctx.strokeStyle = 'rgba(56,189,248,0.09)';
    ctx.beginPath();
    const major = step * 4;
    const mx = ((gridOffset.x % major) + major) % major;
    const my = ((gridOffset.y % major) + major) % major;
    for (let x = mx; x < w; x += major) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, h); }
    for (let y = my; y < h; y += major) { ctx.moveTo(0, y + 0.5); ctx.lineTo(w, y + 0.5); }
    ctx.stroke();
  }

  function drawRadar(now) {
    const cx = w / 2;
    const cy = h / 2;
    const radius = Math.hypot(w, h) * 0.55;
    const angle = ((now % SWEEP_PERIOD) / SWEEP_PERIOD) * Math.PI * 2 - Math.PI / 2;

    ctx.strokeStyle = 'rgba(6,182,212,0.07)';
    ctx.lineWidth = 1;
    for (let r = 120; r < radius; r += 140) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (ctx.createConicGradient) {
      const g = ctx.createConicGradient(angle - 0.9, cx, cy);
      g.addColorStop(0, 'rgba(6,182,212,0)');
      g.addColorStop(0.14, 'rgba(6,182,212,0.10)');
      g.addColorStop(0.1433, 'rgba(6,182,212,0)');
      g.addColorStop(1, 'rgba(6,182,212,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, angle - 0.9, angle);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(103,232,249,0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.stroke();
    return angle;
  }

  function drawParticles(sweepAngle) {
    const cx = w / 2;
    const cy = h / 2;
    for (const p of particles) {
      const dx = p.x - mouse.x;
      const dy = p.y - mouse.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 140 * 140 && d2 > 1) {
        const f = (1 - Math.sqrt(d2) / 140) * 0.6;
        p.x += (dx / Math.sqrt(d2)) * f;
        p.y += (dy / Math.sqrt(d2)) * f;
      }
      p.x += p.vx;
      p.y += p.vy;
      if (p.x < -10) p.x = w + 10; else if (p.x > w + 10) p.x = -10;
      if (p.y < -10) p.y = h + 10; else if (p.y > h + 10) p.y = -10;

      // Light up when the sweep passes over.
      const a = Math.atan2(p.y - cy, p.x - cx);
      let diff = sweepAngle - a;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (diff > 0 && diff < 0.08) p.glow = 1;
      p.glow *= 0.975;
    }

    ctx.lineWidth = 0.6;
    for (let i = 0; i < particles.length; i++) {
      const a = particles[i];
      for (let j = i + 1; j < particles.length; j++) {
        const b = particles[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 130 * 130) {
          ctx.strokeStyle = `rgba(${a.c},${(1 - Math.sqrt(d2) / 130) * 0.13})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    for (const p of particles) {
      ctx.fillStyle = `rgba(${p.c},${0.35 + p.glow * 0.65})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + p.glow * 1.8, 0, Math.PI * 2);
      ctx.fill();
      if (p.glow > 0.15) {
        ctx.strokeStyle = `rgba(${p.c},${p.glow * 0.5})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4 + (1 - p.glow) * 10, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  function drawVignette() {
    const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.65);
    g.addColorStop(0, 'rgba(6,9,19,0)');
    g.addColorStop(1, 'rgba(6,9,19,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function frame(now) {
    ctx.clearRect(0, 0, w, h);
    drawVignette();
    drawGrid();
    const angle = drawRadar(reduced ? 0 : now);
    drawParticles(angle);
    if (!reduced) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
