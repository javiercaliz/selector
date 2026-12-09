/* Minijuego: Carrera de ski.
   La cámara baja la pista "de espaldas", mirando de frente a los corredores (esquí, snowboard… o
   algún trineo, bandeja o colchón inflable). Hay saltos, caídas, bolas de nieve que arrastran a otros,
   clavados de cabeza, animales que cruzan, un muñeco de nieve, atajos por el bosque, globitos,
   cámara lenta en el final y algún esquí que le pega a la cámara.
   Justicia: el ganador se sortea ANTES de largar (azar criptográfico, uniforme). Después se generan
   guiones de carrera al azar para todos (con todos sus accidentes) y se usa uno en el que ese
   ganador cruza la meta primero. */
(() => {
  'use strict';
  const { Store, Sound, Confetti, Games, util } = window.Selector;

  /* ---------- Pista (en metros, 0 → META) ---------- */
  const META = 740;
  const BUMPS = [78, 152, 226, 300, 374, 448, 522, 596, 668];   // crestas de los saltos
  const UP = 5, DOWN = 4, BUMP_H = 0.8;
  const JUMP = 12;
  const COUNTDOWN = 2.4;

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const sign = () => (Math.random() < 0.5 ? -1 : 1);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ss = v => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v); };
  const easeOut = p => 1 - (1 - p) * (1 - p);
  const lerp = (a, b, k) => a + (b - a) * k;

  function elev(z) {
    for (const b of BUMPS) {
      if (z > b - UP && z <= b) return BUMP_H * (1 - ((b - z) / UP) ** 2);
      if (z > b && z < b + DOWN) return BUMP_H * (1 - ((z - b) / DOWN) ** 2);
    }
    return 0;
  }
  const nearBump = (z0, z1) => BUMPS.some(b => z1 > b - UP - 3 && z0 < b + DOWN + 3);

  /* ---------- Guiones ---------- */
  function segAt(script, t) {
    const s = script.segs;
    for (let i = 0; i < s.length; i++) if (t < s[i].t1) return { seg: s[i], i, p: clamp((t - s[i].t0) / (s[i].t1 - s[i].t0), 0, 1) };
    return { seg: s[s.length - 1], i: s.length - 1, p: 1 };
  }
  function zAt(sc, t) { const { seg, p } = segAt(sc, t); return seg.x0 + (seg.x1 - seg.x0) * p; }

  /** Agrega una caída del tipo dado. Devuelve dónde y cuándo sigue, o si quedó afuera. */
  function crash(segs, t, z, kind, extra = {}) {
    const dir = sign();
    let pose = 'lie';
    if (kind === 'dive') {
      segs.push({ type: 'dive', t0: t, t1: t + 0.5, x0: z, x1: z + 5, dir, ...extra });
      t += 0.5; z += 5; pose = 'dive';
    } else if (kind === 'snowball') {
      const D = Math.min(66, META - 12 - z), dur = D / 46;
      segs.push({ type: 'snowball', t0: t, t1: t + dur, x0: z, x1: z + D, dir, ...extra });
      t += dur; z += D;
      segs.push({ type: 'burst', t0: t, t1: t + 0.35, x0: z, x1: z + 2, dir });
      t += 0.35; z += 2;
    } else {
      segs.push({ type: 'fall', t0: t, t1: t + 0.8, x0: z, x1: z + 10, dir, ...extra });
      t += 0.8; z += 10;
    }
    if (Math.random() < 0.14) {
      segs.push({ type: 'out', t0: t, t1: Infinity, x0: z, x1: z, dir, pose });
      return { t, z, out: true };
    }
    if (pose === 'dive') {
      const d = rnd(1.3, 2.3);
      segs.push({ type: 'stuck', t0: t, t1: t + d, x0: z, x1: z, dir });
      t += d;
      segs.push({ type: 'unstuck', t0: t, t1: t + 0.55, x0: z, x1: z, dir });
      t += 0.55;
    } else {
      const d = rnd(0.8, 1.8);
      segs.push({ type: 'down', t0: t, t1: t + d, x0: z, x1: z, dir });
      t += d;
      segs.push({ type: 'getup', t0: t, t1: t + 0.5, x0: z, x1: z, dir });
      t += 0.5;
    }
    return { t, z, out: false };
  }

  /** Sigue el guion desde (t, z) hasta la meta, pasando por los saltos que falten. */
  function runFrom(sc, t, z, firstProps = null) {
    const segs = sc.segs;
    sc.out = false;
    const rest = BUMPS.filter(b => b - 1 > z + 0.5);
    for (let k = 0; k <= rest.length; k++) {
      const target = k < rest.length ? rest[k] - 1 : META;
      const v = sc.base * rnd(0.88, 1.12);
      const d = (target - z) / v;
      segs.push({ type: 'ski', t0: t, t1: t + d, x0: z, x1: target, ...(k === 0 && firstProps ? firstProps : {}) });
      t += d; z = target;
      if (k === rest.length) break;

      const r = Math.random();
      if (r < 0.66) {
        const d2 = JUMP / v;
        segs.push({ type: 'jump', t0: t, t1: t + d2, x0: z, x1: z + JUMP });
        t += d2; z += JUMP;
      } else if (r < 0.82) {
        const d2 = JUMP / (v * 0.6);
        segs.push({ type: 'wobble', t0: t, t1: t + d2, x0: z, x1: z + JUMP });
        t += d2; z += JUMP;
      } else {
        const q = Math.random();
        const res = crash(segs, t, z, q < 0.42 ? 'fall' : q < 0.72 ? 'dive' : 'snowball');
        t = res.t; z = res.z;
        if (res.out) { sc.out = true; break; }
      }
    }
    if (sc.out) { sc.finish = Infinity; return; }
    sc.finish = t;
    segs.push({ type: 'cooldown', t0: t, t1: t + 1.1, x0: META, x1: META });
    segs.push({ type: 'celebrate', t0: t + 1.1, t1: Infinity, x0: META, x1: META });
  }

  function makeScript() {
    const t = rnd(0.05, 0.3);
    const sc = { segs: [{ type: 'ready', t0: 0, t1: t, x0: 0, x1: 0 }], base: rnd(30, 35.5) };
    runFrom(sc, t, 0, { first: true });
    return sc;
  }

  /** Corta el guion en tc (que cae en un tramo de esquí) y devuelve la z en ese momento. */
  function cutAt(sc, tc) {
    const segs = [];
    for (const s of sc.segs) {
      if (s.t1 <= tc) { segs.push(s); continue; }
      const p = (tc - s.t0) / (s.t1 - s.t0);
      const z = s.x0 + (s.x1 - s.x0) * p;
      segs.push({ ...s, t1: tc, x1: z });
      sc.segs = segs;
      return z;
    }
    sc.segs = segs;
    return segs[segs.length - 1].x1;
  }
  function crashAt(sc, tc, kind, extra) {
    const z = cutAt(sc, tc);
    const res = crash(sc.segs, tc, z, kind, extra);
    if (res.out) { sc.out = true; sc.finish = Infinity; } else runFrom(sc, res.t, res.z);
  }

  /** Elige a alguien que esté esquiando en tc, bien adelante y lejos de los saltos. */
  function pickRacer(scripts, tc, span, busy) {
    const c = [];
    scripts.forEach((sc, i) => {
      if (busy.has(i)) return;
      const { seg } = segAt(sc, tc);
      if (seg.type !== 'ski' || seg.first || seg.blend) return;
      const z = zAt(sc, tc);
      if (z < 25 || z + span > META - 20 || nearBump(z, z + span)) return;
      c.push({ i, z });
    });
    c.sort((a, b) => b.z - a.z);
    return c.length ? pick(c.slice(0, 3)) : null;
  }

  /** Accidentes de la pista: animal que cruza, muñeco de nieve y atajo por el bosque. */
  function addEvents(scripts, latFn) {
    const ex = { animals: [], snowmen: [], forests: [] }, busy = new Set();
    const kinds = [];
    for (const [kind, n] of [['animal', 2], ['snowman', 2], ['forest', 2]]) for (let k = 0; k < n; k++) if (Math.random() < (k ? 0.45 : 0.85)) kinds.push(kind);
    const times = kinds.map(() => rnd(2.4, 21)).sort((a, b) => a - b);
    for (let k = 1; k < times.length; k++) if (times[k] - times[k - 1] < 1.4) times[k] = times[k - 1] + 1.4;
    kinds.sort(() => Math.random() - 0.5).forEach((kind, k) => {
      const tc = times[k];
      if (kind === 'forest') {
        const D = 34;
        const c = pickRacer(scripts, tc, D + 4, busy);
        if (!c) return;
        const sc = scripts[c.i];
        busy.add(c.i);
        const z = cutAt(sc, tc), v = sc.base * 0.78, dur = D / v;
        const lat = latFn(c.i, z);
        sc.segs.push({ type: 'forest', t0: tc, t1: tc + dur, x0: z, x1: z + D, side: lat === 0 ? sign() : Math.sign(lat) });
        sc.snowyAt = tc + dur * 0.5;
        runFrom(sc, tc + dur, z + D);
        ex.forests.push({ i: c.i, tc });
        return;
      }
      const c = pickRacer(scripts, tc, 14, busy);
      if (!c) return;
      busy.add(c.i);
      const x = latFn(c.i, c.z);
      if (kind === 'animal') {
        const crashes = Math.random() < 0.5;
        const a = { kind: pick(['penguin', 'goat', 'dog']), z: c.z, x, tc, dir: sign(), crash: crashes, i: c.i };
        ex.animals.push(a);
        if (crashes) crashAt(scripts[c.i], tc, 'fall', { cause: 'animal' });
        else scripts[c.i].dodge = { tc, side: -a.dir };
      } else {
        ex.snowmen.push({ x, z: c.z, tc, i: c.i });
        crashAt(scripts[c.i], tc, 'fall', { cause: 'snowman' });
        scripts[c.i].carrotAt = tc + 0.25;
      }
    });
    return { ex, busy };
  }

  /** Las bolas de nieve que pasan a alguien se lo llevan puesto (como un bolo). */
  function sweepBalls(scripts, busy) {
    const balls = [];
    scripts.forEach((sc, i) => sc.segs.forEach(s => { if (s.type === 'snowball') balls.push({ i, s }); }));
    balls.sort((a, b) => a.s.t0 - b.s.t0);
    for (const { i, s } of balls) {
      if (!scripts[i].segs.includes(s) || busy.has(i)) continue;
      const zb = t => s.x0 + (s.x1 - s.x0) * clamp((t - s.t0) / (s.t1 - s.t0), 0, 1);
      const hits = [];
      scripts.forEach((sc, j) => {
        if (j === i || busy.has(j)) return;
        if (!(zAt(sc, s.t0) > s.x0 + 0.5 && zAt(sc, s.t1) < s.x1 - 0.5)) return;
        let a = s.t0, b = s.t1;
        for (let k = 0; k < 30; k++) { const m = (a + b) / 2; if (zb(m) < zAt(sc, m)) a = m; else b = m; }
        const tc = (a + b) / 2;
        const { seg } = segAt(sc, tc);
        if (seg.type !== 'ski' || seg.first) return;
        hits.push({ j, tc });
      });
      if (!hits.length) continue;
      hits.sort((a, b) => a.tc - b.tc);
      const burst = scripts[i].segs[scripts[i].segs.indexOf(s) + 1];
      busy.add(i);
      s.victims = [];
      const side = sign();
      hits.slice(0, 3).forEach(({ j, tc }, n) => {
        const sc = scripts[j];
        busy.add(j);
        const z = cutAt(sc, tc);
        s.victims.push({ j, t: tc });
        sc.segs.push({ type: 'swept', t0: tc, t1: s.t1, x0: z, x1: s.x1, follow: i, ball: s });
        let t = burst.t0, zz = burst.x0;
        const dx = (n % 2 ? -side : side) * (1.3 + 1.1 * Math.floor(n / 2));
        sc.segs.push({ type: 'burst', t0: t, t1: burst.t1, x0: zz, x1: burst.x1, follow: i, dx, dir: sign() });
        t = burst.t1; zz = burst.x1;
        if (Math.random() < 0.15) {
          sc.segs.push({ type: 'out', t0: t, t1: Infinity, x0: zz, x1: zz, follow: i, dx, dir: 1, pose: 'lie' });
          sc.out = true; sc.finish = Infinity;
          return;
        }
        const d = rnd(1.0, 1.8);
        sc.segs.push({ type: 'down', t0: t, t1: t + d, x0: zz, x1: zz, follow: i, dx, dir: 1 });
        t += d;
        sc.segs.push({ type: 'getup', t0: t, t1: t + 0.5, x0: zz, x1: zz, follow: i, dx, dir: 1 });
        t += 0.5;
        runFrom(sc, t, zz, { blend: { follow: i, dx, z0: zz } });
      });
    }
  }
  /** Radio de la bola en el tiempo t: crece al rodar y con cada uno que se lleva puesto. */
  function ballR(s, t) {
    const p = clamp((t - s.t0) / (s.t1 - s.t0), 0, 1);
    const caught = (s.victims || []).filter(v => t >= v.t).length;
    return 0.45 + 0.9 * p + 0.3 * caught;
  }

  /** Arma la carrera de todos de modo que `winnerIdx` llegue primero (con final reñido si se puede). */
  function makeRace(n, winnerIdx, latFn = () => 0) {
    let best = null, bestScore = Infinity, accepted = 0;
    for (let tries = 0; tries < 6000 && accepted < 25; tries++) {
      const scripts = Array.from({ length: n }, makeScript);
      const { ex, busy } = addEvents(scripts, latFn);
      sweepBalls(scripts, busy);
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
      const margin = second - w.finish;
      const score = n === 1 ? 0 : Math.abs(margin - 0.3);
      if (score < bestScore) { best = { scripts, extras: ex, margin }; bestScore = score; }
    }
    if (!best) {
      const scripts = Array.from({ length: n }, makeScript);
      const order = scripts.map((s, i) => [s.finish, i]).sort((a, b) => a[0] - b[0]);
      [scripts[winnerIdx], scripts[order[0][1]]] = [scripts[order[0][1]], scripts[winnerIdx]];
      best = { scripts, extras: {}, margin: Infinity };
    }
    return best;
  }

  /* ---------- Colores y textos ---------- */
  const SKINS = ['#f6d3b3', '#e8b68f', '#c98e62', '#a8693f', '#7a4a2a', '#f1c6a4'];
  const HAIRS = ['#2b1a12', '#4a2c17', '#8a5a2b', '#d9a441', '#1b1b1b', '#b5462e'];
  const PANTS = ['#26304f', '#1f2937', '#3b2a5c', '#24463f', '#4a2531', '#2d3a66'];
  const GEAR = ['#ffffff', '#1b1b2b', '#ffd34d', '#ff4d8d', '#22c3ee', '#10d9a0', '#ff6b35'];
  const RIDE_ICON = { ski: '⛷️', board: '🏂', sled: '🛷', tray: '🍽️', mattress: '🛏️' };
  const SEATED = new Set(['sled', 'tray', 'mattress']);
  const LINES = {
    fall: ['¡AAAH!', 'mi rodilla…', '¡NOOO!', 'auch', '¡mamá!', 'estoy bien, estoy bien'],
    animal: ['¿quién puso eso ahí?', '¡perdón!', '¿¡un animal!?'],
    snowman: ['¿quién puso eso ahí?', '¡perdón, señor!', '¿¡en serio!?'],
    dive: ['¡mmmf mmf!', 'mmmmf…', '¡mmf! 🆘'],
    jump: ['¡WIII!', '¡YIHAA!', '¡miren mamá!', '¡vuelo!'],
    wobble: ['¡uyuyuy!', 'woah woah', '¡no no no!'],
    ball: ['¡AAAAAAH!', '¡paren la bola!', '¡socorroooo!'],
    swept: ['¿¡QUÉ!?', 'nooo', '¡¿por qué yo?!'],
    mock: ['¡chau!', '¡nos vemos abajo!', 'jajaja', '👋', '¡levantate!'],
    dodge: ['¡uy!', '¡casi!', '¡permiso!'],
    forestIn: ['¡atajo!', 'ups', '¡por acá!'],
    forestOut: ['estoy bien 🌲', 'fue a propósito', '¡llegué!'],
    ride: ['🎶', 'qué lindo día', 'tranqui…', '☀️', 'wiii'],
    win: ['¡SÍÍÍ!', '¡GANÉ!', '¡vamos!'],
  };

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
    if (c.roundRect) c.roundRect(x, y, w, h, Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2))); else c.rect(x, y, w, h);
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
  function dizzy(c, x, y, s, time) {
    for (let i = 0; i < 3; i++) {
      const a = time * 4 + i * 2.1;
      star(c, x + Math.cos(a) * s * 0.2, y + Math.sin(a) * s * 0.06, Math.max(2, s * 0.06), '#ffc21a');
    }
  }

  /* ---------- Vehículos ---------- */
  function drawVehicle(c, s, kind, color) {
    const X = v => v * s;
    c.lineWidth = Math.max(1, s * 0.012);
    if (kind === 'sled') {
      c.fillStyle = '#d23b3b';
      for (const sg of [-1, 1]) { rrect(c, X(sg * 0.24 - 0.025), X(-0.05), X(0.05), X(0.14), X(0.025)); c.fill(); }
      rrect(c, X(-0.3), X(-0.13), X(0.6), X(0.12), X(0.03)); c.fillStyle = '#b97a45'; c.fill();
      c.strokeStyle = '#7a4a24'; c.stroke();
      c.beginPath(); for (const x of [-0.15, 0, 0.15]) { c.moveTo(X(x), X(-0.13)); c.lineTo(X(x), X(-0.01)); } c.stroke();
    } else if (kind === 'tray') {
      rrect(c, X(-0.33), X(-0.09), X(0.66), X(0.13), X(0.03)); c.fillStyle = '#ff8a3d'; c.fill();
      c.strokeStyle = '#c85a17'; c.stroke();
      c.fillStyle = '#d6271f'; c.beginPath(); c.arc(X(0.22), X(-0.02), X(0.025), 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffd34d'; c.beginPath(); c.arc(X(-0.24), X(-0.03), X(0.02), 0, Math.PI * 2); c.fill();
    } else {
      rrect(c, X(-0.42), X(-0.21), X(0.84), X(0.3), X(0.1));
      c.save(); c.clip();
      for (let k = 0; k < 7; k++) { c.fillStyle = k % 2 ? '#7ee0ff' : '#ff7eb6'; c.fillRect(X(-0.42 + k * 0.12), X(-0.21), X(0.12) + 1, X(0.3)); }
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(X(-0.42), X(-0.2), X(0.84), X(0.05));
      c.restore();
      c.strokeStyle = 'rgba(0,0,0,.2)'; c.stroke();
    }
  }

  /* ---------- Esquiador visto de frente ---------- */
  function poseFor(o) {
    const t = o.time, seated = o.seated, sb = o.ride === 'board';
    let crouch = 0.55, arms = seated ? 'hold' : sb ? 'balance' : 'ski', legs = seated ? 'sit' : 'stand';
    switch (o.type) {
      case 'ready': crouch = 0.22 + 0.04 * Math.sin(t * 3 + o.seed); arms = seated ? 'hold' : sb ? 'balance' : 'plant'; break;
      case 'jump': crouch = 1; arms = seated ? 'up' : sb ? 'grab' : 'tuck'; break;
      case 'wobble': case 'fall': case 'dive': crouch = 0.35; arms = 'flail'; break;
      case 'down': case 'getup': case 'burst': crouch = 0.2; arms = 'spread'; break;
      case 'stuck': case 'unstuck': crouch = 0.2; arms = 'flail'; legs = 'kick'; break;
      case 'out': crouch = 0.2; arms = o.bury > 0.5 ? 'flailSlow' : 'spread'; if (o.bury > 0.5) legs = 'kickSlow'; break;
      case 'celebrate': crouch = 0; arms = o.dance ? 'dance' : 'up'; break;
      case 'cooldown': crouch = 0.75; break;
    }
    if (o.flail && arms !== 'up') arms = 'flail';
    if (legs === 'stand' && seated) legs = 'sit';
    const P = {};
    if (seated) { P.hipY = -0.13; P.shY = -0.43; }
    else { P.hipY = -(0.5 - 0.13 * crouch); P.shY = P.hipY - 0.29; }
    P.shX = 0.13;
    const kneeY = -(0.27 - 0.06 * crouch), kneeX = 0.1 + 0.04 * crouch, footX = sb ? 0.14 : 0.085;
    P.legs = [1, -1].map(sg => {
      if (legs === 'sit') return { foot: [sg * 0.1, 0.03], knee: [sg * 0.13, -0.24], hip: [sg * 0.07, P.hipY], skiRot: 0 };
      if (legs === 'kick' || legs === 'kickSlow') {
        const ph = t * (legs === 'kick' ? 16 : 5) + (sg > 0 ? 0 : Math.PI);
        const fy = -0.05 - 0.12 * Math.max(0, Math.sin(ph));
        return { foot: [sg * (0.13 + 0.05 * Math.cos(ph)), fy], knee: [sg * 0.15, lerp(kneeY, P.hipY, 0.25) + fy * 0.3], hip: [sg * 0.065, P.hipY], skiRot: sg * 0.4 };
      }
      return { foot: [sg * footX, -0.05], knee: [sg * kneeX, kneeY], hip: [sg * 0.065, P.hipY], skiRot: 0 };
    });
    const sh = P.shY;
    const mk = (hand, elbow, pole) => ({ hand, elbow, pole });
    const side = sgn => {
      if (o.wave && sgn > 0) {
        const hx = 0.27 + 0.06 * Math.sin(t * 18);
        return mk([hx, sh - 0.28], [0.22, sh - 0.08], [hx + 0.06, sh - 0.62]);
      }
      switch (arms) {
        case 'plant': return mk([0.22 * sgn, sh + 0.21], [0.19 * sgn, sh + 0.11], [0.27 * sgn, 0]);
        case 'tuck': return mk([0.14 * sgn, sh + 0.17], [0.2 * sgn, sh + 0.1], [0.36 * sgn, sh + 0.02]);
        case 'balance': return mk([0.34 * sgn, sh + 0.1 + 0.03 * Math.sin(t * 5 + sgn)], [0.23 * sgn, sh + 0.05], null);
        case 'hold': return mk([0.25 * sgn, -0.1], [0.23 * sgn, sh + 0.13], null);
        case 'grab': return sgn > 0
          ? mk([0.17, -0.03], [0.21, sh + 0.2], null)
          : mk([-0.34, sh - 0.1], [-0.22, sh - 0.02], null);
        case 'flail': case 'flailSlow': {
          const a = t * (arms === 'flail' ? 13 : 4) + (sgn > 0 ? 0 : Math.PI);
          const hx = P.shX * sgn + Math.cos(a) * 0.24 * sgn, hy = sh + Math.sin(a) * 0.24;
          return mk([hx, hy], [(P.shX * sgn + hx) / 2 + 0.05 * sgn, (sh + hy) / 2], [hx + Math.cos(a) * 0.3 * sgn, hy + Math.sin(a) * 0.3]);
        }
        case 'spread': return mk([0.32 * sgn, sh + 0.03], [0.22 * sgn, sh + 0.02], [0.55 * sgn, sh + 0.08]);
        case 'dance': {
          const up = (Math.sin(t * 7) > 0) === (sgn > 0);
          return up ? mk([0.25 * sgn, sh - 0.28], [0.22 * sgn, sh - 0.1], [0.3 * sgn, sh - 0.6])
            : mk([0.3 * sgn, sh + 0.22], [0.24 * sgn, sh + 0.1], [0.42 * sgn, sh + 0.45]);
        }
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

    if (o.seated && !o.lost) drawVehicle(c, s, o.ride, o.color);

    // bastones
    if (o.ride === 'ski' && !o.lost && !o.noPoles) for (const a of P.arms) if (a.pole) {
      line([a.hand, a.pole], '#c9cfdc', Math.max(1, s * 0.022));
      if (detail) { c.fillStyle = '#3a3f55'; c.beginPath(); c.arc(X(a.pole[0]), X(a.pole[1]), s * 0.022, 0, Math.PI * 2); c.fill(); }
    }

    // esquíes o tabla
    if (o.ride === 'board' && !o.lost) {
      rrect(c, X(-0.31), X(-0.04), X(0.62), X(0.085), X(0.04));
      c.fillStyle = o.gear; c.fill();
      c.fillStyle = o.color; c.fillRect(X(-0.07), X(-0.04), X(0.14), X(0.085));
      c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = Math.max(1, s * 0.012); c.stroke();
    } else if (o.ride === 'ski' && !o.lost) {
      for (const L of P.legs) {
        c.save();
        c.translate(X(L.foot[0]), X(L.foot[1] + 0.05));
        c.rotate(L.skiRot);
        rrect(c, X(-0.032), X(-0.03), X(0.064), X(0.14), X(0.03));
        c.fillStyle = o.gear; c.fill();
        c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = Math.max(1, s * 0.012); c.stroke();
        c.fillStyle = o.color; c.fillRect(X(-0.032), X(0.06), X(0.064), X(0.025));
        c.restore();
      }
    }

    // piernas y botas
    for (const L of P.legs) {
      line([L.foot, L.knee, L.hip], o.pants, s * 0.095);
      c.fillStyle = '#20202c';
      rrect(c, X(L.foot[0] - 0.045), X(L.foot[1] - 0.025), X(0.09), X(0.07), X(0.02)); c.fill();
    }

    // torso
    c.fillStyle = o.color; c.strokeStyle = o.color; c.lineWidth = s * 0.05;
    c.beginPath();
    c.moveTo(X(-0.11), X(P.hipY + 0.04)); c.lineTo(X(0.11), X(P.hipY + 0.04));
    c.lineTo(X(P.shX + 0.01), X(P.shY + 0.03)); c.lineTo(X(-P.shX - 0.01), X(P.shY + 0.03));
    c.closePath(); c.fill(); c.stroke();
    c.fillStyle = shade(o.color, -0.3);
    c.fillRect(X(-0.12), X(P.hipY + 0.01), X(0.24), X(0.05));
    if (detail) {
      const by = P.shY + 0.08;
      c.fillStyle = '#ffffff';
      rrect(c, X(-0.075), X(by), X(0.15), X(0.11), X(0.015)); c.fill();
      c.fillStyle = '#1a1030';
      c.font = `900 ${Math.round(s * 0.075)}px Nunito, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(o.initials, 0, X(by + 0.058));
    }

    // brazos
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
    if (o.ride === 'ski') {
      c.fillStyle = o.helmet;
      c.beginPath(); c.arc(0, X(hy + 0.005), X(hr * 1.1), Math.PI, 0); c.fill();
    } else if (o.noHat) {
      c.fillStyle = o.hair;
      c.beginPath(); c.arc(0, X(hy - 0.01), X(hr * 1.02), Math.PI * 1.05, Math.PI * 1.95); c.fill();
      c.beginPath(); c.arc(X(-0.03), X(hy - hr), X(0.03), 0, Math.PI * 2); c.arc(X(0.03), X(hy - hr - 0.01), X(0.03), 0, Math.PI * 2); c.fill();
    } else {
      c.fillStyle = o.color;
      c.beginPath(); c.arc(0, X(hy - 0.005), X(hr * 1.04), Math.PI, 0); c.fill();
      c.fillStyle = shade(o.color, -0.3);
      c.fillRect(X(-hr * 1.06), X(hy - 0.03), X(hr * 2.12), X(0.04));
      c.fillStyle = '#ffffff';
      c.beginPath(); c.arc(0, X(hy - hr - 0.02), X(0.035), 0, Math.PI * 2); c.fill();
    }

    const crashing = o.type === 'fall' || o.type === 'wobble' || o.type === 'down' || o.type === 'out' || o.type === 'dive' || o.type === 'burst' || o.flail;
    if (o.seated) {
      // sin antiparras: ojitos felices
      c.strokeStyle = '#2a1a1a'; c.lineWidth = Math.max(1, s * 0.016);
      for (const sg of [-1, 1]) { c.beginPath(); c.arc(X(sg * 0.04), X(hy + 0.005), X(0.022), Math.PI * 1.1, Math.PI * 1.9); c.stroke(); }
      if (detail) {
        c.fillStyle = 'rgba(255,120,140,.45)';
        for (const sg of [-1, 1]) { c.beginPath(); c.arc(X(sg * 0.065), X(hy + 0.04), X(0.018), 0, Math.PI * 2); c.fill(); }
      }
    } else {
      c.fillStyle = '#20202c';
      c.fillRect(X(-hr * 1.05), X(hy - 0.005), X(hr * 2.1), X(0.025));
      rrect(c, X(-0.085), X(hy - 0.03), X(0.17), X(0.07), X(0.03));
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
      }
    }
    if (detail || o.seated) {
      c.strokeStyle = '#5a2a2a'; c.fillStyle = '#5a2a2a'; c.lineWidth = Math.max(1, s * 0.014);
      const my = hy + 0.065;
      c.beginPath();
      if (o.type === 'celebrate' || (o.seated && !crashing)) { c.arc(0, X(my - 0.012), X(0.034), 0, Math.PI); c.fill(); }
      else if (crashing) { c.arc(0, X(my), X(0.018), 0, Math.PI * 2); c.fill(); }
      else { c.arc(0, X(my - 0.015), X(0.025), 0.2 * Math.PI, 0.8 * Math.PI); c.stroke(); }
    }

    // zanahoria del muñeco de nieve
    if (o.carrot) {
      c.fillStyle = '#ff8a1f';
      c.beginPath(); c.moveTo(X(-0.005), X(hy + 0.015)); c.lineTo(X(0.17), X(hy + 0.05)); c.lineTo(X(-0.005), X(hy + 0.06)); c.closePath(); c.fill();
      c.strokeStyle = '#c95f0c'; c.lineWidth = Math.max(1, s * 0.008);
      c.beginPath(); c.moveTo(X(0.05), X(hy + 0.03)); c.lineTo(X(0.05), X(hy + 0.05)); c.moveTo(X(0.1), X(hy + 0.04)); c.lineTo(X(0.1), X(hy + 0.052)); c.stroke();
    }
    // salió del bosque: nieve encima y una rama clavada
    if (o.snowy) {
      c.strokeStyle = '#5b3a24'; c.lineWidth = Math.max(1, s * 0.018);
      c.beginPath(); c.moveTo(X(0.03), X(hy - hr)); c.lineTo(X(0.13), X(hy - hr - 0.14)); c.stroke();
      c.strokeStyle = '#24684a'; c.lineWidth = Math.max(1, s * 0.012);
      c.beginPath();
      for (let k = 0; k < 4; k++) {
        const bx = 0.05 + k * 0.022, by = hy - hr - 0.03 - k * 0.03;
        c.moveTo(X(bx), X(by)); c.lineTo(X(bx - 0.04), X(by - 0.025));
        c.moveTo(X(bx), X(by)); c.lineTo(X(bx + 0.035), X(by + 0.01));
      }
      c.stroke();
      c.fillStyle = '#ffffff';
      for (const [bx, by, br] of [[-0.05, hy - hr + 0.005, 0.045], [0.0, hy - hr - 0.01, 0.05], [0.05, hy - hr + 0.01, 0.035], [-P.shX, P.shY + 0.02, 0.04], [P.shX, P.shY + 0.01, 0.035]]) {
        c.beginPath(); c.arc(X(bx), X(by), X(br), 0, Math.PI * 2); c.fill();
      }
    }
  }

  function drawRacer(c, sx, sy, gy, s, o) {
    c.save();
    c.globalAlpha = o.alpha;
    const air = clamp((gy - sy) / s, 0, 1);
    const lying = Math.abs(Math.sin(o.rot)) > 0.6;
    c.fillStyle = 'rgba(60,80,140,.22)';
    c.beginPath();
    c.ellipse(sx, gy, s * (lying ? 0.5 : o.ride === 'board' || o.seated ? 0.36 : 0.22) * (1 - air * 0.5), s * 0.05, 0, 0, Math.PI * 2);
    c.fill();

    // equipo clavado en la nieve al lado del que quedó afuera
    if (o.stuckGear) {
      const gx = sx - o.dir * s * 0.75;
      c.save(); c.translate(gx, gy); c.rotate(-o.dir * 0.15);
      if (o.ride === 'board') { rrect(c, -s * 0.05, -s * 0.55, s * 0.1, s * 0.6, s * 0.05); c.fillStyle = o.gear; c.fill(); c.fillStyle = o.color; c.fillRect(-s * 0.05, -s * 0.3, s * 0.1, s * 0.1); }
      else if (o.ride === 'ski') for (const k of [-1, 1]) { rrect(c, k * s * 0.04 - s * 0.025, -s * 0.6, s * 0.05, s * 0.62, s * 0.025); c.fillStyle = o.gear; c.fill(); }
      c.restore();
    }

    const hip = (o.seated ? 0.2 : 0.45) * s, r = o.rot + o.lean;
    let ph = hip * Math.abs(Math.cos(r)) + 0.14 * s * Math.abs(Math.sin(r));
    if (o.bury) ph = lerp(ph, 0.2 * s, o.bury);
    c.translate(sx, sy - ph);
    c.rotate(r);
    c.translate(0, hip);
    drawFigure(c, s, o);
    c.restore();

    // montañita de nieve del que quedó clavado de cabeza
    if (o.bury > 0.3) {
      c.save(); c.globalAlpha = o.alpha * clamp((o.bury - 0.3) / 0.4, 0, 1);
      c.fillStyle = '#ffffff';
      c.beginPath(); c.ellipse(sx, gy - s * 0.02, s * 0.3, s * 0.1, 0, Math.PI, 0); c.fill();
      c.beginPath(); c.arc(sx - s * 0.15, gy - s * 0.04, s * 0.08, 0, Math.PI * 2); c.arc(sx + s * 0.16, gy - s * 0.03, s * 0.07, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(150,175,215,.5)';
      c.beginPath(); c.ellipse(sx, gy, s * 0.3, s * 0.035, 0, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    if ((o.type === 'down' || o.type === 'out') && !o.bury) {
      c.save(); c.globalAlpha = o.alpha;
      dizzy(c, sx + o.dir * s * 0.45, gy - s * 0.32, s, o.time);
      c.restore();
    }
  }

  /** La bola de nieve que rueda con el que se cayó (y, si arrastró a alguien, con ese también). */
  function drawBall(c, cx, cy, Rpx, roll, owner, victims, alpha, grow) {
    c.save();
    c.globalAlpha = alpha;
    c.translate(cx, cy);
    c.scale(grow, grow);
    c.lineCap = 'round';
    const limb = (a, len, color, w) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * len, Math.sin(a) * len); c.stroke(); };
    const limbs = [
      [roll, 1.32, owner.pants, 0.16], [roll + 0.45, 1.3, owner.pants, 0.16],
      [roll + 2.3, 1.28, owner.color, 0.14], [roll + 3.9, 1.25, owner.color, 0.14],
    ];
    if (owner.ride === 'ski') limbs.push([roll + 0.22, 1.6, owner.gear, 0.08]);
    if (owner.ride === 'board') limbs.push([roll + 0.22, 1.45, owner.gear, 0.22]);
    victims.forEach((v, n) => {
      const o = n * 0.9;
      limbs.push([roll + 1.4 + o, 1.3, v.pants, 0.16], [roll + 3.1 + o, 1.28, v.color, 0.14], [roll + 5.0 + o, 1.32, v.pants, 0.16]);
      if (v.ride === 'ski') limbs.push([roll + 1.2 + o, 1.55, v.gear, 0.07]);
      else if (v.ride === 'board') limbs.push([roll + 1.2 + o, 1.45, v.gear, 0.2]);
    });
    for (const [a, l, col, w] of limbs) limb(a, Rpx * l, col, Math.max(1.5, Rpx * w));
    const g = c.createRadialGradient(-Rpx * 0.35, -Rpx * 0.35, Rpx * 0.1, 0, 0, Rpx);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#eef3fb'); g.addColorStop(1, '#c4d3ea');
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, Rpx, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(140,165,205,.55)'; c.lineWidth = Math.max(1, Rpx * 0.05);
    for (let k = 0; k < 4; k++) {
      const a = roll * 1.0 + k * 1.6;
      c.beginPath(); c.arc(Math.cos(a) * Rpx * 0.5, Math.sin(a) * Rpx * 0.5, Rpx * 0.22, a, a + 1.8); c.stroke();
    }
    // antiparras asomando
    const ga = roll + 1.0;
    c.save(); c.translate(Math.cos(ga) * Rpx * 0.72, Math.sin(ga) * Rpx * 0.72); c.rotate(ga + Math.PI / 2);
    rrect(c, -Rpx * 0.22, -Rpx * 0.09, Rpx * 0.44, Rpx * 0.18, Rpx * 0.08); c.fillStyle = '#ff6b9a'; c.fill();
    c.restore();
    c.restore();
  }

  /* ---------- Animales y muñeco de nieve ---------- */
  function drawAnimal(c, kind, sx, sy, k, facing, ph, dazed, time) {
    const X = v => v * k;
    c.save();
    c.translate(sx, sy);
    c.fillStyle = 'rgba(60,80,140,.22)';
    c.beginPath(); c.ellipse(0, 0, X(kind === 'penguin' ? 0.25 : 0.5), X(0.06), 0, 0, Math.PI * 2); c.fill();
    c.scale(facing, 1);
    c.lineCap = 'round';
    if (kind === 'penguin') {
      c.rotate(dazed ? 0.25 : Math.sin(ph) * 0.12);
      c.fillStyle = '#ff9a1f';
      c.beginPath(); c.ellipse(X(-0.07), X(-0.02), X(0.08), X(0.03), 0, 0, Math.PI * 2); c.ellipse(X(0.09), X(-0.02), X(0.08), X(0.03), 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#1d2333';
      c.beginPath(); c.ellipse(0, X(-0.36), X(0.21), X(0.35), 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(X(-0.12), X(-0.38), X(0.06), X(0.2), 0.35 + Math.sin(ph * 2) * 0.3, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffffff';
      c.beginPath(); c.ellipse(X(0.05), X(-0.3), X(0.13), X(0.26), 0, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(X(0.09), X(-0.58), X(0.045), 0, Math.PI * 2); c.fill();
      c.fillStyle = '#111';
      c.beginPath(); c.arc(X(0.1), X(-0.58), X(0.022), 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ff9a1f';
      c.beginPath(); c.moveTo(X(0.17), X(-0.56)); c.lineTo(X(0.3), X(-0.52)); c.lineTo(X(0.17), X(-0.49)); c.fill();
    } else {
      const dog = kind === 'dog';
      const body = dog ? '#f6efe6' : '#ece4d2', patch = dog ? '#9b5a2a' : '#b89b74';
      const legSwing = dazed ? 0 : Math.sin(ph) * 0.12;
      c.strokeStyle = shade(body.length === 7 ? body : '#ece4d2', -0.25); c.lineWidth = X(0.07);
      for (const [lx, sg] of [[-0.25, 1], [-0.17, -1], [0.22, -1], [0.3, 1]]) {
        c.beginPath(); c.moveTo(X(lx), X(-0.45)); c.lineTo(X(lx + legSwing * sg), X(-0.02)); c.stroke();
      }
      c.fillStyle = body;
      c.beginPath(); c.ellipse(0, X(-0.52), X(dog ? 0.42 : 0.36), X(0.2), 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = patch;
      c.beginPath(); c.ellipse(X(-0.1), X(-0.58), X(0.18), X(0.12), 0, 0, Math.PI * 2); c.fill();
      // cola
      c.strokeStyle = dog ? patch : body; c.lineWidth = X(0.06);
      c.beginPath(); c.moveTo(X(-0.38), X(-0.58)); c.quadraticCurveTo(X(-0.52), X(-0.7 + Math.sin(ph * 2) * 0.05), X(-0.5), X(-0.82)); c.stroke();
      // cabeza
      const hx = dog ? 0.45 : 0.4, hy = dog ? -0.72 : -0.8;
      c.fillStyle = dog ? patch : body;
      c.beginPath(); c.arc(X(hx), X(hy), X(dog ? 0.16 : 0.12), 0, Math.PI * 2); c.fill();
      if (dog) {
        c.fillStyle = '#fff'; c.beginPath(); c.ellipse(X(hx + 0.1), X(hy + 0.05), X(0.09), X(0.07), 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#5a3416'; c.beginPath(); c.ellipse(X(hx - 0.1), X(hy + 0.04), X(0.05), X(0.11), 0.3, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#111'; c.beginPath(); c.arc(X(hx + 0.18), X(hy + 0.03), X(0.025), 0, Math.PI * 2); c.fill();
        // barrilito
        c.fillStyle = '#a5672f'; rrect(c, X(hx - 0.15), X(hy + 0.2), X(0.16), X(0.11), X(0.03)); c.fill();
        c.fillStyle = '#5a3416'; c.fillRect(X(hx - 0.12), X(hy + 0.2), X(0.02), X(0.11)); c.fillRect(X(hx - 0.04), X(hy + 0.2), X(0.02), X(0.11));
      } else {
        c.strokeStyle = '#7a5a3a'; c.lineWidth = X(0.035);
        c.beginPath(); c.arc(X(hx - 0.06), X(hy - 0.1), X(0.09), Math.PI * 1.1, Math.PI * 1.9); c.stroke();
        c.fillStyle = '#d8ccb4'; c.beginPath(); c.moveTo(X(hx + 0.04), X(hy + 0.1)); c.lineTo(X(hx + 0.08), X(hy + 0.22)); c.lineTo(X(hx + 0.11), X(hy + 0.09)); c.fill();
        c.fillStyle = '#111'; c.beginPath(); c.arc(X(hx + 0.12), X(hy + 0.06), X(0.02), 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = '#111'; c.beginPath(); c.arc(X(hx + 0.04), X(hy - 0.03), X(0.022), 0, Math.PI * 2); c.fill();
    }
    c.restore();
    if (dazed) dizzy(c, sx, sy - X(kind === 'penguin' ? 0.85 : 1.05), X(1.6), time);
  }

  function drawSnowman(c, sx, sy, k, broken) {
    const X = v => v * k;
    c.save(); c.translate(sx, sy);
    c.fillStyle = 'rgba(60,80,140,.2)';
    c.beginPath(); c.ellipse(0, 0, X(0.55), X(0.08), 0, 0, Math.PI * 2); c.fill();
    const ball = (y, r) => {
      const g = c.createRadialGradient(X(-r * 0.3), X(y - r * 0.3), X(r * 0.1), 0, X(y), X(r));
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#cbd8ee');
      c.fillStyle = g; c.beginPath(); c.arc(0, X(y), X(r), 0, Math.PI * 2); c.fill();
    };
    if (broken) {
      ball(-0.12, 0.3);
      c.fillStyle = '#ffffff'; c.beginPath(); c.arc(X(0.28), X(-0.06), X(0.12), 0, Math.PI * 2); c.fill();
      c.restore(); return;
    }
    c.strokeStyle = '#5b3a24'; c.lineWidth = X(0.035);
    c.beginPath(); c.moveTo(X(-0.25), X(-0.95)); c.lineTo(X(-0.62), X(-1.2)); c.moveTo(X(0.25), X(-0.95)); c.lineTo(X(0.6), X(-1.18)); c.stroke();
    ball(-0.42, 0.42); ball(-1.0, 0.31); ball(-1.45, 0.22);
    c.fillStyle = '#e8364a'; c.fillRect(X(-0.22), X(-1.28), X(0.44), X(0.08)); c.fillRect(X(0.08), X(-1.28), X(0.08), X(0.25));
    c.fillStyle = '#111';
    for (const y of [-1.05, -0.92, -0.55]) { c.beginPath(); c.arc(0, X(y), X(0.03), 0, Math.PI * 2); c.fill(); }
    c.beginPath(); c.arc(X(-0.07), X(-1.5), X(0.025), 0, Math.PI * 2); c.arc(X(0.07), X(-1.5), X(0.025), 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ff8a1f'; c.beginPath(); c.moveTo(0, X(-1.46)); c.lineTo(X(0.2), X(-1.42)); c.lineTo(0, X(-1.4)); c.fill();
    c.fillStyle = '#1b1b24'; c.fillRect(X(-0.2), X(-1.66), X(0.4), X(0.05)); c.fillRect(X(-0.13), X(-1.92), X(0.26), X(0.27));
    c.restore();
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

  const MOVING = new Set(['ski', 'jump', 'wobble', 'cooldown', 'celebrate', 'snowball', 'swept', 'forest']);
  const FALLEN = new Set(['down', 'out', 'stuck', 'getup', 'unstuck']);
  const CRASHED = new Set(['fall', 'down', 'getup', 'dive', 'stuck', 'unstuck', 'burst', 'swept', 'snowball']);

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
      this.scripts = null; this.extras = {};
      this.t = 0; this.time = 0; this.cd = 0; this.ts = 1;
      this.winner = null; this.winnerCrossed = false;
      this.lastSeg = []; this.timers = [];
      this.parts = []; this.flakes = []; this.debris = []; this.fx = [];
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
      let ride = prev && prev.ride;
      if (!ride) { const r = Math.random(); ride = r < 0.12 ? pick(['sled', 'tray', 'mattress']) : r < 0.55 ? 'board' : 'ski'; }
      const wavy = ride !== 'ski';
      return {
        id: p.id, name: p.name, color: p.color, ride, seated: SEATED.has(ride),
        initials: util.initials(p.name),
        skin: SKINS[h % SKINS.length], pants: PANTS[(h >>> 4) % PANTS.length], hair: HAIRS[(h >>> 12) % HAIRS.length],
        helmet: (h >>> 9) % 3 ? '#ffffff' : '#2a2a3a',
        gear: prev ? prev.gear : GEAR[util.rand(GEAR.length)],
        amp: prev ? prev.amp : (wavy ? rnd(1.2, 1.7) : rnd(0.8, 1.2)),
        freq: prev ? prev.freq : (2 * Math.PI) / (wavy ? rnd(22, 30) : rnd(14, 20)),
        phase: prev ? prev.phase : Math.random() * Math.PI * 2,
        party: prev ? prev.party : pick(['arms', 'dance', 'backflip', 'throw']),
        seed: h % 100,
      };
    }
    setupLanes() {
      this.lanes = shuffle(Store.pool().map(p => this.racerFor(p)));
      this.scripts = null; this.extras = {};
      this.layout();
    }
    syncLanes() {
      const pool = Store.pool(), ids = new Set(pool.map(p => p.id));
      const lanes = this.lanes.filter(l => ids.has(l.id));
      for (const p of pool) if (!lanes.some(l => l.id === p.id)) lanes.splice(util.rand(lanes.length + 1), 0, this.racerFor(p));
      this.lanes = lanes.map(l => this.racerFor(Store.get(l.id), l));
    }
    layout() {
      const n = Math.max(1, this.lanes.length);
      this.CW = Math.max(5, n * 0.8 + 1.6);
      this.spread = n === 1 ? 0 : this.CW - 1.3;
      this.lanes.forEach((l, i) => { l.base = n === 1 ? 0 : -this.spread + (2 * this.spread * i) / (n - 1); });
      this.fx = this.lanes.map(() => ({ bubble: null, until: 0, from: 0, wave: -9, lost: false, noPoles: false }));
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

    racerState(i, t) {
      const l = this.lanes[i], sc = this.scripts && this.scripts[i];
      const st = { type: 'ready', z: 0, x: l.base, h: 0, lean: 0, rot: 0, dir: 1, p: 0, bury: 0, carve: 0, labelH: l.seated ? 1.2 : 1.85 };
      if (!sc || t <= 0) return st;
      const { seg, p } = segAt(sc, t);
      st.type = seg.type; st.p = p; st.dir = seg.dir || 1; st.seg = seg;
      const pp = seg.first ? 0.25 * p * p + 0.75 * p : seg.type === 'fall' ? easeOut(p) : p;
      st.z = seg.x0 + (seg.x1 - seg.x0) * pp;
      st.x = this.lateral(l, st.z);
      if (seg.follow != null) st.x = this.lateral(this.lanes[seg.follow], st.z) + (seg.dx || 0);
      if (seg.blend) {
        const b = seg.blend, from = this.lateral(this.lanes[b.follow], st.z) + b.dx;
        st.x = lerp(from, st.x, ss((st.z - b.z0) / 10));
      }
      st.h = elev(st.z);
      st.carve = Math.sin(st.z * l.freq + l.phase) * ss(st.z / 25);
      st.carrot = sc.carrotAt != null && t >= sc.carrotAt;
      st.snowy = sc.snowyAt != null && t >= sc.snowyAt;
      const lieH = 0.85;
      switch (seg.type) {
        case 'ski': {
          st.lean = -st.carve * (l.ride === 'board' ? 0.4 : l.seated ? 0.15 : 0.3);
          if (sc.dodge) {
            const u = (t - sc.dodge.tc) / 0.6;
            if (Math.abs(u) < 1) { const k = 1 - u * u; st.x += sc.dodge.side * 1.5 * k; st.lean = -sc.dodge.side * 0.45 * k; st.flail = true; }
          }
          break;
        }
        case 'jump': st.h = Math.max(st.h, Math.sin(Math.PI * p) * 1.0 + (1 - p) * BUMP_H); st.lean = Math.sin(p * Math.PI) * (l.ride === 'board' ? 0.25 : 0.08) * (l.phase > 3 ? 1 : -1); break;
        case 'wobble': st.h += Math.abs(Math.sin(Math.PI * p)) * 0.35; st.lean = Math.sin(p * Math.PI * 5) * 0.4; break;
        case 'fall': st.rot = st.dir * (Math.PI / 2 + Math.PI * 2) * easeOut(p); st.h += Math.abs(Math.sin(p * Math.PI * 2.5)) * 0.7 * (1 - p); st.labelH = 1.2; break;
        case 'down': st.rot = st.dir * Math.PI / 2; st.labelH = lieH; break;
        case 'getup': st.rot = st.dir * (Math.PI / 2) * (1 - easeOut(p)); st.labelH = lerp(lieH, 1.85, p); break;
        case 'out':
          if (seg.pose === 'dive') { st.rot = st.dir * Math.PI; st.bury = 1; st.labelH = 1.15; }
          else { st.rot = st.dir * Math.PI / 2; st.labelH = lieH; }
          break;
        case 'dive': st.rot = st.dir * Math.PI * easeOut(p); st.h += Math.sin(Math.PI * p) * 0.7; st.bury = ss((p - 0.55) / 0.45); st.labelH = 1.5; break;
        case 'stuck': st.rot = st.dir * Math.PI; st.bury = 1; st.labelH = 1.15; break;
        case 'unstuck': st.rot = st.dir * Math.PI * (1 + easeOut(p)); st.bury = 1 - ss(p * 2.5); st.h += Math.sin(Math.PI * p) * 0.5; st.labelH = 1.6; break;
        case 'snowball': {
          const R = ballR(seg, t);
          st.ball = { R, roll: (st.z - seg.x0) / 0.9, victims: (seg.victims || []).filter(v => t >= v.t).map(v => v.j), alpha: 1, grow: 1 };
          st.hidden = true; st.labelH = 2 * R + 0.35;
          break;
        }
        case 'swept': {
          const b = seg.ball, R = ballR(b, t);
          const n = Math.max(0, (b.victims || []).findIndex(v => v.j === i));
          st.hidden = true; st.labelH = 2 * R + 0.35 - 0.45 * (n + 1); st.labelDX = (n % 2 ? -1 : 1) * (1.1 + 0.6 * Math.floor(n / 2)) * R / 1.35;
          break;
        }
        case 'burst':
          st.rot = st.dir * Math.PI / 2; st.labelH = lieH; st.fade = p;
          if (seg.follow == null) {
            const prev = sc.segs[sc.segs.indexOf(seg) - 1];
            st.ball = { R: ballR(prev, prev.t1), roll: (seg.x0 - prev.x0) / 0.9, victims: (prev.victims || []).map(v => v.j), alpha: 1 - p, grow: 1 + 0.5 * p };
          }
          break;
        case 'forest': {
          const off = seg.side * (this.CW + 3.5);
          const k = Math.pow(Math.sin(Math.PI * p), 0.6);
          st.x = lerp(st.x, off, k);
          st.lean = seg.side * 0.35 * Math.cos(Math.PI * p);
          st.flail = p > 0.3 && p < 0.75;
          break;
        }
        case 'cooldown': case 'celebrate': {
          const q = seg.type === 'cooldown' ? easeOut(p) : 1;
          const x0 = this.lateral(l, META);
          const rank = (this.finishRank && this.finishRank[i]) || 1, sg = rank % 2 ? 1 : -1, row = Math.floor((rank - 1) / 2);
          st.z = META + q * this.L1 * (0.38 - 0.07 * Math.min(row, 3));
          st.x = x0 + (sg * (this.spread * 0.6 + 2.1) * (0.3 + 0.17 * Math.min(row, 3)) - x0) * q;
          st.lean = seg.type === 'cooldown' ? -sg * 0.45 * Math.sin(Math.PI * p) : 0;
          if (seg.type === 'celebrate') {
            const since = t - seg.t0;
            st.h = Math.abs(Math.sin(this.time * 7 + l.seed)) * 0.2;
            if (l.party === 'backflip' && !l.seated && since < 1) { st.h = Math.sin(Math.PI * since) * 1.3; st.rot = -sg * Math.PI * 2 * ss(since); }
            if (l.party === 'dance') { st.lean = Math.sin(this.time * 7) * 0.22; st.dance = true; }
          }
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
      const race = makeRace(this.lanes.length, idx, (i, z) => this.lateral(this.lanes[i], z));
      this.scripts = race.scripts; this.extras = race.extras;
      this.closeFinish = race.margin < 1.0;
      this.finishRank = [];
      this.scripts.map((s, i) => [s.finish, i]).sort((a, b) => a[0] - b[0]).forEach(([, i], k) => { this.finishRank[i] = k + 1; });
      this.lastSeg = this.lanes.map(() => -1);
      this.prevZ = this.lanes.map(() => 0);
      this.fx = this.lanes.map(() => ({ bubble: null, until: 0, from: 0, wave: -9, lost: false, noPoles: false }));
      this.t = 0; this.cd = 0; this.ts = 1; this.slowmoShown = false;
      this.winnerCrossed = false;
      this.parts = []; this.debris = []; this.splat = null; this.shakeUntil = 0; this.lensDone = false;
      this.leader = -1; this.lastMock = 0;
      this.camZ = this.L0; this.camX = 0; this.camV = 0;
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
      this.later(() => this.showReveal(), 2000);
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
      this.splat = null; this.debris = [];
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
        ready: ['⛷️  ¡Largar la bajada!', `${pool.length} en la cima · ¡cuidado con los saltos, los animales y los pinos!`],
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

    lead() { return this.L0 + (this.L1 - this.L0) * ss((this.leadZ ?? 0) / 60); }
    get camH() { return (this.H * 0.84 - this.horY) * this.lead() / this.F; }

    proj(x, z, h) {
      const d = this.camZ - z;
      if (d < 0.5) return null;
      const k = this.F / d;
      return { x: this.W / 2 + (x - this.camX) * k, y: this.horY + (this._camH - h) * k, k, d };
    }

    animalX(a, t) {
      const va = a.kind === 'penguin' ? 1.7 : 2.6;
      if (t < a.tc) return a.x + a.dir * va * (t - a.tc);
      if (a.crash) return t < a.tc + 1.8 ? a.x + a.dir * 0.4 : a.x + a.dir * (0.4 + va * (t - a.tc - 1.8));
      return a.x + a.dir * va * (t - a.tc);
    }

    /* ---------- Bucle ---------- */
    frame(now) {
      const raw = Math.max(0, Math.min(0.05, (now - this.last) / 1000));
      this.last = now;

      // cámara lenta en el último salto si el final viene reñido
      let target = 1;
      if (this.state === 'racing' && !this.winnerCrossed && this.closeFinish && this.winner) {
        const wi = this.lanes.indexOf(this.winner);
        const ws = wi >= 0 && this.states && this.states[wi];
        const lb = BUMPS[BUMPS.length - 1];
        if (ws && ws.z > lb - 5 && ws.z < lb + JUMP + 2) target = 0.3;
      }
      this.ts += (target - this.ts) * Math.min(1, raw * 6);
      if (target < 1 && !this.slowmoShown) { this.slowmoShown = true; Sound.tone(420, 0.9, { type: 'sawtooth', vol: 0.04, slide: 90 }); }
      const dt = raw * this.ts;
      this.time += dt;

      if (this.state === 'countdown') {
        this.cd += raw;
        const n = Math.floor(this.cd / 0.8);
        if (n >= this.beeps && this.beeps < 3) { this.beeps++; Sound.tone(660, 0.18, { type: 'square', vol: 0.06 }); }
        if (this.cd >= COUNTDOWN) { this.state = 'racing'; this.t = 0; Sound.bang(); Sound.cheer(9, 0.05); this.updateUI(); }
      } else if (this.state === 'racing' || this.state === 'finished' || this.state === 'reveal') {
        this.t += dt;
        const wi = this.lanes.indexOf(this.winner);
        if (this.state === 'racing' && !this.winnerCrossed && wi >= 0 && this.t >= this.scripts[wi].finish) this.onWinnerCross();
      }

      const tt = this.state === 'ready' || this.state === 'countdown' ? 0 : this.t;
      this.states = this.lanes.map((_, i) => this.racerState(i, tt));

      if (tt > 0) {
        let lz = -Infinity, lx = 0, li = -1;
        this.states.forEach((s, i) => { if (MOVING.has(s.type) && s.z > lz) { lz = s.z; lx = s.x; li = i; } });
        if (lz === -Infinity) for (const s of this.states) if (s.z > lz) { lz = s.z; lx = s.x; }
        this.leadZ = Math.max(this.leadZ ?? 0, lz);
        const prevCam = this.camZ;
        this.camZ = Math.max(this.camZ, Math.min(lz + this.lead(), META + this.L1 * 1.5));
        if (dt > 0) this.camV += ((this.camZ - prevCam) / dt - this.camV) * Math.min(1, dt * 5);
        this.camX += (lx * 0.3 - this.camX) * Math.min(1, dt * 1.5);
        this._camH = this.camH;
        this.events(dt, li);
      } else {
        this.leadZ = 0; this.camZ = this.L0; this.camX = 0;
      }
      this._camH = this.camH;
      this.stepParticles(dt, raw);
      this.draw();
    }

    say(i, text, dur = 1.6, force = false) {
      const f = this.fx[i];
      if (!f) return;
      const busy = this.fx.filter(b => b.bubble && this.time < b.until).length;
      if (!force && (busy >= 3 || (f.bubble && this.time < f.until))) return;
      f.bubble = text; f.until = this.time + dur; f.from = this.time;
    }
    near(st, d = 45) { return this.camZ - st.z < d; }

    events(dt, leaderIdx) {
      const ex = this.extras || {};
      this.states.forEach((st, i) => {
        const sc = this.scripts[i], l = this.lanes[i], f = this.fx[i];
        const { i: si, seg } = segAt(sc, this.t);
        if (si !== this.lastSeg[i]) {
          const prev = this.lastSeg[i] >= 0 ? sc.segs[this.lastSeg[i]].type : null;
          this.lastSeg[i] = si;
          const near = this.near(st);
          switch (st.type) {
            case 'jump':
              if (this.time - this.lastWhoosh > 0.15) { this.lastWhoosh = this.time; Sound.whoosh(); }
              if (near && Math.random() < 0.4) this.say(i, pick(LINES.jump), 1.2);
              break;
            case 'wobble': if (near && Math.random() < 0.7) this.say(i, pick(LINES.wobble), 1.3); break;
            case 'fall':
              Sound.noise(0.3, { ftype: 'lowpass', freq: 700, vol: 0.25 }); this.later(() => Sound.thud(), 220);
              this.puff(st, 26, 1.4); this.loseGear(i, st);
              this.say(i, pick(seg.cause ? LINES[seg.cause] : LINES.fall), 1.8, true);
              break;
            case 'dive':
              Sound.noise(0.25, { ftype: 'lowpass', freq: 900, vol: 0.2 }); this.later(() => Sound.thud(), 300);
              this.loseGear(i, st);
              this.later(() => this.puff(this.states[i], 30, 1.2), 350);
              break;
            case 'stuck': this.say(i, pick(LINES.dive), 1.8, true); break;
            case 'unstuck': this.puff(st, 14, 0.8); Sound.pop(); break;
            case 'snowball':
              Sound.noise(1.2, { ftype: 'lowpass', freq: 260, q: 0.6, vol: 0.4 });
              this.puff(st, 20, 1.2); this.loseGear(i, st, true);
              this.say(i, pick(LINES.ball), 1.6, true);
              break;
            case 'swept': Sound.thud(); this.say(i, pick(LINES.swept), 1.6, true); break;
            case 'burst': if (seg.follow == null) { Sound.thud(); Sound.noise(0.5, { ftype: 'lowpass', freq: 1500, vol: 0.35 }); this.puff({ ...st, h: 1 }, 60, 2.2); } break;
            case 'forest': this.say(i, pick(LINES.forestIn), 1.4, true); this.later(() => Sound.noise(0.5, { freq: 3500, q: 0.5, vol: 0.12 }), 300); break;
            case 'cooldown': Sound.noise(0.6, { freq: 2600, q: 0.8, vol: 0.12 }); break;
            case 'celebrate':
              if (l === this.winner) this.say(i, pick(LINES.win), 2.5, true);
              if (l.party === 'throw' && !l.seated) this.throwUp(i, st);
              break;
          }
          if (prev === 'forest') { this.say(i, pick(LINES.forestOut), 1.8, true); this.puff(st, 16, 0.9); }
          if (prev === 'jump' || prev === 'wobble') { Sound.noise(0.12, { ftype: 'lowpass', freq: 1200, vol: 0.12 }); this.puff(st, 12, 0.8); }
          if (st.type === 'ski') f.lost = false;
        }

        // los de trineo / bandeja / colchón van felices
        if (l.seated && st.type === 'ski' && this.near(st, 35) && Math.random() < dt * 0.35) this.say(i, pick(LINES.ride), 1.4);

        // burla al pasar a uno que está tirado
        if (st.type === 'ski' && this.near(st, 50)) {
          this.states.forEach((o, j) => {
            if (j === i || !FALLEN.has(o.type)) return;
            if (this.prevZ[i] < o.z && st.z >= o.z && Math.abs(st.x - o.x) < 5 && this.time - this.lastMock > 0.8 && Math.random() < 0.75) {
              this.lastMock = this.time; f.wave = this.time;
              this.say(i, pick(LINES.mock), 1.4);
            }
          });
        }

        // nieve al carvear / frenar
        if (this.camZ - st.z <= 70 && !st.hidden) {
          let rate = 0;
          if (st.type === 'ski') rate = 18 * Math.abs(st.carve) * (l.ride === 'board' ? 1.6 : 1);
          if (st.type === 'cooldown') rate = 60 * (1 - st.p);
          if (st.type === 'fall') rate = 40;
          if (st.type === 'forest') rate = 30;
          const count = Math.floor(rate * dt + Math.random());
          for (let k = 0; k < count; k++) {
            const out = st.type === 'cooldown' ? -Math.sign(st.lean || 1) : Math.sign(st.carve || 1);
            this.parts.push({ x: st.x + rnd(-0.2, 0.2), z: st.z + rnd(-0.2, 0.3), h: 0.05, vx: out * rnd(1, 3.5), vz: rnd(6, 14), vh: rnd(1, 3), life: rnd(0.35, 0.7), r: rnd(0.04, 0.09) });
          }
        }
        if (st.ball) {
          const count = Math.floor(40 * dt + Math.random());
          for (let k = 0; k < count; k++) this.parts.push({ x: st.x + rnd(-st.ball.R, st.ball.R), z: st.z, h: 0.1, vx: rnd(-2, 2), vz: rnd(8, 16), vh: rnd(1, 3), life: rnd(0.3, 0.6), r: rnd(0.06, 0.12) });
        }
      });

      // el nuevo puntero se despide
      if (leaderIdx >= 0 && leaderIdx !== this.leader) {
        if (this.leader >= 0 && this.t > 2 && Math.random() < 0.5 && this.states[leaderIdx].type === 'ski') this.say(leaderIdx, '¡nos vemos abajo!', 1.5);
        this.leader = leaderIdx;
      }
      this.prevZ = this.states.map(s => s.z);

      // animal y muñeco de nieve
      for (const a of ex.animals || []) {
        if (a.hit || this.t < a.tc) continue;
        a.hit = true;
        const st = this.states[a.i];
        if (a.kind === 'penguin') { Sound.tone(1100, 0.08, { type: 'square', vol: 0.05, slide: 1500 }); Sound.tone(1300, 0.1, { type: 'square', vol: 0.05, slide: 900, when: 0.1 }); }
        else if (a.kind === 'goat') [0, 0.08, 0.16, 0.24].forEach((w, k) => Sound.tone(k % 2 ? 360 : 400, 0.1, { type: 'sawtooth', vol: 0.05, when: w }));
        else { Sound.tone(240, 0.12, { type: 'square', vol: 0.07, slide: 120 }); Sound.tone(240, 0.12, { type: 'square', vol: 0.07, slide: 120, when: 0.18 }); }
        if (!a.crash && this.near(st, 60)) this.say(a.i, pick(LINES.dodge), 1.3, true);
        if (a.crash) this.puff({ x: a.x, z: a.z, h: 0.3 }, 20, 1);
      }
      for (const sm of ex.snowmen || []) {
        if (sm.hit || this.t < sm.tc) continue;
        sm.hit = true;
        Sound.thud();
        this.puff({ x: sm.x, z: sm.z, h: 0.8 }, 50, 1.8);
        const base = { x: sm.x, z: sm.z, life: 2.6 };
        this.debris.push(
          { ...base, kind: 'sball', h: 1.45, vx: rnd(-3, 3), vz: rnd(4, 9), vh: rnd(3, 5), rot: 0, vr: rnd(-6, 6) },
          { ...base, kind: 'tophat', h: 1.8, vx: rnd(-2, 2), vz: rnd(3, 7), vh: rnd(5, 7), rot: 0, vr: rnd(-10, 10) },
          { ...base, kind: 'stick', h: 1.0, vx: rnd(-4, -1), vz: rnd(2, 6), vh: rnd(3, 5), rot: 0, vr: rnd(-12, 12) },
          { ...base, kind: 'stick', h: 1.0, vx: rnd(1, 4), vz: rnd(2, 6), vh: rnd(3, 5), rot: 0, vr: rnd(-12, 12) },
        );
      }
    }

    loseGear(i, st, all = false) {
      const l = this.lanes[i], f = this.fx[i];
      if (!all && Math.random() < 0.3) return;
      f.lost = true;
      const kinds = l.ride === 'ski' ? ['ski', 'ski', 'pole', 'pole'] : l.ride === 'board' ? ['hat'] : [l.ride];
      if (l.ride === 'board') f.noHat = true;
      const nearCam = this.camZ - st.z < 32;
      let aimed = !this.lensDone && nearCam && Math.random() < 0.55;
      let close = nearCam && Math.random() < 0.6;
      for (const kind of kinds) {
        const d = { kind, x: st.x, z: st.z, h: st.h + 0.6, vx: rnd(-3, 3), vz: rnd(4, 12), vh: rnd(3, 6), rot: rnd(0, 6), vr: rnd(-14, 14), life: 2.4, color: kind === 'hat' ? l.color : l.gear };
        if (aimed || close) {
          const T = 0.6, tz = this.camZ + this.camV * T;
          const tx = this.camX + (aimed ? rnd(-0.2, 0.2) : sign() * rnd(1.1, 1.6));
          const th = this._camH + (aimed ? 0 : rnd(-0.8, -0.3));
          d.vz = (tz - d.z) / T; d.vx = (tx - d.x) / T; d.vh = (th - d.h + 4.5 * T * T) / T;
          d.lens = aimed; aimed = false; close = false;
          if (d.lens) { this.lensDone = true; if (Math.random() < 0.5) d.kind = 'clump'; }
        }
        this.debris.push(d);
      }
    }
    throwUp(i, st) {
      const l = this.lanes[i];
      this.fx[i].noPoles = true;
      const kinds = l.ride === 'ski' ? ['pole', 'pole'] : ['hat'];
      if (l.ride !== 'ski') this.fx[i].noHat = true;
      for (const kind of kinds) this.debris.push({ kind, x: st.x, z: st.z, h: 1.6, vx: rnd(-1.5, 1.5), vz: rnd(-1, 1), vh: rnd(6, 8), rot: 0, vr: rnd(-12, 12), life: 3, color: l.color });
    }
    puff(st, n, k) {
      for (let j = 0; j < n; j++) {
        const a = Math.random() * Math.PI * 2;
        this.parts.push({ x: st.x + rnd(-0.3, 0.3), z: st.z, h: (st.h || 0) + 0.1, vx: Math.cos(a) * rnd(1, 3) * k, vz: rnd(2, 10) * k, vh: rnd(1.5, 4) * k, life: rnd(0.5, 0.9), r: rnd(0.06, 0.13) });
      }
    }
    stepParticles(dt, raw) {
      for (const p of this.parts) {
        p.life -= dt; p.x += p.vx * dt; p.z += p.vz * dt; p.h += p.vh * dt; p.vh -= 9 * dt;
        if (p.h < 0) { p.h = 0; p.vh = 0; p.vx *= 0.8; }
      }
      this.parts = this.parts.filter(p => p.life > 0);
      if (this.parts.length > 900) this.parts.splice(0, this.parts.length - 900);
      for (const d of this.debris) {
        d.life -= dt; d.x += d.vx * dt; d.z += d.vz * dt; d.h += d.vh * dt; d.vh -= 9 * dt; d.rot += d.vr * dt;
        if (d.h < 0.05 && !d.lens) { d.h = 0.05; d.vh = Math.abs(d.vh) > 3 ? -d.vh * 0.3 : 0; d.vx *= 0.8; d.vz *= 0.8; d.vr *= 0.7; }
        if (d.lens && this.camZ - d.z < 0.9) { d.life = 0; this.hitLens(); }
      }
      this.debris = this.debris.filter(d => d.life > 0 && this.camZ - d.z > 0.45);
      const speed = this.state === 'racing' || this.state === 'finished' ? 1 : 0.35;
      for (const f of this.flakes) {
        f.y += f.v * raw * (0.6 + speed * 0.6); f.x += Math.sin(this.time * 1.3 + f.ph) * 12 * raw;
        if (f.y > this.H) { f.y = -4; f.x = Math.random() * this.W; }
      }
    }

    /** ¡Plaf! Algo le pegó a la cámara. */
    hitLens() {
      Sound.thud(); Sound.noise(0.25, { ftype: 'lowpass', freq: 1200, vol: 0.4 });
      this.shakeUntil = this.time + 0.45;
      const cx = this.W * rnd(0.38, 0.62), cy = this.H * rnd(0.35, 0.55), R = Math.min(this.W, this.H) * 0.1;
      const spikes = Array.from({ length: 16 }, (_, k) => ({ a: (k / 16) * Math.PI * 2 + rnd(-0.15, 0.15), len: rnd(1.3, 2.1), w: rnd(0.12, 0.22) }));
      const drops = Array.from({ length: 12 }, () => { const a = Math.random() * 6.28, r = rnd(1.8, 2.8) * R; return { x: Math.cos(a) * r, y: Math.sin(a) * r, r: rnd(0.05, 0.14) * R }; });
      const drips = Array.from({ length: 4 }, () => ({ x: rnd(-0.7, 0.7) * R, w: rnd(0.12, 0.2) * R, len: rnd(0.8, 1.8) * R }));
      this.splat = { t0: this.time, cx, cy, R, spikes, drops, drips };
    }

    /* ---------- Dibujo ---------- */
    draw() {
      if (!this.W || this.camZ == null) return;
      if (this._camH == null) this._camH = this.camH;
      const c = this.ctx, W = this.W, H = this.H, hor = this.horY;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      const shake = this.shakeUntil > this.time ? (this.shakeUntil - this.time) * 26 : 0;
      if (shake) c.translate(rnd(-shake, shake), rnd(-shake, shake));

      // cielo, sol y montañas
      const sky = c.createLinearGradient(0, 0, 0, hor);
      sky.addColorStop(0, '#3f7fd9'); sky.addColorStop(1, '#bcd9f5');
      c.fillStyle = sky; c.fillRect(-20, -20, W + 40, hor + 21);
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

      const snow = c.createLinearGradient(0, hor, 0, H);
      snow.addColorStop(0, '#dfe9f7'); snow.addColorStop(1, '#c9d8ee');
      c.fillStyle = snow; c.fillRect(-20, hor, W + 40, H - hor + 20);

      const FAR = 220;
      const zFar = this.camZ - FAR, zNear = this.camZ - 0.6;
      const CW = this.CW;
      const q = (x, z, h = 0) => this.proj(x, z, h);
      const pL0 = q(-CW, zFar), pR0 = q(CW, zFar), pL1 = q(-CW, zNear), pR1 = q(CW, zNear);
      const course = c.createLinearGradient(0, pL0.y, 0, H);
      course.addColorStop(0, '#eef4fc'); course.addColorStop(1, '#ffffff');
      c.fillStyle = course;
      c.beginPath(); c.moveTo(pL0.x, pL0.y); c.lineTo(pR0.x, pR0.y); c.lineTo(pR1.x, pR1.y); c.lineTo(pL1.x, pL1.y); c.fill();

      c.strokeStyle = 'rgba(120,150,200,.13)';
      c.lineWidth = 1;
      c.beginPath();
      for (let z = Math.floor(zNear / 2.5) * 2.5; z > zFar + 60; z -= 2.5) {
        const a = q(-CW, z), b = q(CW, z);
        if (a) { c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); }
      }
      c.stroke();

      for (const [z, col] of [[0, '#3d8bff'], [META, '#ff3d5f']]) {
        const a = q(-CW, z - 0.35), b = q(CW, z - 0.35), a2 = q(-CW, z + 0.35), b2 = q(CW, z + 0.35);
        if (!a || !a2) continue;
        c.fillStyle = col;
        c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.lineTo(b2.x, b2.y); c.lineTo(a2.x, a2.y); c.fill();
      }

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
      const t = this.state === 'ready' || this.state === 'countdown' ? 0 : this.t;
      const ex = this.extras || {};
      if (t > 0) for (const a of ex.animals || []) {
        const ax = this.animalX(a, t);
        const d = this.camZ - a.z;
        if (Math.abs(ax) < CW + 7 && d > 0.8 && d < FAR) items.push({ d: d + 0.3, f: () => {
          const p = this.proj(ax, a.z, elev(a.z));
          drawAnimal(c, a.kind, p.x, p.y, p.k, a.dir, this.time * (a.kind === 'penguin' ? 9 : 12), a.crash && t >= a.tc && t < a.tc + 1.8, this.time);
        } });
      }
      for (const sm of ex.snowmen || []) {
        const d = this.camZ - sm.z;
        if (d > 0.8 && d < FAR) items.push({ d: d + 0.3, f: () => {
          const p = this.proj(sm.x, sm.z, elev(sm.z));
          c.save(); c.globalAlpha = this.fog(d); drawSnowman(c, p.x, p.y, p.k, t >= sm.tc); c.restore();
        } });
      }
      for (const db of this.debris) {
        const d = this.camZ - db.z;
        if (d > 0.45 && d < FAR) items.push({ d, f: () => this.drawDebris(db) });
      }
      const racers = [];
      (this.states || []).forEach((st, i) => {
        const d = this.camZ - st.z;
        if (d > 0.8 && d < FAR) { const it = { d, i, st }; racers.push(it); items.push({ d, f: () => this.drawRacerAt(it) }); }
      });
      items.sort((a, b) => b.d - a.d);
      for (const it of items) it.f();

      c.fillStyle = '#ffffff';
      for (const p of this.parts) {
        const s = q(p.x, p.z, p.h);
        if (!s) continue;
        c.globalAlpha = clamp(p.life * 2, 0, 0.95);
        c.beginPath(); c.arc(s.x, s.y, clamp(p.r * s.k, 0.8, 9), 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;

      racers.sort((a, b) => b.d - a.d);
      const ranks = this.ranks();
      for (const it of racers) this.drawLabel(it, ranks.get(it.i));

      c.fillStyle = 'rgba(255,255,255,.8)';
      for (const f of this.flakes) { c.beginPath(); c.arc(f.x, f.y, f.r, 0, Math.PI * 2); c.fill(); }

      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.drawSplat();
      this.drawSlowmo();
      this.drawStandings(ranks);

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
      const c = this.ctx, l = this.lanes[i], f = this.fx[i] || {};
      const g = this.proj(st.x, st.z, elev(st.z));
      if (!g) return;
      const alpha = Math.max(0.35, this.fog(g.d)) * (st.type === 'out' ? 0.85 : 1);
      if (st.ball) {
        const b = st.ball, R = b.R * g.k;
        c.save(); c.fillStyle = 'rgba(60,80,140,.22)';
        c.beginPath(); c.ellipse(g.x, g.y, R * 0.9, R * 0.18, 0, 0, Math.PI * 2); c.fill(); c.restore();
        drawBall(c, g.x, g.y - R, R, b.roll, l, b.victims.map(j => this.lanes[j]), alpha * b.alpha, b.grow);
      }
      if (st.hidden) return;
      const p = this.proj(st.x, st.z, st.h);
      drawRacer(c, p.x, p.y, g.y, 1.7 * p.k, {
        type: st.type, lean: st.lean, rot: st.rot, dir: st.dir, time: this.time, seed: l.seed, bury: st.bury,
        alpha: alpha * (st.fade != null ? st.fade : 1),
        ride: l.ride, seated: l.seated, color: l.color, pants: l.pants, skin: l.skin, gear: l.gear, helmet: l.helmet, hair: l.hair,
        initials: l.initials, stuckGear: st.type === 'out' && !st.bury && st.seg && st.seg.follow == null,
        lost: (f.lost && CRASHED.has(st.type)) || (st.type === 'out' && !st.bury),
        noPoles: f.noPoles, noHat: f.noHat && st.type !== 'ski',
        flail: st.flail, dance: st.dance, wave: this.time - f.wave < 0.9,
        carrot: st.carrot, snowy: st.snowy,
      });
    }

    drawLabel({ i, st, d }, rank) {
      const c = this.ctx, l = this.lanes[i], f = this.fx[i] || {};
      const p = this.proj(st.x + (st.labelDX || 0), st.z, elev(st.z) + Math.max(0, st.h - elev(st.z)) + st.labelH);
      if (!p) return;
      const s = 1.7 * p.k;
      const y = p.y - 6;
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

      // globito
      if (f.bubble && this.time < f.until && d < 90) {
        const age = this.time - f.from, pop = Math.min(1, age / 0.15);
        const bfs = clamp(s * 0.15, 11, 17);
        c.font = `800 ${bfs}px Nunito, sans-serif`;
        const bw = c.measureText(f.bubble).width + bfs * 1.1, bh = bfs * 1.7;
        const bx = p.x + w * 0.15, by = y - h / 2 - 10 - bh / 2;
        c.globalAlpha = Math.max(0.6, this.fog(d)) * clamp((f.until - this.time) / 0.2, 0, 1);
        c.save(); c.translate(bx, by + bh / 2); c.scale(pop, pop); c.translate(-bx, -(by + bh / 2));
        rrect(c, bx - bw / 2, by - bh / 2, bw, bh, bh * 0.45);
        c.fillStyle = '#ffffff'; c.fill();
        c.strokeStyle = '#1a1a2e'; c.lineWidth = 2; c.stroke();
        c.beginPath(); c.moveTo(bx - bw * 0.25, by + bh / 2 - 1); c.lineTo(bx - bw * 0.32, by + bh / 2 + 8); c.lineTo(bx - bw * 0.1, by + bh / 2 - 1);
        c.fillStyle = '#ffffff'; c.fill(); c.stroke();
        c.fillRect(bx - bw * 0.25 + 1, by + bh / 2 - 3, bw * 0.15 - 2, 3);
        c.fillStyle = '#1a1a2e';
        c.fillText(f.bubble, bx, by + 1);
        c.restore();
      }
      c.restore();
    }

    drawDebris(d) {
      const c = this.ctx, p = this.proj(d.x, d.z, d.h);
      if (!p) return;
      const k = p.k;
      c.save();
      c.globalAlpha = clamp(d.life / 0.4, 0, 1) * Math.max(0.4, this.fog(p.d));
      c.translate(p.x, p.y); c.rotate(d.rot);
      c.lineCap = 'round';
      switch (d.kind) {
        case 'ski': rrect(c, -0.8 * k, -0.05 * k, 1.6 * k, 0.1 * k, 0.05 * k); c.fillStyle = d.color; c.fill(); c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 1; c.stroke(); break;
        case 'pole': c.strokeStyle = '#c9cfdc'; c.lineWidth = Math.max(1, 0.04 * k); c.beginPath(); c.moveTo(-0.55 * k, 0); c.lineTo(0.55 * k, 0); c.stroke(); break;
        case 'hat':
          c.fillStyle = d.color; c.beginPath(); c.arc(0, 0, 0.13 * k, Math.PI, 0); c.fill();
          c.fillStyle = '#fff'; c.beginPath(); c.arc(0, -0.15 * k, 0.05 * k, 0, Math.PI * 2); c.fill(); break;
        case 'clump': case 'sball':
          c.fillStyle = '#ffffff'; c.beginPath(); c.arc(0, 0, (d.kind === 'sball' ? 0.22 : 0.28) * k, 0, Math.PI * 2); c.fill();
          c.strokeStyle = 'rgba(140,165,205,.6)'; c.lineWidth = 1; c.stroke(); break;
        case 'tophat': c.fillStyle = '#1b1b24'; c.fillRect(-0.2 * k, 0, 0.4 * k, 0.05 * k); c.fillRect(-0.13 * k, -0.27 * k, 0.26 * k, 0.27 * k); break;
        case 'stick': c.strokeStyle = '#5b3a24'; c.lineWidth = Math.max(1, 0.035 * k); c.beginPath(); c.moveTo(-0.3 * k, 0); c.lineTo(0.3 * k, 0); c.moveTo(0.1 * k, 0); c.lineTo(0.2 * k, -0.1 * k); c.stroke(); break;
        default: drawVehicle(c, 1.7 * k, d.kind, d.color);
      }
      c.restore();
    }

    drawSplat() {
      const s = this.splat;
      if (!s) return;
      const age = this.time - s.t0;
      if (age > 1.9) { this.splat = null; return; }
      const c = this.ctx, R = s.R;
      const pop = Math.min(1, age / 0.08);
      const shape = () => {
        c.beginPath();
        c.arc(0, 0, R, 0, Math.PI * 2);
        for (const sp of s.spikes) {
          const ca = Math.cos(sp.a), sa = Math.sin(sp.a), px = -sa, py = ca;
          c.moveTo(ca * R * 0.8 + px * R * sp.w, sa * R * 0.8 + py * R * sp.w);
          c.lineTo(ca * R * sp.len, sa * R * sp.len);
          c.lineTo(ca * R * 0.8 - px * R * sp.w, sa * R * 0.8 - py * R * sp.w);
        }
        for (const d of s.drops) { c.moveTo(d.x + d.r, d.y); c.arc(d.x, d.y, d.r, 0, Math.PI * 2); }
        for (const dr of s.drips) {
          const len = dr.len * Math.min(1, age / 1.3);
          c.moveTo(dr.x - dr.w / 2, 0);
          c.rect(dr.x - dr.w / 2, 0, dr.w, R * 0.6 + len);
          c.moveTo(dr.x + dr.w * 0.7, R * 0.6 + len);
          c.arc(dr.x, R * 0.6 + len, dr.w * 0.7, 0, Math.PI * 2);
        }
      };
      c.save();
      c.globalAlpha = age < 1.3 ? 1 : 1 - (age - 1.3) / 0.6;
      c.translate(s.cx, s.cy + age * 12);
      c.scale(pop, pop);
      c.save(); c.translate(4, 6); shape(); c.fillStyle = 'rgba(60,80,130,.35)'; c.fill('nonzero'); c.restore();
      shape();
      const g = c.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.1, 0, 0, R * 2);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#f2f7ff'); g.addColorStop(1, '#cfdcf0');
      c.fillStyle = g; c.fill('nonzero');
      c.fillStyle = 'rgba(255,255,255,.95)';
      c.beginPath(); c.ellipse(-R * 0.35, -R * 0.4, R * 0.28, R * 0.14, -0.6, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(150,175,215,.5)';
      for (const [x, y, r] of [[0.2, 0.1, 0.18], [-0.25, 0.3, 0.12], [0.45, -0.3, 0.1]]) { c.beginPath(); c.arc(x * R, y * R, r * R, 0, Math.PI * 2); c.fill(); }
      c.restore();
    }

    drawSlowmo() {
      const k = 1 - this.ts;
      if (k < 0.05) return;
      const c = this.ctx, W = this.W, H = this.H;
      c.save();
      c.globalAlpha = k;
      const bar = H * 0.07 * k;
      c.fillStyle = '#000'; c.fillRect(0, 0, W, bar); c.fillRect(0, H - bar, W, bar);
      const g = c.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.9);
      g.addColorStop(0, 'rgba(30,40,90,0)'); g.addColorStop(1, 'rgba(30,40,90,.35)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      c.font = `700 ${clamp(H * 0.045, 14, 26)}px Fredoka, Nunito, sans-serif`;
      c.textAlign = 'right'; c.textBaseline = 'middle';
      const y = bar + clamp(H * 0.05, 18, 30);
      c.fillStyle = '#fff'; c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.4)';
      c.strokeText('CÁMARA LENTA', W - 18, y); c.fillText('CÁMARA LENTA', W - 18, y);
      if (Math.sin(this.time * 18) > 0) { c.fillStyle = '#ff3d5f'; c.beginPath(); c.arc(W - 30 - c.measureText('CÁMARA LENTA').width, y, 6, 0, Math.PI * 2); c.fill(); }
      c.restore();
    }

    drawStandings(ranks) {
      const c = this.ctx, n = this.lanes.length;
      if (!n) return;
      const racing = this.scripts && this.state !== 'ready' && this.state !== 'countdown';
      const order = this.lanes.map((_, i) => i);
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
        let tag = '';
        if (racing && st) {
          if (st.type === 'snowball' || st.type === 'swept') tag = ' ⛄';
          else if (st.type === 'forest') tag = ' 🌲';
          else if (CRASHED.has(st.type)) tag = ' 💥';
        }
        const icon = RIDE_ICON[l.ride] + tag;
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
      c.fillStyle = '#ffffff';
      c.beginPath(); c.moveTo(uL.x, uL.y); c.lineTo(uR.x, uR.y); c.lineTo(cR.x, cR.y); c.lineTo(cL.x, cL.y); c.fill();
      const g = c.createLinearGradient(0, cL.y, 0, dL.y);
      g.addColorStop(0, '#b4c8e8'); g.addColorStop(1, '#e8f0fb');
      c.fillStyle = g;
      c.beginPath(); c.moveTo(cL.x, cL.y); c.lineTo(cR.x, cR.y); c.lineTo(dR.x, dR.y); c.lineTo(dL.x, dL.y); c.fill();
      c.strokeStyle = 'rgba(255,255,255,.95)'; c.lineWidth = Math.max(1, cL.k * 0.06);
      c.beginPath(); c.moveTo(cL.x, cL.y); c.lineTo(cR.x, cR.y); c.stroke();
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

  window.Selector.skiSim = { makeScript, makeRace, current: () => inst };
})();
