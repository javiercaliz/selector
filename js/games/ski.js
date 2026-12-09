/* Minijuego: Carrera de ski.
   La cámara baja la pista "de espaldas", mirando de frente a los corredores (con esquí o snowboard,
   al azar). Hay saltos: algunos vuelan, otros se tambalean, se caen… y algunos quedan en el camino.
   Justicia: el ganador se sortea ANTES de largar (azar criptográfico, uniforme). Después se generan
   guiones de carrera al azar para todos y se usa uno en el que ese ganador cruza la meta primero. */
(() => {
  'use strict';
  const { Store, Sound, Confetti, Games, util } = window.Selector;

  /* ---------- Guion de la carrera (en metros de pista, 0 → META) ---------- */
  const META = 360;
  const BUMPS = [78, 152, 226, 296];   // crestas de los saltos
  const UP = 5, DOWN = 4, BUMP_H = 0.8; // largo de subida / bajada y alto de cada loma
  const JUMP = 12;                      // metros que cubre un salto
  const COUNTDOWN = 2.4;

  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ss = v => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
  const easeOut = p => 1 - (1 - p) * (1 - p);

  function makeScript() {
    const segs = [];
    let t = rnd(0.05, 0.3), z = 0;
    segs.push({ type: 'ready', t0: 0, t1: t, x0: 0, x1: 0 });
    const base = rnd(30, 35.5);
    let out = false;
    for (let k = 0; k <= BUMPS.length; k++) {
      const target = k < BUMPS.length ? BUMPS[k] - 1 : META;
      const v = base * rnd(0.88, 1.12);
      const d = (target - z) / v;
      segs.push({ type: 'ski', t0: t, t1: t + d, x0: z, x1: target, first: k === 0 });
      t += d; z = target;
      if (k === BUMPS.length) break;

      const r = Math.random();
      if (r < 0.66) {                                   // vuela limpio
        const d2 = JUMP / v;
        segs.push({ type: 'jump', t0: t, t1: t + d2, x0: z, x1: z + JUMP });
        t += d2; z += JUMP;
      } else if (r < 0.82) {                            // se tambalea, pero sigue
        const d2 = JUMP / (v * 0.6);
        segs.push({ type: 'wobble', t0: t, t1: t + d2, x0: z, x1: z + JUMP });
        t += d2; z += JUMP;
      } else {                                          // se cae y rueda
        const dir = Math.random() < 0.5 ? -1 : 1;
        segs.push({ type: 'fall', t0: t, t1: t + 0.8, x0: z, x1: z + 10, dir });
        t += 0.8; z += 10;
        if (Math.random() < 0.28) {                     // …y queda en el camino
          segs.push({ type: 'out', t0: t, t1: Infinity, x0: z, x1: z, dir });
          out = true;
          break;
        }
        const down = rnd(0.8, 2.0);
        segs.push({ type: 'down', t0: t, t1: t + down, x0: z, x1: z, dir });
        t += down;
        segs.push({ type: 'getup', t0: t, t1: t + 0.5, x0: z, x1: z, dir });
        t += 0.5;
      }
    }
    const finish = out ? Infinity : t;
    if (!out) {
      segs.push({ type: 'cooldown', t0: t, t1: t + 1.1, x0: META, x1: META });
      segs.push({ type: 'celebrate', t0: t + 1.1, t1: Infinity, x0: META, x1: META });
    }
    return { segs, finish, out };
  }

  /** Arma la carrera de todos de modo que `winnerIdx` llegue primero (con final reñido si se puede). */
  function makeRace(n, winnerIdx) {
    let best = null, bestScore = Infinity, accepted = 0;
    for (let tries = 0; tries < 6000 && accepted < 25; tries++) {
      const scripts = Array.from({ length: n }, makeScript);
      const w = scripts[winnerIdx];
      if (w.out) continue;
      let second = Infinity, ok = true;
      for (let i = 0; i < n; i++) {
        if (i === winnerIdx) continue;
        if (scripts[i].finish <= w.finish) { ok = false; break; }
        second = Math.min(second, scripts[i].finish);
      }
      if (!ok) continue;
      accepted++;
      const score = n === 1 ? 0 : Math.abs(second - w.finish - 0.3);
      if (score < bestScore) { best = scripts; bestScore = score; }
    }
    if (!best) {
      best = Array.from({ length: n }, makeScript);
      const order = best.map((s, i) => [s.finish, i]).sort((a, b) => a[0] - b[0]);
      [best[winnerIdx], best[order[0][1]]] = [best[order[0][1]], best[winnerIdx]];
    }
    return best;
  }

  function segAt(script, t) {
    const s = script.segs;
    for (let i = 0; i < s.length; i++) if (t < s[i].t1) return { seg: s[i], i, p: clamp((t - s[i].t0) / (s[i].t1 - s[i].t0), 0, 1) };
    return { seg: s[s.length - 1], i: s.length - 1, p: 1 };
  }

  /** Altura de la nieve (lomas de los saltos). */
  function elev(z) {
    for (const b of BUMPS) {
      if (z > b - UP && z <= b) return BUMP_H * (1 - ((b - z) / UP) ** 2);
      if (z > b && z < b + DOWN) return BUMP_H * (1 - ((z - b) / DOWN) ** 2);
    }
    return 0;
  }

  /* ---------- Colores ---------- */
  const SKINS = ['#f6d3b3', '#e8b68f', '#c98e62', '#a8693f', '#7a4a2a', '#f1c6a4'];
  const PANTS = ['#26304f', '#1f2937', '#3b2a5c', '#24463f', '#4a2531', '#2d3a66'];
  const GEAR = ['#ffffff', '#1b1b2b', '#ffd34d', '#ff4d8d', '#22c3ee', '#10d9a0', '#ff6b35'];

  function hash(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    const f = v => Math.round(clamp(v + (k < 0 ? v : 255 - v) * k, 0, 255));
    return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }
  function ellipsize(c, text, max) {
    if (c.measureText(text).width <= max) return text;
    let t = text;
    while (t.length > 1 && c.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t + '…';
  }
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = util.rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function rrect(c, x, y, w, h, r) {
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); else c.rect(x, y, w, h);
  }
  function star(c, x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath(); c.fill();
  }

  /* ---------- Esquiador / snowboarder visto de frente ---------- */
  /** Pose en unidades de altura (s = 1). Origen en los pies, y hacia arriba negativo. */
  function poseFor(o) {
    const t = o.time, sb = o.board;
    let crouch = 0.55, arms = sb ? 'balance' : 'ski';
    switch (o.type) {
      case 'ready': crouch = 0.22 + 0.04 * Math.sin(t * 3 + o.seed); arms = sb ? 'balance' : 'plant'; break;
      case 'jump': crouch = 1; arms = sb ? 'grab' : 'tuck'; break;
      case 'wobble': case 'fall': crouch = 0.35; arms = 'flail'; break;
      case 'down': case 'out': case 'getup': crouch = 0.2; arms = 'spread'; break;
      case 'celebrate': crouch = 0; arms = 'up'; break;
      case 'cooldown': crouch = 0.75; break;
    }
    const hipY = -(0.5 - 0.13 * crouch);
    const P = {
      hipY, kneeY: -(0.27 - 0.06 * crouch), kneeX: 0.1 + 0.04 * crouch,
      footX: sb ? 0.14 : 0.085, shY: hipY - 0.29, shX: 0.13,
    };
    const sh = P.shY;
    const mk = (hand, elbow, pole) => ({ hand, elbow, pole });
    const side = sgn => {
      switch (arms) {
        case 'plant': return mk([0.22 * sgn, sh + 0.21], [0.19 * sgn, sh + 0.11], [0.27 * sgn, 0]);
        case 'tuck': return mk([0.14 * sgn, sh + 0.17], [0.2 * sgn, sh + 0.1], [0.36 * sgn, sh + 0.02]);
        case 'balance': return mk([0.34 * sgn, sh + 0.1 + 0.03 * Math.sin(t * 5 + sgn)], [0.23 * sgn, sh + 0.05], null);
        case 'grab': return sgn > 0
          ? mk([0.17, -0.03], [0.21, sh + 0.2], null)
          : mk([-0.34, sh - 0.1], [-0.22, sh - 0.02], null);
        case 'flail': {
          const a = t * 13 + (sgn > 0 ? 0 : Math.PI);
          const hx = P.shX * sgn + Math.cos(a) * 0.24 * sgn, hy = sh + Math.sin(a) * 0.24;
          return mk([hx, hy], [(P.shX * sgn + hx) / 2 + 0.05 * sgn, (sh + hy) / 2], [hx + Math.cos(a) * 0.3 * sgn, hy + Math.sin(a) * 0.3]);
        }
        case 'spread': return mk([0.32 * sgn, sh + 0.03], [0.22 * sgn, sh + 0.02], [0.55 * sgn, sh + 0.08]);
        case 'up': {
          const w = Math.sin(t * 9 + sgn) * 0.03;
          return mk([0.23 * sgn, sh - 0.3 + w], [0.21 * sgn, sh - 0.12], [0.33 * sgn, sh - 0.62 + w]);
        }
        default: return mk([0.2 * sgn, sh + 0.24], [0.19 * sgn, sh + 0.13], [0.31 * sgn, -0.02]);
      }
    };
    P.arms = [side(1), side(-1)];
    return P;
  }

  function drawFigure(c, s, o) {
    const P = poseFor(o);
    const X = v => v * s;
    const detail = s > 26;
    c.lineCap = 'round'; c.lineJoin = 'round';
    const line = (pts, color, w) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(X(pts[0][0]), X(pts[0][1])); for (const p of pts.slice(1)) c.lineTo(X(p[0]), X(p[1])); c.stroke(); };

    // bastones (detrás del cuerpo)
    if (!o.board) for (const a of P.arms) if (a.pole && !o.lostGear) {
      line([a.hand, a.pole], '#c9cfdc', Math.max(1, s * 0.022));
      if (detail) { c.fillStyle = '#3a3f55'; c.beginPath(); c.arc(X(a.pole[0]), X(a.pole[1]), s * 0.022, 0, Math.PI * 2); c.fill(); }
    }

    // esquíes o tabla
    if (o.board) {
      rrect(c, X(-0.31), X(-0.04), X(0.62), X(0.085), X(0.04));
      c.fillStyle = o.gear; c.fill();
      c.fillStyle = o.color; c.fillRect(X(-0.07), X(-0.04), X(0.14), X(0.085));
      c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = Math.max(1, s * 0.012); c.stroke();
    } else if (!o.lostGear) {
      for (const sg of [-1, 1]) {
        rrect(c, X(sg * P.footX - 0.032), X(-0.03), X(0.064), X(0.14), X(0.03));
        c.fillStyle = o.gear; c.fill();
        c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = Math.max(1, s * 0.012); c.stroke();
        c.fillStyle = o.color; c.fillRect(X(sg * P.footX - 0.032), X(0.06), X(0.064), X(0.025));
      }
    }

    // piernas y botas
    const lw = s * 0.095;
    for (const sg of [-1, 1]) {
      line([[sg * P.footX, -0.05], [sg * P.kneeX, P.kneeY], [sg * 0.065, P.hipY]], o.pants, lw);
      c.fillStyle = '#20202c';
      rrect(c, X(sg * P.footX - 0.045), X(-0.075), X(0.09), X(0.07), X(0.02)); c.fill();
    }

    // torso (campera)
    c.fillStyle = o.color; c.strokeStyle = o.color; c.lineWidth = s * 0.05;
    c.beginPath();
    c.moveTo(X(-0.11), X(P.hipY + 0.04)); c.lineTo(X(0.11), X(P.hipY + 0.04));
    c.lineTo(X(P.shX + 0.01), X(P.shY + 0.03)); c.lineTo(X(-P.shX - 0.01), X(P.shY + 0.03));
    c.closePath(); c.fill(); c.stroke();
    c.fillStyle = shade(o.color, -0.3);
    c.fillRect(X(-0.12), X(P.hipY + 0.01), X(0.24), X(0.05));
    if (detail) {
      // pechera con las iniciales
      const by = P.shY + 0.08;
      c.fillStyle = '#ffffff';
      rrect(c, X(-0.075), X(by), X(0.15), X(0.11), X(0.015)); c.fill();
      c.fillStyle = '#1a1030';
      c.font = `900 ${Math.round(s * 0.075)}px Nunito, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(o.initials, 0, X(by + 0.058));
    }

    // brazos y guantes
    for (const a of P.arms) {
      line([[Math.sign(a.hand[0]) * P.shX, P.shY + 0.03], a.elbow, a.hand], shade(o.color, -0.12), s * 0.075);
      c.fillStyle = '#20202c';
      c.beginPath(); c.arc(X(a.hand[0]), X(a.hand[1]), s * 0.04, 0, Math.PI * 2); c.fill();
    }

    // cabeza
    const hy = P.shY - 0.12, hr = 0.105;
    c.fillStyle = shade(o.skin, -0.15);
    c.fillRect(X(-0.04), X(P.shY - 0.04), X(0.08), X(0.06));
    c.fillStyle = o.skin;
    c.beginPath(); c.arc(0, X(hy), X(hr), 0, Math.PI * 2); c.fill();
    if (o.board) {               // gorro con pompón
      c.fillStyle = o.color;
      c.beginPath(); c.arc(0, X(hy - 0.005), X(hr * 1.04), Math.PI, 0); c.fill();
      c.fillStyle = shade(o.color, -0.3);
      c.fillRect(X(-hr * 1.06), X(hy - 0.03), X(hr * 2.12), X(0.04));
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(0, X(hy - hr - 0.02), X(0.035), 0, Math.PI * 2); c.fill();
    } else {                     // casco
      c.fillStyle = o.helmet;
      c.beginPath(); c.arc(0, X(hy + 0.005), X(hr * 1.1), Math.PI * 1.02, Math.PI * 1.98); c.closePath(); c.fill();
      c.beginPath(); c.arc(0, X(hy + 0.005), X(hr * 1.1), Math.PI, 0); c.fill();
    }
    // antiparras
    c.fillStyle = '#20202c';
    c.fillRect(X(-hr * 1.05), X(hy - 0.005), X(hr * 2.1), X(0.025));
    const gw = 0.17, gh = 0.07;
    rrect(c, X(-gw / 2), X(hy - 0.03), X(gw), X(gh), X(0.03));
    if (detail) {
      const g = c.createLinearGradient(0, X(hy - 0.03), 0, X(hy + 0.04));
      g.addColorStop(0, '#ffcf4d'); g.addColorStop(0.55, '#ff6b9a'); g.addColorStop(1, '#6b4dff');
      c.fillStyle = g;
    } else c.fillStyle = '#ff8a5c';
    c.fill();
    c.strokeStyle = '#20202c'; c.lineWidth = Math.max(1, s * 0.015); c.stroke();
    if (detail) {
      c.fillStyle = 'rgba(255,255,255,.65)';
      c.beginPath(); c.ellipse(X(-0.045), X(hy - 0.012), X(0.025), X(0.01), -0.3, 0, Math.PI * 2); c.fill();
      // boca
      c.strokeStyle = '#5a2a2a'; c.fillStyle = '#5a2a2a'; c.lineWidth = Math.max(1, s * 0.014);
      const my = hy + 0.065;
      c.beginPath();
      if (o.type === 'celebrate') { c.arc(0, X(my - 0.01), X(0.032), 0, Math.PI); c.fill(); }
      else if (o.type === 'fall' || o.type === 'wobble' || o.type === 'down' || o.type === 'out') { c.arc(0, X(my), X(0.018), 0, Math.PI * 2); c.fill(); }
      else { c.arc(0, X(my - 0.015), X(0.025), 0.2 * Math.PI, 0.8 * Math.PI); c.stroke(); }
    }
  }

  function drawRacer(c, sx, sy, gy, s, o) {
    c.save();
    c.globalAlpha = o.alpha;
    // sombra en la nieve
    const air = clamp((gy - sy) / s, 0, 1);
    const lying = Math.abs(Math.sin(o.rot)) > 0.6;
    c.fillStyle = 'rgba(60,80,140,.22)';
    c.beginPath();
    c.ellipse(sx, gy, s * (lying ? 0.5 : o.board ? 0.34 : 0.22) * (1 - air * 0.5), s * 0.05, 0, 0, Math.PI * 2);
    c.fill();

    // equipo clavado en la nieve al lado del que quedó afuera
    if (o.lostGear) {
      const gx = sx - o.dir * s * 0.75;
      c.save(); c.translate(gx, gy); c.rotate(-o.dir * 0.15);
      if (o.board) { rrect(c, -s * 0.05, -s * 0.55, s * 0.1, s * 0.6, s * 0.05); c.fillStyle = o.gear; c.fill(); c.fillStyle = o.color; c.fillRect(-s * 0.05, -s * 0.3, s * 0.1, s * 0.1); }
      else for (const k of [-1, 1]) { rrect(c, k * s * 0.04 - s * 0.025, -s * 0.6, s * 0.05, s * 0.62, s * 0.025); c.fillStyle = o.gear; c.fill(); }
      c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = 1; c.stroke();
      c.restore();
    }

    const hip = 0.45 * s, r = o.rot + o.lean;
    const ph = hip * Math.abs(Math.cos(r)) + 0.14 * s * Math.abs(Math.sin(r));
    c.translate(sx, sy - ph);
    c.rotate(r);
    c.translate(0, hip);
    drawFigure(c, s, o);
    c.restore();

    if (o.type === 'down' || o.type === 'out') {
      const hx = sx + o.dir * s * 0.45, hy = gy - s * 0.32;
      c.save(); c.globalAlpha = o.alpha;
      for (let i = 0; i < 3; i++) {
        const a = o.time * 4 + i * 2.1;
        star(c, hx + Math.cos(a) * s * 0.2, hy + Math.sin(a) * s * 0.06, Math.max(2, s * 0.06), '#ffc21a');
      }
      c.restore();
    }
  }

  /* ---------- Juego ---------- */
  const TPL = `
  <div class="race ski">
    <div class="race-board">
      <canvas></canvas>
      <div class="race-msg" hidden></div>
    </div>
    <div class="game-ui">
      <button class="btn-main" type="button"></button>
      <p class="hint"></p>
    </div>
  </div>`;

  const REVEAL_TPL = `
    <div class="reveal-rays"></div>
    <div class="reveal-stage">
      <div class="reveal-card">
        <div class="kicker">⛷️ Ganó la bajada y presenta la próxima weekly</div>
        <div class="winner"></div>
        <div class="reveal-actions">
          <button class="btn btn-ghost" type="button" data-act="again">🏔️ Otra bajada</button>
          <button class="btn btn-primary" type="button" data-act="done">¡Listo!</button>
        </div>
        <button class="undo" type="button" data-act="undo">No está hoy · deshacer</button>
      </div>
    </div>`;

  const MOVING = new Set(['ski', 'jump', 'wobble', 'cooldown', 'celebrate']);

  class Ski {
    constructor(root) {
      root.innerHTML = TPL;
      const q = s => root.querySelector(s);
      this.el = { board: q('.race-board'), canvas: q('canvas'), msg: q('.race-msg'), main: q('.btn-main'), hint: q('.hint') };
      this.ctx = this.el.canvas.getContext('2d');

      this.reveal = document.createElement('div');
      this.reveal.className = 'reveal';
      this.reveal.setAttribute('aria-hidden', 'true');
      this.reveal.innerHTML = REVEAL_TPL;
      document.body.appendChild(this.reveal);

      this.state = 'ready';
      this.lanes = [];
      this.scripts = null;
      this.t = 0; this.time = 0; this.cd = 0;
      this.winner = null; this.winnerCrossed = false;
      this.lastSeg = []; this.timers = [];
      this.parts = []; this.flakes = [];
      this.lastWhoosh = 0;

      this.setupLanes();
      this.resize();
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this.el.board);
      this.unsub = Store.subscribe(() => { if (this.state === 'ready') { this.syncLanes(); this.layout(); } this.updateUI(); });
      this.bind();
      this.updateUI();

      this.last = performance.now();
      const loop = t => { this.frame(t); this.raf = requestAnimationFrame(loop); };
      this.raf = requestAnimationFrame(loop);
    }

    destroy() {
      cancelAnimationFrame(this.raf);
      this.ro.disconnect();
      this.unsub();
      this.timers.forEach(clearTimeout);
      document.removeEventListener('keydown', this.onKey);
      this.reveal.remove();
    }
    later(fn, ms) { this.timers.push(setTimeout(fn, ms)); }

    /* ---------- Corredores ---------- */
    racerFor(p, prev) {
      const h = hash(p.id + p.name);
      const board = prev ? prev.board : Math.random() < 0.5;
      return {
        id: p.id, name: p.name, color: p.color, board,
        initials: util.initials ? util.initials(p.name) : p.name.slice(0, 2).toUpperCase(),
        skin: SKINS[h % SKINS.length], pants: PANTS[(h >>> 4) % PANTS.length],
        helmet: (h >>> 9) % 3 ? '#ffffff' : '#2a2a3a',
        gear: prev ? prev.gear : GEAR[util.rand(GEAR.length)],
        amp: prev ? prev.amp : (board ? rnd(1.2, 1.7) : rnd(0.8, 1.2)),
        freq: prev ? prev.freq : (2 * Math.PI) / (board ? rnd(22, 30) : rnd(14, 20)),
        phase: prev ? prev.phase : Math.random() * Math.PI * 2,
        seed: h % 100,
      };
    }
    setupLanes() {
      this.lanes = shuffle(Store.pool().map(p => this.racerFor(p)));
      this.scripts = null;
      this.layout();
    }
    syncLanes() {
      const pool = Store.pool(), ids = new Set(pool.map(p => p.id));
      const lanes = this.lanes.filter(l => ids.has(l.id));
      for (const p of pool) if (!lanes.some(l => l.id === p.id)) lanes.splice(util.rand(lanes.length + 1), 0, this.racerFor(p));
      this.lanes = lanes.map(l => this.racerFor(Store.get(l.id), l));
    }
    /** Ancho de pista y posición de largada de cada uno. */
    layout() {
      const n = Math.max(1, this.lanes.length);
      this.CW = Math.max(5, n * 0.8 + 1.6);
      this.spread = n === 1 ? 0 : this.CW - 1.3;
      this.lanes.forEach((l, i) => { l.base = n === 1 ? 0 : -this.spread + (2 * this.spread * i) / (n - 1); });
      this.trees = [];
      let seed = 7;
      const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
      for (let z = -80; z < META + 80; z += 3.2) {
        for (const sg of [-1, 1]) {
          if (r() < 0.25) continue;
          this.trees.push({ x: sg * (this.CW + 2 + r() * r() * 22), z: z + r() * 3, h: 4 + r() * 5 });
        }
      }
      this.computeLeads();
    }
    computeLeads() {
      if (!this.W) return;
      const fit = half => Math.max(6.5, half * this.F / (this.W * 0.44));
      this.L0 = fit(this.spread + 0.9);
      this.L1 = fit(this.spread * 0.6 + 2.1);
      if (this.state === 'ready') { this.camZ = this.L0; this.camX = 0; }
    }

    lateral(l, z) {
      return l.base * (1 - 0.4 * ss(z / 60)) + l.amp * Math.sin(z * l.freq + l.phase) * ss(z / 25);
    }

    /** Estado de cada corredor en el tiempo t: posición en el mundo y pose. */
    racerState(i, t) {
      const l = this.lanes[i], sc = this.scripts && this.scripts[i];
      const st = { type: 'ready', z: 0, x: l.base, h: 0, lean: 0, rot: 0, dir: 1, p: 0 };
      if (!sc || t <= 0) return st;
      const { seg, p } = segAt(sc, t);
      st.type = seg.type; st.p = p; st.dir = seg.dir || 1;
      const pp = seg.first ? 0.25 * p * p + 0.75 * p : seg.type === 'fall' ? easeOut(p) : p;
      st.z = seg.x0 + (seg.x1 - seg.x0) * pp;
      st.x = this.lateral(l, st.z);
      st.h = elev(st.z);
      const carve = Math.sin(st.z * l.freq + l.phase) * ss(st.z / 25);
      st.carve = carve;
      switch (seg.type) {
        case 'ski': st.lean = -carve * (l.board ? 0.4 : 0.3); break;
        case 'jump': st.h = Math.max(st.h, Math.sin(Math.PI * p) * 1.0 + (1 - p) * BUMP_H); st.lean = Math.sin(p * Math.PI) * (l.board ? 0.25 : 0.08) * (l.phase > 3 ? 1 : -1); break;
        case 'wobble': st.h += Math.abs(Math.sin(Math.PI * p)) * 0.35; st.lean = Math.sin(p * Math.PI * 5) * 0.4; break;
        case 'fall': st.rot = st.dir * (Math.PI / 2 + Math.PI * 2) * easeOut(p); st.h += Math.abs(Math.sin(p * Math.PI * 2.5)) * 0.7 * (1 - p); break;
        case 'down': case 'out': st.rot = st.dir * Math.PI / 2; break;
        case 'getup': st.rot = st.dir * (Math.PI / 2) * (1 - easeOut(p)); break;
        case 'cooldown': case 'celebrate': {
          const q = seg.type === 'cooldown' ? easeOut(p) : 1;
          const x0 = this.lateral(l, META), sg = x0 >= 0 ? 1 : -1;
          const k = (l.seed % 10) / 10;
          st.z = META + q * this.L1 * (0.3 + 0.15 * k);
          st.x = x0 + (sg * (this.spread * 0.6 + 2.1) * (0.35 + 0.25 * k) - x0) * q;
          st.lean = seg.type === 'cooldown' ? -sg * 0.45 * Math.sin(Math.PI * p) : 0;
          if (seg.type === 'celebrate') st.h = Math.abs(Math.sin(this.time * 7 + l.seed)) * 0.25;
          break;
        }
      }
      return st;
    }

    /* ---------- Eventos ---------- */
    bind() {
      const { main, board, msg } = this.el;
      main.addEventListener('click', () => this.start());
      board.addEventListener('click', e => { if (!e.target.closest('.race-msg')) this.start(); });
      msg.addEventListener('click', e => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        if (b.dataset.act === 'reset') { Store.resetRound(); util.toast('¡Nueva ronda! Todos vuelven a la pista'); }
        if (b.dataset.act === 'panel') dispatchEvent(new CustomEvent('selector:open-panel'));
      });
      this.reveal.addEventListener('click', e => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        if (b.dataset.act === 'undo') { Store.undoLast(); util.toast('Listo, no cuenta. ¡Probá de nuevo!'); this.closeReveal(); }
        else this.closeReveal(b.dataset.act === 'again');
      });
      this.onKey = e => {
        if (e.repeat || e.target.closest('input, textarea, select, [contenteditable]')) return;
        if (this.reveal.classList.contains('show')) { if (e.key === 'Escape') this.closeReveal(); return; }
        if ((e.code === 'Space' || e.key === 'Enter') && e.target === document.body) { e.preventDefault(); this.start(); }
      };
      document.addEventListener('keydown', this.onKey);
    }

    /* ---------- Flujo ---------- */
    start() {
      if (this.state !== 'ready' || !this.lanes.length) return;
      const idx = util.rand(this.lanes.length);
      this.winner = this.lanes[idx];
      this.scripts = makeRace(this.lanes.length, idx);
      this.lastSeg = this.lanes.map(() => -1);
      this.t = 0; this.cd = 0; this.winnerCrossed = false;
      this.parts = [];
      this.camZ = this.L0; this.camX = 0;
      this.state = 'countdown';
      this.beeps = 0;
      this.updateUI();
    }

    onWinnerCross() {
      this.winnerCrossed = true;
      Sound.cheer(2.4, 0.16);
      const r = this.el.canvas.getBoundingClientRect();
      const p = this.proj(0, META, 4.2);
      if (p) Confetti.burst(r.left + p.x, r.top + p.y, { count: 90, power: 9, angle: Math.PI / 2, spread: 2.4, colors: [this.winner.color, '#fff', '#ffd34d'] });
      this.later(() => { this.state = 'finished'; this.updateUI(); }, 10);
      this.later(() => this.showReveal(), 1800);
    }

    showReveal() {
      this.state = 'reveal';
      this.updateUI();
      const r = this.reveal, color = this.winner.color;
      r.style.setProperty('--c', color);
      r.querySelector('.winner').textContent = this.winner.name;
      r.classList.add('show', 'opened');
      r.setAttribute('aria-hidden', 'false');
      Store.recordWin(this.winner.id, 'Ski');
      Sound.pop(); Sound.fanfare();
      const cols = [color, '#ffffff', '#ffc23d', '#ff4d8d', '#22c3ee', '#10d9a0'];
      Confetti.burst(innerWidth / 2, innerHeight * 0.42, { count: 220, colors: cols, power: 16 });
      this.later(() => Confetti.rain({ colors: cols }), 300);
      this.later(() => r.querySelector('[data-act="done"]').focus({ preventScroll: true }), 600);
    }

    closeReveal(again = false) {
      const r = this.reveal;
      r.classList.remove('show', 'opened');
      r.setAttribute('aria-hidden', 'true');
      this.winner = null;
      this.state = 'ready';
      this.setupLanes();
      this.updateUI();
      if (again) this.later(() => this.start(), 450);
    }

    updateUI() {
      const { main, hint, msg } = this.el;
      const pool = Store.pool();
      if (this.state === 'ready' && !pool.length) {
        const anyActive = Store.state.people.some(p => p.active);
        const html = anyActive
          ? '<div>🎉 ¡Ya pasaron todos!</div><button class="pill-btn" type="button" data-act="reset">↺ Empezar nueva ronda</button>'
          : '<div>No hay nadie en la pista</div><button class="pill-btn" type="button" data-act="panel">＋ Agregar nombres</button>';
        if (msg.innerHTML !== html) msg.innerHTML = html;
        msg.hidden = false;
        main.textContent = anyActive ? '🎉  Ronda completa' : 'Sin participantes';
        main.disabled = true;
        hint.textContent = anyActive ? 'Empezá una nueva ronda para volver a sortear' : 'Cargá nombres en el panel de participantes';
        return;
      }
      msg.hidden = true;
      const cfg = {
        ready: ['⛷️  ¡Largar la bajada!', `${pool.length} en la cima · esquí o snowboard, ¡cuidado con los saltos!`],
        countdown: ['En sus marcas…', 'Listos…'],
        racing: ['¡Bajando!', '¿Quién llega primero abajo?'],
        finished: ['¡Llegó!', ''],
        reveal: ['¡Llegó!', ''],
      }[this.state];
      main.textContent = cfg[0];
      main.disabled = this.state !== 'ready';
      hint.textContent = cfg[1];
      this.el.board.classList.toggle('can-start', this.state === 'ready');
    }

    /* ---------- Cámara y medidas ---------- */
    resize() {
      const rect = this.el.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.el.canvas.width = Math.round(rect.width * this.dpr);
      this.el.canvas.height = Math.round(rect.height * this.dpr);
      this.W = rect.width; this.H = rect.height;
      this.F = this.H * 1.15;
      this.horY = this.H * 0.3;
      this.computeLeads();
      if (this.camZ == null) { this.camZ = this.L0; this.camX = 0; }
      // montañas del fondo
      this.peaks = [];
      for (let layer = 0; layer < 2; layer++) {
        let x = -40;
        while (x < this.W + 40) {
          const w = rnd(90, 200) * (layer ? 0.8 : 1.2);
          this.peaks.push({ layer, x: x + w / 2, w, h: rnd(0.35, 0.8) * this.horY * (layer ? 0.55 : 0.85) });
          x += w * rnd(0.5, 0.8);
        }
      }
      this.flakes = Array.from({ length: Math.round(this.W * this.H / 9000) }, () => ({ x: Math.random() * this.W, y: Math.random() * this.H, r: rnd(0.8, 2.4), v: rnd(14, 40), ph: Math.random() * 6 }));
      this.draw();
    }

    lead() {
      const lz = this.leadZ ?? 0;
      return this.L0 + (this.L1 - this.L0) * ss(lz / 60);
    }
    get camH() { return (this.H * 0.84 - this.horY) * this.lead() / this.F; }

    proj(x, z, h) {
      const d = this.camZ - z;
      if (d < 0.5) return null;
      const k = this.F / d;
      return { x: this.W / 2 + (x - this.camX) * k, y: this.horY + (this._camH - h) * k, k, d };
    }

    /* ---------- Bucle ---------- */
    frame(t) {
      const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000));
      this.last = t; this.time += dt;

      if (this.state === 'countdown') {
        this.cd += dt;
        const n = Math.floor(this.cd / 0.8);
        if (n >= this.beeps && this.beeps < 3) { this.beeps++; Sound.tone(660, 0.18, { type: 'square', vol: 0.06 }); }
        if (this.cd >= COUNTDOWN) { this.state = 'racing'; this.t = 0; Sound.bang(); Sound.cheer(9, 0.05); this.updateUI(); }
      } else if (this.state === 'racing' || this.state === 'finished' || this.state === 'reveal') {
        this.t += dt;
        const wi = this.lanes.indexOf(this.winner);
        if (this.state === 'racing' && !this.winnerCrossed && wi >= 0 && this.t >= this.scripts[wi].finish) this.onWinnerCross();
      }

      // estados del cuadro
      const tt = this.state === 'ready' || this.state === 'countdown' ? 0 : this.t;
      this.states = this.lanes.map((_, i) => this.racerState(i, tt));

      // cámara: va de espaldas delante del primero que siga en carrera
      if (tt > 0) {
        let lz = -Infinity, lx = 0;
        for (const s of this.states) if (MOVING.has(s.type) && s.z > lz) { lz = s.z; lx = s.x; }
        if (lz === -Infinity) for (const s of this.states) if (s.z > lz) { lz = s.z; lx = s.x; }
        this.leadZ = Math.max(this.leadZ ?? 0, lz);
        const target = Math.min(lz + this.lead(), META + this.L1 * 1.5);
        this.camZ = Math.max(this.camZ, target);
        this.camX += (lx * 0.3 - this.camX) * Math.min(1, dt * 1.5);
        this.events(dt);
      } else {
        this.leadZ = 0; this.camZ = this.L0; this.camX = 0;
      }
      this._camH = this.camH;
      this.stepParticles(dt);
      this.draw();
    }

    /** Sonidos y nieve que salta en los cambios de tramo. */
    events(dt) {
      this.states.forEach((st, i) => {
        const sc = this.scripts[i];
        const { i: si } = segAt(sc, this.t);
        const l = this.lanes[i];
        if (si !== this.lastSeg[i]) {
          const prev = this.lastSeg[i] >= 0 ? sc.segs[this.lastSeg[i]].type : null;
          this.lastSeg[i] = si;
          if (st.type === 'jump' && this.time - this.lastWhoosh > 0.15) { this.lastWhoosh = this.time; Sound.whoosh(); }
          if (st.type === 'fall') { Sound.noise(0.3, { ftype: 'lowpass', freq: 700, vol: 0.25 }); this.later(() => Sound.thud(), 220); this.puff(st, 26, 1.4); }
          if (prev === 'jump' || prev === 'wobble') { Sound.noise(0.12, { ftype: 'lowpass', freq: 1200, vol: 0.12 }); this.puff(st, 12, 0.8); }
          if (st.type === 'cooldown') Sound.noise(0.6, { freq: 2600, q: 0.8, vol: 0.12 });
        }
        // spray al carvear / frenar
        const d = this.camZ - st.z;
        if (d > 70) return;
        let rate = 0;
        if (st.type === 'ski') rate = 18 * Math.abs(st.carve) * (l.board ? 1.6 : 1);
        if (st.type === 'cooldown') rate = 60 * (1 - st.p);
        if (st.type === 'fall') rate = 40;
        const count = Math.floor(rate * dt + Math.random());
        for (let k = 0; k < count; k++) {
          const out = st.type === 'cooldown' ? -Math.sign(st.lean || 1) : Math.sign(st.carve || 1);
          this.parts.push({ x: st.x + rnd(-0.2, 0.2), z: st.z + rnd(-0.2, 0.3), h: 0.05, vx: out * rnd(1, 3.5), vz: rnd(6, 14), vh: rnd(1, 3), life: rnd(0.35, 0.7), r: rnd(0.04, 0.09) });
        }
      });
      if (this.parts.length > 700) this.parts.splice(0, this.parts.length - 700);
    }
    puff(st, n, k) {
      for (let j = 0; j < n; j++) {
        const a = Math.random() * Math.PI * 2;
        this.parts.push({ x: st.x + rnd(-0.3, 0.3), z: st.z, h: st.h + 0.1, vx: Math.cos(a) * rnd(1, 3) * k, vz: rnd(2, 10) * k, vh: rnd(1.5, 4) * k, life: rnd(0.5, 0.9), r: rnd(0.06, 0.13) });
      }
    }
    stepParticles(dt) {
      for (const p of this.parts) {
        p.life -= dt; p.x += p.vx * dt; p.z += p.vz * dt; p.h += p.vh * dt; p.vh -= 9 * dt;
        if (p.h < 0) { p.h = 0; p.vh = 0; p.vx *= 0.8; }
      }
      this.parts = this.parts.filter(p => p.life > 0);
      const speed = this.state === 'racing' || this.state === 'finished' ? 1 : 0.35;
      for (const f of this.flakes) {
        f.y += f.v * dt * (0.6 + speed * 0.6); f.x += Math.sin(this.time * 1.3 + f.ph) * 12 * dt;
        if (f.y > this.H) { f.y = -4; f.x = Math.random() * this.W; }
      }
    }

    /* ---------- Dibujo ---------- */
    draw() {
      if (!this.W || this.camZ == null) return;
      if (this._camH == null) this._camH = this.camH;
      const c = this.ctx, W = this.W, H = this.H, hor = this.horY;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, W, H);

      // cielo, sol y montañas
      const sky = c.createLinearGradient(0, 0, 0, hor);
      sky.addColorStop(0, '#3f7fd9'); sky.addColorStop(1, '#bcd9f5');
      c.fillStyle = sky; c.fillRect(0, 0, W, hor + 1);
      const sun = c.createRadialGradient(W * 0.82, hor * 0.3, 2, W * 0.82, hor * 0.3, hor * 0.5);
      sun.addColorStop(0, 'rgba(255,250,220,1)'); sun.addColorStop(0.15, 'rgba(255,246,200,.9)'); sun.addColorStop(1, 'rgba(255,246,200,0)');
      c.fillStyle = sun; c.fillRect(0, 0, W, hor);
      for (const layer of [0, 1]) {
        for (const p of this.peaks) {
          if (p.layer !== layer) continue;
          const top = hor - p.h;
          c.fillStyle = layer ? '#7d95c9' : '#a9bde3';
          c.beginPath(); c.moveTo(p.x - p.w, hor + 1); c.lineTo(p.x, top); c.lineTo(p.x + p.w, hor + 1); c.fill();
          c.fillStyle = '#f4f8ff';
          const cap = 0.3;
          c.beginPath();
          c.moveTo(p.x, top);
          c.lineTo(p.x + p.w * cap, top + p.h * cap);
          c.lineTo(p.x + p.w * cap * 0.4, top + p.h * cap * 0.8);
          c.lineTo(p.x, top + p.h * cap);
          c.lineTo(p.x - p.w * cap * 0.5, top + p.h * cap * 0.75);
          c.lineTo(p.x - p.w * cap, top + p.h * cap);
          c.closePath(); c.fill();
        }
      }

      // nieve fuera de pista y pista
      const snow = c.createLinearGradient(0, hor, 0, H);
      snow.addColorStop(0, '#dfe9f7'); snow.addColorStop(1, '#c9d8ee');
      c.fillStyle = snow; c.fillRect(0, hor, W, H - hor);

      const FAR = 220;
      const zFar = this.camZ - FAR, zNear = this.camZ - 0.6;
      const CW = this.CW;
      const q = (x, z, h = 0) => this.proj(x, z, h);
      const pL0 = q(-CW, zFar), pR0 = q(CW, zFar), pL1 = q(-CW, zNear), pR1 = q(CW, zNear);
      const course = c.createLinearGradient(0, pL0.y, 0, H);
      course.addColorStop(0, '#eef4fc'); course.addColorStop(1, '#ffffff');
      c.fillStyle = course;
      c.beginPath(); c.moveTo(pL0.x, pL0.y); c.lineTo(pR0.x, pR0.y); c.lineTo(pR1.x, pR1.y); c.lineTo(pL1.x, pL1.y); c.fill();

      // pisado (líneas que dan sensación de velocidad)
      c.strokeStyle = 'rgba(120,150,200,.13)';
      c.lineWidth = 1;
      c.beginPath();
      for (let z = Math.floor(zNear / 2.5) * 2.5; z > zFar + 60; z -= 2.5) {
        const a = q(-CW, z), b = q(CW, z);
        if (a) { c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); }
      }
      c.stroke();

      // líneas de largada y meta
      for (const [z, col] of [[0, '#3d8bff'], [META, '#ff3d5f']]) {
        const a = q(-CW, z - 0.35), b = q(CW, z - 0.35), a2 = q(-CW, z + 0.35), b2 = q(CW, z + 0.35);
        if (!a || !a2) continue;
        c.fillStyle = col;
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(b2.x, b2.y); c.lineTo(a2.x, a2.y); c.fill();
      }

      // redes de seguridad a los costados
      for (const sg of [-1, 1]) {
        const x = sg * (CW + 0.3);
        const top = [], bot = [];
        for (let z = zNear; z > zFar; z -= 4) { const a = q(x, z, 1.05), b = q(x, z, 0); if (a) { top.push(a); bot.push(b); } }
        c.fillStyle = 'rgba(255,110,40,.18)';
        c.beginPath(); top.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); for (let i = bot.length - 1; i >= 0; i--) c.lineTo(bot[i].x, bot[i].y); c.fill();
        c.strokeStyle = '#ff6e28'; c.lineWidth = 2;
        c.beginPath(); top.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)); c.stroke();
        c.strokeStyle = 'rgba(80,60,60,.55)';
        c.beginPath(); top.forEach((p, i) => { c.moveTo(p.x, p.y); c.lineTo(bot[i].x, bot[i].y); }); c.lineWidth = 1; c.stroke();
      }

      // objetos ordenados de lejos a cerca
      const items = [];
      for (const tr of this.trees) {
        const d = this.camZ - tr.z;
        if (d > 0.8 && d < FAR) items.push({ d, f: () => this.drawTree(tr) });
      }
      for (const b of BUMPS) {
        const d = this.camZ - b;
        if (d > DOWN + 0.6 && d < FAR) items.push({ d: d - DOWN, f: () => this.drawBump(b) });
      }
      items.push({ d: this.camZ + 0.6, f: () => this.drawArch(-0.6, 'SALIDA', false) });
      items.push({ d: this.camZ - META + 0.4, f: () => this.drawArch(META - 0.4, 'META', true) });
      const racers = [];
      (this.states || []).forEach((st, i) => {
        const d = this.camZ - st.z;
        if (d > 0.8 && d < FAR) { const it = { d, i, st }; racers.push(it); items.push({ d, f: () => this.drawRacerAt(it) }); }
      });
      items.sort((a, b) => b.d - a.d);
      for (const it of items) it.f();

      // nieve que salta
      c.fillStyle = '#ffffff';
      for (const p of this.parts) {
        const s = q(p.x, p.z, p.h);
        if (!s) continue;
        c.globalAlpha = clamp(p.life * 2, 0, 0.95);
        c.beginPath(); c.arc(s.x, s.y, Math.max(0.8, p.r * s.k), 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;

      // nombres arriba de cada uno
      racers.sort((a, b) => b.d - a.d);
      const ranks = this.ranks();
      for (const it of racers) this.drawLabel(it, ranks.get(it.i));

      // copitos
      c.fillStyle = 'rgba(255,255,255,.8)';
      for (const f of this.flakes) { c.beginPath(); c.arc(f.x, f.y, f.r, 0, Math.PI * 2); c.fill(); }

      this.drawStandings(ranks);

      // cuenta regresiva
      if (this.state === 'countdown' || (this.state === 'racing' && this.t < 0.6)) {
        const k = this.state === 'countdown' ? Math.floor(this.cd / 0.8) : 3;
        const txt = ['3', '2', '1', '¡YA!'][Math.min(3, k)];
        const local = this.state === 'countdown' ? (this.cd % 0.8) / 0.8 : this.t / 0.6;
        const sz = Math.min(W, H) * 0.22 * (1.25 - 0.35 * Math.min(1, local * 2));
        c.save();
        c.globalAlpha = 1 - Math.max(0, local - 0.6) / 0.4;
        c.font = `700 ${sz}px Fredoka, Nunito, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.lineWidth = sz * 0.08; c.strokeStyle = 'rgba(20,30,70,.8)';
        c.strokeText(txt, W / 2, H * 0.42);
        c.fillStyle = k >= 3 ? '#ffd34d' : '#fff';
        c.fillText(txt, W / 2, H * 0.42);
        c.restore();
      }
    }

    fog(d) { return clamp(1 - (d - 110) / 110, 0, 1); }

    ranks() {
      const m = new Map();
      if (!this.scripts) return m;
      const t = this.state === 'ready' || this.state === 'countdown' ? 0 : this.t;
      this.scripts.map((sc, i) => [sc.finish, i]).filter(([f]) => f <= t).sort((a, b) => a[0] - b[0]).forEach(([, i], k) => m.set(i, k + 1));
      return m;
    }

    drawRacerAt({ i, st }) {
      const l = this.lanes[i];
      const g = this.proj(st.x, st.z, elev(st.z)), p = this.proj(st.x, st.z, st.h);
      if (!p) return;
      const s = 1.7 * p.k;
      drawRacer(this.ctx, p.x, p.y, g.y, s, {
        type: st.type, lean: st.lean, rot: st.rot, dir: st.dir, time: this.time, seed: l.seed,
        alpha: Math.max(0.35, this.fog(p.d)) * (st.type === 'out' ? 0.85 : 1),
        board: l.board, color: l.color, pants: l.pants, skin: l.skin, gear: l.gear, helmet: l.helmet,
        initials: l.initials, lostGear: st.type === 'out',
      });
    }

    drawLabel({ i, st, d }, rank) {
      const c = this.ctx, l = this.lanes[i];
      const p = this.proj(st.x, st.z, st.h);
      if (!p) return;
      const s = 1.7 * p.k;
      const lying = Math.abs(Math.sin(st.rot)) > 0.6;
      const y = p.y - s * (lying ? 0.45 : 1.02) - 6;
      const fs = clamp(s * 0.13, 9, 15);
      c.save();
      c.globalAlpha = Math.max(0.4, this.fog(d)) * (st.type === 'out' ? 0.75 : 1);
      c.font = `800 ${fs}px Nunito, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const prefix = rank ? (rank === 1 ? '🥇 ' : `${rank}° `) : st.type === 'out' ? '✖ ' : '';
      const txt = ellipsize(c, prefix + l.name, Math.max(56, s * 1.1));
      const w = c.measureText(txt).width + fs * 0.9, h = fs * 1.45;
      rrect(c, p.x - w / 2, y - h / 2, w, h, h / 2);
      c.fillStyle = l.color; c.fill();
      c.beginPath(); c.moveTo(p.x - 4, y + h / 2 - 0.5); c.lineTo(p.x + 4, y + h / 2 - 0.5); c.lineTo(p.x, y + h / 2 + 4); c.fill();
      c.fillStyle = '#fff';
      c.lineWidth = 2.5; c.strokeStyle = 'rgba(0,0,0,.25)';
      c.strokeText(txt, p.x, y + 1);
      c.fillText(txt, p.x, y + 1);
      c.restore();
    }

    drawStandings(ranks) {
      const c = this.ctx, n = this.lanes.length;
      if (!n) return;
      const racing = this.scripts && this.state !== 'ready' && this.state !== 'countdown';
      let order = this.lanes.map((_, i) => i);
      if (racing) {
        const key = i => {
          const r = ranks.get(i); if (r) return -1e6 + r;
          const st = this.states[i];
          return st.type === 'out' ? 1e6 - st.z : -st.z;
        };
        order.sort((a, b) => key(a) - key(b));
      }
      const rh = clamp(this.H * 0.042, 15, 22), fs = rh * 0.62;
      const maxRows = Math.max(3, Math.floor((this.H * 0.62 - rh * 1.4) / rh));
      const rows = order.slice(0, maxRows);
      const w = clamp(this.W * 0.22, 120, 190);
      const x0 = 10, y0 = 10, h = rh * (rows.length + 1.3) + (order.length > rows.length ? rh * 0.8 : 0);
      c.save();
      rrect(c, x0, y0, w, h, 12);
      c.fillStyle = 'rgba(18,24,60,.55)'; c.fill();
      c.font = `800 ${fs * 0.85}px Nunito, sans-serif`;
      c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillStyle = 'rgba(255,255,255,.7)';
      c.fillText(racing ? 'POSICIONES' : 'EN LA CIMA', x0 + 10, y0 + rh * 0.75);
      c.font = `800 ${fs}px Nunito, sans-serif`;
      rows.forEach((i, k) => {
        const l = this.lanes[i], y = y0 + rh * (k + 1.75);
        const st = this.states && this.states[i];
        const out = racing && st && st.type === 'out';
        const rank = ranks.get(i);
        c.globalAlpha = out ? 0.5 : 1;
        c.fillStyle = rank === 1 ? '#ffd34d' : 'rgba(255,255,255,.8)';
        c.fillText(racing ? (out ? '✖' : `${k + 1}`) : '·', x0 + 10, y);
        c.fillStyle = l.color;
        c.beginPath(); c.arc(x0 + 32, y, fs * 0.33, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#fff';
        const down = racing && st && (st.type === 'fall' || st.type === 'down' || st.type === 'getup');
        const icon = (l.board ? '🏂' : '⛷️') + (down ? ' 💥' : '');
        const iw = c.measureText(icon).width;
        c.fillText(ellipsize(c, l.name, w - 54 - iw), x0 + 42, y);
        c.fillText(icon, x0 + w - 8 - iw, y);
      });
      if (order.length > rows.length) {
        c.globalAlpha = 0.7; c.fillStyle = '#fff';
        c.fillText(`+${order.length - rows.length} más`, x0 + 42, y0 + rh * (rows.length + 1.6));
      }
      c.restore();
    }

    drawTree(tr) {
      const c = this.ctx;
      const b = this.proj(tr.x, tr.z, 0);
      if (!b) return;
      const k = b.k, h = tr.h * k, w = tr.h * 0.42 * k;
      if (b.x + w < 0 || b.x - w > this.W) return;
      c.save();
      c.globalAlpha = this.fog(b.d);
      c.fillStyle = 'rgba(60,80,140,.18)';
      c.beginPath(); c.ellipse(b.x, b.y, w * 0.7, w * 0.15, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#5b3a24';
      c.fillRect(b.x - w * 0.08, b.y - h * 0.2, w * 0.16, h * 0.2);
      for (let j = 0; j < 3; j++) {
        const yb = b.y - h * (0.15 + j * 0.27), ww = w * (1 - j * 0.25), hh = h * 0.42;
        c.fillStyle = j % 2 ? '#24684a' : '#1f5c41';
        c.beginPath(); c.moveTo(b.x - ww, yb); c.lineTo(b.x, yb - hh); c.lineTo(b.x + ww, yb); c.fill();
        c.fillStyle = '#f4f8ff';
        c.beginPath(); c.moveTo(b.x - ww * 0.35, yb - hh * 0.65); c.lineTo(b.x, yb - hh); c.lineTo(b.x + ww * 0.35, yb - hh * 0.65); c.lineTo(b.x, yb - hh * 0.55); c.fill();
      }
      c.restore();
    }

    drawBump(zc) {
      const c = this.ctx, CW = this.CW - 0.05;
      const cL = this.proj(-CW, zc, BUMP_H), cR = this.proj(CW, zc, BUMP_H);
      const uL = this.proj(-CW, zc - UP, 0), uR = this.proj(CW, zc - UP, 0);
      const dL = this.proj(-CW, zc + DOWN, 0), dR = this.proj(CW, zc + DOWN, 0);
      if (!cL || !dL) return;
      c.save();
      c.globalAlpha = this.fog(cL.d);
      // cara de subida (iluminada)
      c.fillStyle = '#ffffff';
      c.beginPath(); c.moveTo(uL.x, uL.y); c.lineTo(uR.x, uR.y); c.lineTo(cR.x, cR.y); c.lineTo(cL.x, cL.y); c.fill();
      // cara de bajada (sombra azulada)
      const g = c.createLinearGradient(0, cL.y, 0, dL.y);
      g.addColorStop(0, '#b4c8e8'); g.addColorStop(1, '#e8f0fb');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(cL.x, cL.y); c.lineTo(cR.x, cR.y); c.lineTo(dR.x, dR.y); c.lineTo(dL.x, dL.y); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = Math.max(1, cL.k * 0.06);
      c.beginPath(); c.moveTo(cL.x, cL.y); c.lineTo(cR.x, cR.y); c.stroke();
      // conitos naranjas en los bordes
      for (const p of [cL, cR]) {
        const s = cL.k;
        c.fillStyle = '#ff6e28';
        c.beginPath(); c.moveTo(p.x - s * 0.18, p.y); c.lineTo(p.x, p.y - s * 0.55); c.lineTo(p.x + s * 0.18, p.y); c.fill();
        c.fillStyle = '#fff'; c.fillRect(p.x - s * 0.08, p.y - s * 0.3, s * 0.16, s * 0.07);
      }
      c.restore();
    }

    drawArch(z, text, finish) {
      const c = this.ctx, x = this.CW + 0.6;
      const l0 = this.proj(-x, z, 0), l1 = this.proj(-x, z, 4.4), r0 = this.proj(x, z, 0);
      if (!l0) return;
      const k = l0.k, b0 = this.proj(-x, z, 3.5);
      c.save();
      c.globalAlpha = this.fog(l0.d);
      c.fillStyle = '#3a3f55';
      const pw = Math.max(2, 0.25 * k);
      c.fillRect(l0.x - pw / 2, l1.y, pw, l0.y - l1.y);
      c.fillRect(r0.x - pw / 2, l1.y, pw, l0.y - l1.y);
      const bw = r0.x - l0.x, bh = b0.y - l1.y;
      if (finish) {
        const sq = bh / 2, cols = Math.ceil(bw / sq);
        for (let j = 0; j < cols; j++) for (let r = 0; r < 2; r++) {
          c.fillStyle = (j + r) % 2 ? '#111' : '#fff';
          c.fillRect(l0.x + j * sq, l1.y + r * sq, Math.min(sq, r0.x - l0.x - j * sq), sq);
        }
        const tw = Math.min(bw * 0.5, bh * 3.4);
        c.fillStyle = '#ffd34d';
        rrect(c, l0.x + bw / 2 - tw / 2, l1.y - bh * 0.1, tw, bh * 1.2, bh * 0.2); c.fill();
      } else {
        c.fillStyle = '#3d8bff';
        c.fillRect(l0.x, l1.y, bw, bh);
      }
      c.fillStyle = finish ? '#3b0820' : '#ffffff';
      c.font = `700 ${Math.max(6, bh * 0.75)}px Fredoka, Nunito, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(text, l0.x + bw / 2, l1.y + bh / 2 + bh * 0.04);
      c.restore();
    }
  }

  let inst = null;
  Games.register({
    id: 'ski',
    title: 'Ski',
    icon: '<span class="tab-emoji" aria-hidden="true">⛷️</span>',
    mount(el) { inst = new Ski(el); },
    unmount() { if (inst) inst.destroy(); inst = null; },
  });

  window.Selector.skiSim = { makeScript, makeRace };
})();
