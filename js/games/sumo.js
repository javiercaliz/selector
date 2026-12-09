/* Minijuego: Sumo inflable.
   Todos con trajes inflables en un ring. Se empujan, rebotan, alguno se pincha y sale volando
   desinflándose, otro hace de torero… El último que queda en el ring presenta.
   Justicia: el ganador se sortea ANTES de la pelea (azar criptográfico, uniforme) junto con el orden
   en que salen los demás. En el ring, el borde frena a todos los que no tienen que salir todavía:
   se tambalean, revolean los brazos… pero no se caen. Así nadie sale antes de tiempo y el ganador
   nunca sale. */
(() => {
  'use strict';
  const { Store, Sound, Confetti, Games, util } = window.Selector;

  const R = 9;            // radio del ring
  const TILT = 0.5;       // cuánto se achata el piso visto en perspectiva
  const FLOOR = -0.7;     // el piso alrededor del ring (el ring está elevado)
  const G = 24;           // gravedad
  const T_FIRST = 3.1;    // primera eliminación

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const smooth = p => p * p * (3 - 2 * p);
  const len = (x, z) => Math.hypot(x, z);
  function shuffleR(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = util.rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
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
  function rrect(c, x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); }
  function star(c, x, y, r, color) {
    c.fillStyle = color; c.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    c.closePath(); c.fill();
  }

  const SKINS = ['#f6d3b3', '#e8b68f', '#c98e62', '#a8693f', '#7a4a2a', '#f1c6a4'];
  const HAIRS = ['#2b1a12', '#4a2c17', '#8a5a2b', '#d9a441', '#1b1b1b', '#b5462e', '#6b6b6b'];
  const HOW = { push: '🚀', bounce: '🚀', pop: '🎈', dodge: '💃', bowl: '🎳', ball: '🎳', slip: '🍌', final: '🚀' };
  const LINES = {
    bow: ['🙇', 'osu!', 'que gane el mejor', 'buena suerte'],
    fight: ['¡vení!', '¡ahí voy!', '¡panza!', '¡boing!', 'jeje', '¡a ver!', 'no me empujes', '¡ups!'],
    scared: ['uh oh', 'no no no', '¿yo?', '¡mamá!', 'esperá esperá'],
    teeter: ['¡uuuuh!', '¡nonono!', '¡casi!', 'uy uy uy'],
    saved: ['¡uff!', 'acá sigo', 'jeje, nada'],
    down: ['estoy bien 👍', 'auch', '¿gané?', 'qué lindo el techo', 'buen partido'],
    flying: ['¡WAAAAH!', '¡chauuu!', '¡me voooy!', '¡AAAAH!'],
    pop: ['¡PFFFFFF!', '¡me pincharon!', '¡FSSSSS!'],
    ole: ['¡OLÉ!', '¡olé!'],
    final: ['¡vení si te animás!', 'te espero', 'hoy no', 'esta es mía'],
    win: ['¡SÍÍÍ!', '¡campeón!', '¡invicto!', '¡la weekly es mía!'],
  };

  const SFX = {
    boing(big = false, w = 0) { Sound.tone(big ? 110 : 160, big ? 0.5 : 0.28, { type: 'triangle', vol: big ? 0.3 : 0.16, slide: big ? 520 : 560, when: w }); },
    hiss(d = 2.4) { for (let k = 0; k * 0.5 < d; k++) Sound.noise(0.6, { freq: 5500, q: 0.7, vol: 0.18 * (1 - k * 0.5 / d * 0.6), when: k * 0.5 }); },
    whistle() { Sound.tone(2600, 0.18, { type: 'sine', vol: 0.1 }); Sound.tone(2600, 0.35, { type: 'sine', vol: 0.1, when: 0.22 }); },
    slide(up = false) { Sound.tone(up ? 350 : 1400, 0.7, { type: 'sine', vol: 0.08, slide: up ? 1500 : 300 }); },
    drum(d) { for (let k = 0; k * 0.06 < d; k++) Sound.noise(0.05, { freq: 700, q: 1, vol: 0.08 + 0.12 * (k * 0.06) / d, when: k * 0.06 }); },
    stomp() { Sound.tone(70, 0.2, { type: 'sine', vol: 0.35, slide: 45 }); Sound.noise(0.15, { ftype: 'lowpass', freq: 300, q: 0.7, vol: 0.3 }); },
    crowd(vol = 0.15) { Sound.noise(0.6, { freq: 900, q: 0.4, vol }); Sound.noise(0.6, { freq: 1300, q: 0.4, vol: vol * 0.8, when: 0.4 }); },
  };

  /** Arma el guion: quién llega a la final con el ganador y en qué tandas salen los demás. */
  function makeBout(n, w) {
    const others = shuffleR([...Array(n).keys()].filter(i => i !== w));
    const runner = others.length ? others.pop() : -1;
    const k = others.length;
    const m = k <= 6 ? k : Math.max(6, Math.ceil(k / 2));
    const groups = Array.from({ length: m }, () => []);
    others.forEach((v, j) => groups[j % m].push(v));
    shuffleR(groups);
    const interval = m ? Math.min(2.0, 8.6 / m) : 0;
    let deck = [];
    let last = null;
    const events = groups.map((victims, j) => {
      let type;
      if (victims.length > 1) type = 'bowl';
      else {
        if (!deck.length) deck = shuffleR(['push', 'pop', 'dodge', 'bounce', 'push', 'bounce']);
        type = deck.pop();
        if (type === last && deck.length) type = deck.pop();
      }
      last = type;
      return { t: T_FIRST + j * interval + rnd(-0.15, 0.15), type, victims, state: 'wait' };
    });
    return { events, runner, finalType: Math.random() < 0.6 ? 'push' : 'dodge' };
  }

  /* ---------- Juego ---------- */
  const TPL = `
  <div class="race sumo">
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
        <div class="kicker">🏆 Quedó en el ring y presenta la próxima weekly</div>
        <div class="winner"></div>
        <div class="reveal-actions">
          <button class="btn btn-ghost" type="button" data-act="again">🤼 Otra pelea</button>
          <button class="btn btn-primary" type="button" data-act="done">¡Listo!</button>
        </div>
        <button class="undo" type="button" data-act="undo">No está hoy · deshacer</button>
      </div>
    </div>`;

  class Sumo {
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
      this.P = [];
      this.t = 0; this.time = 0; this.tscale = 1;
      this.timers = [];
      this.cam = { x: 0, z: 0, s: 30 };
      this.parts = [];
      this.comm = null; this.commQ = [];
      this.crowd = Array.from({ length: 140 }, (_, k) => ({ row: k % 4, x: rnd(-40, 40), ph: rnd(0, 6), c: pick(['#ff6b8b', '#ffd34d', '#7c5cff', '#22c3ee', '#10d9a0', '#ff9a3d', '#ffffff', '#c084fc']), skin: pick(SKINS) }));

      this.setupLanes();
      this.resize(true);
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this.el.board);
      this.unsub = Store.subscribe(() => { if (this.state === 'ready') { this.syncLanes(); this.placeIdle(); } this.updateUI(); });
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

    /* ---------- Participantes ---------- */
    fighterFor(p) {
      const h = hash(p.id + p.name);
      return { id: p.id, name: p.name, color: p.color, skin: SKINS[h % SKINS.length], hair: HAIRS[(h >>> 8) % HAIRS.length] };
    }
    setupLanes() { this.lanes = shuffle(Store.pool().map(p => this.fighterFor(p))); this.placeIdle(); }
    syncLanes() {
      const pool = Store.pool(), ids = new Set(pool.map(p => p.id));
      const lanes = this.lanes.filter(l => ids.has(l.id));
      for (const p of pool) if (!lanes.some(l => l.id === p.id)) lanes.splice(util.rand(lanes.length + 1), 0, this.fighterFor(p));
      this.lanes = lanes.map(l => this.fighterFor(Store.get(l.id)));
    }
    get rad() { return clamp(1.25 * Math.sqrt(10 / Math.max(1, this.lanes.length)), 0.8, 1.3); }
    /** Todos en ronda, mirando al centro. */
    placeIdle() {
      const n = this.lanes.length, r0 = n > 1 ? Math.min(R * 0.62, R - this.rad * 1.6) : 0;
      this.P = this.lanes.map((l, i) => {
        const a = -Math.PI / 2 + (i + 0.5) / n * Math.PI * 2;
        return { i, x: Math.cos(a) * r0, z: Math.sin(a) * r0, vx: 0, vz: 0, y: 0, vy: 0, mode: 'idle', out: false, size: 1, sq: 0, face: Math.cos(a) > 0 ? -1 : 1, rot: 0, vrot: 0, retarget: 0, tgt: -1 };
      });
    }

    bind() {
      const { main, board, msg } = this.el;
      main.addEventListener('click', () => this.start());
      board.addEventListener('click', e => { if (!e.target.closest('.race-msg')) this.start(); });
      msg.addEventListener('click', e => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        if (b.dataset.act === 'reset') { Store.resetRound(); util.toast('¡Nueva ronda! Todos vuelven al ring'); }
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
      this.w = idx;
      this.placeIdle();
      const B = makeBout(this.lanes.length, idx);
      this.events = B.events; this.runner = B.runner; this.finalType = B.finalType;
      this.fin = null; this.endAt = null;
      this.P.forEach(p => { p.mode = 'bow'; });
      this.fx = this.lanes.map(() => ({}));
      this.fired = new Set();
      this.parts = [];
      this.comm = null; this.commQ = [];
      this.focus = null;
      this.t = 0; this.tscale = 1; this.hype = 0;
      this.state = 'fight';
      this.comment(this.lanes.length === 1 ? `${this.lanes[0].name} se sube solo al ring…` : `¡Bienvenidos al gran torneo de sumo inflable! ${this.lanes.length} luchadores.`, 2);
      this.P.forEach(p => { if (Math.random() < 0.4) this.later(() => this.say(p.i, pick(LINES.bow), 1.2), rnd(100, 900)); });
      this.updateUI();
    }

    showReveal() {
      this.state = 'reveal';
      this.updateUI();
      const r = this.reveal, color = this.winner.color;
      r.style.setProperty('--c', color);
      r.querySelector('.winner').textContent = this.winner.name;
      r.classList.add('show', 'opened');
      r.setAttribute('aria-hidden', 'false');
      Store.recordWin(this.winner.id, 'Sumo');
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
      this.comm = null; this.commQ = []; this.focus = null; this.parts = [];
      this.setupLanes();
      this.updateCamera(0, true);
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
          : '<div>No hay nadie en el ring</div><button class="pill-btn" type="button" data-act="panel">＋ Agregar nombres</button>';
        if (msg.innerHTML !== html) msg.innerHTML = html;
        msg.hidden = false;
        main.textContent = anyActive ? '🎉  Ronda completa' : 'Sin participantes';
        main.disabled = true;
        hint.textContent = anyActive ? 'Empezá una nueva ronda para volver a sortear' : 'Cargá nombres en el panel de participantes';
        return;
      }
      msg.hidden = true;
      const cfg = {
        ready: ['🤼  ¡A pelear!', `${pool.length} luchadores inflables · el último en el ring presenta`],
        fight: ['¡Pelea!', '¿Quién queda en el ring?'],
        reveal: ['¡Ganó!', ''],
      }[this.state];
      main.textContent = cfg[0];
      main.disabled = this.state !== 'ready';
      hint.textContent = cfg[1];
      this.el.board.classList.toggle('can-start', this.state === 'ready');
    }

    /* ---------- Cámara ---------- */
    resize(first) {
      const rect = this.el.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.el.canvas.width = Math.round(rect.width * this.dpr);
      this.el.canvas.height = Math.round(rect.height * this.dpr);
      this.W = rect.width; this.H = rect.height;
      if (first || this.state === 'ready') this.updateCamera(0, true);
      this.draw();
    }
    get base() { return clamp(Math.min((this.W - 40) / (2 * R + 7), (this.H - 90) / ((2 * R + 7) * TILT + 5)), 6, 60); }
    sx(x) { return this.W / 2 + (x - this.cam.x) * this.cam.s; }
    sy(z, y = 0) { return this.H * 0.55 + (z - this.cam.z) * this.cam.s * TILT - y * this.cam.s; }

    curFocus() { return this.focus && this.time < this.focus.until ? this.focus : null; }
    focusOn(o) {
      const cur = this.curFocus();
      if (cur && (cur.prio || 0) > (o.prio || 0)) return;
      if (cur && (cur.prio || 0) === (o.prio || 0) && this.time - cur.from < 0.8 && !o.force) return;
      this.focus = { ...o, from: this.time, until: this.time + o.dur };
    }
    updateCamera(dt, snap = false) {
      if (!this.W) return;
      const base = this.base;
      let tx = 0, tz = 0, ts = base;
      const F = this.state !== 'ready' && this.curFocus();
      if (F) {
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        const add = (x, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
        for (const i of F.who || []) { const p = this.P[i]; if (p) { add(p.x - 2, p.z - 2 - Math.max(0, p.y) * 2); add(p.x + 2, p.z + 1.5); } }
        for (const q of F.pts || []) add(q[0], q[1]);
        if (x0 < Infinity) {
          const w = Math.max(x1 - x0, 9), h = Math.max((z1 - z0) * TILT + 4, 6);
          ts = clamp(Math.min((this.W - 60) / w, (this.H - 110) / h), base, base * (F.maxZoom || 2.3));
          tx = (x0 + x1) / 2; tz = (z0 + z1) / 2;
          // que no se vaya demasiado del ring
          tx = clamp(tx, -R, R); tz = clamp(tz, -R, R);
        }
      }
      if (snap) { this.cam = { x: tx, z: tz, s: ts }; return; }
      const k = 1 - Math.exp(-dt * 3.5);
      this.cam.x = lerp(this.cam.x, tx, k);
      this.cam.z = lerp(this.cam.z, tz, k);
      this.cam.s = Math.exp(lerp(Math.log(this.cam.s), Math.log(ts), 1 - Math.exp(-dt * 2.6)));
    }

    /* ---------- Relator y globitos ---------- */
    say(i, text, dur = 1.5, force = false) {
      const f = this.fx && this.fx[i];
      if (!f) return;
      const busy = this.fx.filter(b => b.bubble && this.time < b.until).length;
      if (!force && (busy >= 3 || (f.bubble && this.time < f.until))) return;
      f.bubble = text; f.until = this.time + dur; f.from = this.time;
    }
    comment(text, prio = 1) {
      const cur = this.comm, now = this.time;
      if (!cur || now - cur.from > 1.7 || prio > cur.prio) this.comm = { text, from: now, prio };
      else { this.commQ.push({ text, at: now, prio }); this.commQ = this.commQ.slice(-2); }
    }
    stepComm() {
      const cur = this.comm;
      if (cur && this.time - cur.from < 1.7) return;
      while (this.commQ.length) {
        const q = this.commQ.shift();
        if (this.time - q.at < 3.5) { this.comm = { text: q.text, from: this.time, prio: q.prio }; return; }
      }
      if (cur && this.time - cur.from > Math.max(3, cur.text.length * 0.07)) this.comm = null;
    }
    once(key) { if (this.fired.has(key)) return false; this.fired.add(key); return true; }
    N(i) { return this.lanes[i].name; }

    /* ---------- Bucle ---------- */
    frame(now) {
      const rdt = Math.max(0, Math.min(0.05, (now - this.last) / 1000));
      this.last = now; this.time += rdt;
      if (this.state !== 'ready') {
        const F = this.curFocus();
        const slow = this.slowUntil && this.time < this.slowUntil ? this.slowTo : (F && F.slow && this.time - F.from > (F.slowAfter || 0) ? F.slow : 1);
        this.tscale += (slow - this.tscale) * Math.min(1, rdt * 7);
        const dt = rdt * this.tscale;
        this.t += dt;
        if (this.state === 'fight') this.step(dt);
        else this.stepIdle(dt);
        this.stepParts(dt);
      } else {
        for (const p of this.P) p.sq *= Math.exp(-rdt * 6);
      }
      this.hype = Math.max(0, (this.hype || 0) - rdt * 0.6);
      this.stepComm();
      this.updateCamera(rdt);
      this.draw();
    }
    slowmo(to, dur) { this.slowTo = to; this.slowUntil = this.time + dur; }
    stepIdle(dt) {
      for (const p of this.P) { p.sq *= Math.exp(-dt * 6); if (p.mode === 'celebrate') this.moveCelebrate(p, dt); else this.physicsOut(p, dt); }
    }

    alive() { return this.P.filter(p => !p.out); }
    busyIdx() {
      const s = new Set();
      for (const e of this.events) if (e.state === 'run') { e.victims.forEach(v => s.add(v)); if (e.att != null) s.add(e.att); }
      return s;
    }

    step(dt) {
      const t = this.t;
      if (t >= 1.6 && this.once('go')) {
        this.P.forEach(p => { if (p.mode === 'bow') p.mode = 'fight'; });
        SFX.whistle(); SFX.crowd(0.2); this.hype = 1;
        this.comment('¡HAKKEYOI! ¡Arranca la pelea!', 3);
        if (this.lanes.length === 1) this.startFinal();
      }
      // eliminaciones programadas
      for (const e of this.events) {
        if (e.state === 'wait' && t >= e.t - 1.1) this.prepEvent(e);
        if (e.state === 'prep' && t >= e.t) this.runEvent(e);
        if (e.state === 'run') this.updateEvent(e, dt);
      }
      // la final
      if (!this.fin && this.lanes.length > 1 && t > 2 && this.events.every(e => e.state === 'done') && this.alive().length <= 2) {
        if (!this.finWait) this.finWait = t;
        const settled = this.P.every(p => !p.out || p.mode === 'down');
        if (settled && t - this.finWait > 0.6) this.startFinal();
      }
      if (this.fin) this.updateFinal(dt);

      // movimiento
      for (const p of this.P) {
        p.sq *= Math.exp(-dt * 6);
        switch (p.mode) {
          case 'bow': p.vx = p.vz = 0; break;
          case 'fight': this.moveFight(p, dt); break;
          case 'scared': p.vx *= Math.exp(-dt * 6); p.vz *= Math.exp(-dt * 6); break;
          case 'charge': this.moveCharge(p, dt); break;
          case 'dodge': if (t > p.until) { p.mode = 'fight'; } break;
          case 'teeter': p.vx = p.vz = 0; if (t > p.until) this.endTeeter(p); break;
          case 'stand': this.moveTo(p, p.goal, 4, dt); break;
          case 'stomp': p.vx = p.vz = 0; this.moveStomp(p, dt); break;
          case 'celebrate': this.moveCelebrate(p, dt); break;
        }
        if (!p.out) {
          p.x += p.vx * dt; p.z += p.vz * dt;
          p.vy -= G * dt; p.y += p.vy * dt;
          if (p.y < 0) { p.y = 0; p.vy = 0; }
          this.wall(p);
        } else this.physicsOut(p, dt);
      }
      this.collide();
      // charla al azar
      if (!this.fin) for (const p of this.P) if (p.mode === 'fight' && Math.random() < dt * 0.06) this.say(p.i, pick(LINES.fight), 1.2);
      // fin
      if (this.endAt && this.time >= this.endAt && this.state === 'fight') { this.state = 'done'; this.showReveal(); }
    }

    /* ---------- Movimientos ---------- */
    moveFight(p, dt) {
      const t = this.t;
      if (t > p.retarget || p.tgt < 0 || this.P[p.tgt].out) {
        const cands = this.alive().filter(o => o !== p && o.mode !== 'scared');
        p.tgt = cands.length ? pick(cands).i : -1;
        p.retarget = t + rnd(1.2, 2.6);
      }
      let ax = 0, az = 0;
      if (p.tgt >= 0) {
        const o = this.P[p.tgt], dx = o.x - p.x, dz = o.z - p.z, d = len(dx, dz) || 1;
        ax += dx / d * 9; az += dz / d * 9;
      } else { ax += -p.x * 0.6; az += -p.z * 0.6; }
      const d0 = len(p.x, p.z);
      if (d0 > R - 2.6) { ax -= p.x / d0 * 9; az -= p.z / d0 * 9; }
      p.vx += ax * dt; p.vz += az * dt;
      const sp = len(p.vx, p.vz), mx = 5;
      if (sp > mx) { p.vx *= Math.exp(-dt * 3); p.vz *= Math.exp(-dt * 3); }
      p.vx *= Math.exp(-dt * 0.7); p.vz *= Math.exp(-dt * 0.7);
      if (Math.abs(p.vx) > 0.4) p.face = Math.sign(p.vx);
      if (p.y === 0 && Math.random() < dt * 0.25) p.vy = rnd(2.5, 4);
    }
    moveTo(p, goal, sp, dt) {
      const dx = goal[0] - p.x, dz = goal[1] - p.z, d = len(dx, dz);
      const v = Math.min(sp, d * 3);
      p.vx = d > 0.05 ? dx / d * v : 0; p.vz = d > 0.05 ? dz / d * v : 0;
      if (Math.abs(dx) > 0.2) p.face = Math.sign(dx);
    }
    moveCharge(p, dt) {
      let gx, gz;
      if (p.chargeAt != null) { const o = this.P[p.chargeAt]; gx = o.x; gz = o.z; } else { gx = p.goal[0]; gz = p.goal[1]; }
      const dx = gx - p.x, dz = gz - p.z, d = len(dx, dz) || 1;
      const sp = p.chargeSp || 10;
      p.vx = lerp(p.vx, dx / d * sp, Math.min(1, dt * 6)); p.vz = lerp(p.vz, dz / d * sp, Math.min(1, dt * 6));
      p.face = Math.sign(dx) || p.face;
      if (Math.random() < dt * 8) this.puff(p.x - p.vx * 0.1, p.z - p.vz * 0.1, 1);
    }
    moveStomp(p, dt) {
      const ph = Math.floor((this.t - p.stomp0) / 0.55);
      if (ph !== p.stompPh) { p.stompPh = ph; if (ph > 0) { SFX.stomp(); p.sq = 0.8; this.puff(p.x, p.z, 6); } }
    }
    moveCelebrate(p, dt) {
      p.vx = p.vz = 0;
      p.vy -= G * dt; p.y += p.vy * dt;
      if (p.y <= 0) { p.y = 0; p.vy = 6; p.sq = 0.6; }
    }
    /** El borde del ring: a los que no tienen que salir, los frena (y si venían rápido, se tambalean). */
    wall(p) {
      const lim = R - this.rad * 0.6, d = len(p.x, p.z);
      if (d <= lim) return;
      const ux = p.x / d, uz = p.z / d, vr = p.vx * ux + p.vz * uz;
      p.x = ux * lim; p.z = uz * lim;
      if (vr > 0) { p.vx -= 1.5 * vr * ux; p.vz -= 1.5 * vr * uz; }
      if (vr > 3.6 && ['fight', 'charge', 'stand'].includes(p.mode)) this.teeter(p, p.teeterLong || 1.05);
    }
    teeter(p, dur) {
      p.prev = p.mode === 'charge' ? 'fight' : p.mode === 'stand' ? (this.fin ? 'scared' : 'fight') : p.mode;
      p.mode = 'teeter'; p.until = this.t + dur; p.vx = p.vz = 0;
      SFX.slide(true);
      this.say(p.i, pick(LINES.teeter), dur, true);
      this.hype = 1;
      if (!this.fin && (this.curFocus()?.prio || 0) < 3 && Math.random() < 0.7) {
        this.focusOn({ who: [p.i], dur: 1.4, prio: 2 });
        this.comment(`¡${this.N(p.i)} se tambalea en el borde…!`, 2);
      }
    }
    endTeeter(p) {
      p.mode = p.prev || 'fight';
      const d = len(p.x, p.z) || 1;
      p.vx = -p.x / d * 3.5; p.vz = -p.z / d * 3.5; p.vy = 3;
      if (Math.random() < 0.6) this.say(p.i, pick(LINES.saved), 1);
    }

    /** Los que ya salieron: vuelan, ruedan, se desinflan o quedan tirados. */
    physicsOut(p, dt) {
      const t = this.t;
      if (p.mode === 'deflate') {
        const u = (t - p.pop0) / 2.3;
        p.size = 1 - 0.5 * smooth(clamp(u, 0, 1));
        p.head += Math.sin(t * 7 + p.i) * 6 * dt + (Math.random() - 0.5) * 8 * dt;
        const d = len(p.x, p.z) || 1;
        if (u > 0.35) { // se va hacia afuera
          const out = Math.atan2(p.z, p.x);
          let diff = out - p.head; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
          p.head += diff * Math.min(1, dt * 3);
        }
        const sp = 12 * (1 - 0.35 * clamp(u, 0, 1));
        p.vx = Math.cos(p.head) * sp; p.vz = Math.sin(p.head) * sp;
        p.rot += dt * 9;
        p.y = Math.max(p.y, 0.6 + 0.5 * Math.sin(t * 5));
        if (Math.random() < dt * 25) this.parts.push({ x: p.x - p.vx * 0.08, z: p.z - p.vz * 0.08, y: p.y + 1, vx: -p.vx * 0.2 + rnd(-1, 1), vz: -p.vz * 0.2, vy: rnd(0, 1), g: 0, life: 0.5, r: rnd(0.2, 0.4), color: 'rgba(255,255,255,.8)' });
        if (u >= 1 && d > R + 1) { p.mode = 'fly'; p.vy = 2; p.vx *= 0.5; p.vz *= 0.5; }
      }
      if (p.mode === 'ball') {
        p.rot += dt * (p.rollDir || 1) * 12;
        if (Math.random() < dt * 10) this.puff(p.x, p.z, 1);
      }
      p.x += p.vx * dt; p.z += p.vz * dt;
      const d = len(p.x, p.z), ground = d < R ? 0 : FLOOR;
      if (p.mode === 'fly' || p.y > ground + 0.001 || p.vy > 0) {
        p.vy -= G * dt; p.y += p.vy * dt;
        if (p.mode === 'fly') p.rot += p.vrot * dt;
      }
      if (p.y <= ground) {
        if (p.mode === 'fly' && ground === FLOOR) this.landOut(p);
        else if (p.mode === 'fly' && ground === 0 && p.vy < 0) { p.vy = 6; }
        p.y = ground; if (p.vy < 0) p.vy = 0;
      }
      if (d > R + 0.4 && p.y <= FLOOR + 0.01 && p.mode !== 'deflate') {
        p.vx *= Math.exp(-dt * 3); p.vz *= Math.exp(-dt * 3);
        if ((p.mode === 'ball') && len(p.vx, p.vz) < 1.5) this.landOut(p);
      }
      if (d > R + 6.5) { p.x *= (R + 6.5) / d; p.z *= (R + 6.5) / d; p.vx = p.vz = 0; if (p.mode === 'ball' || p.mode === 'fly') this.landOut(p); }
      if (p.mode === 'down') p.rot = 0;
    }
    landOut(p) {
      if (p.mode === 'down') return;
      p.mode = 'down'; p.y = FLOOR; p.vy = 0; p.rot = 0; p.vx *= 0.3; p.vz *= 0.3;
      p.landedAt = this.t;
      Sound.thud(); p.sq = 1;
      this.puff(p.x, p.z, 10);
      SFX.crowd(0.12);
      this.later(() => this.say(p.i, pick(LINES.down), 1.6), 500);
    }

    collide() {
      const P = this.P, r = this.rad, D = 2 * r * 0.92;
      for (let a = 0; a < P.length; a++) for (let b = a + 1; b < P.length; b++) {
        const A = P[a], B = P[b];
        if (A.ignore === b || B.ignore === a) continue;
        const ballA = A.out && (A.mode === 'ball' || A.mode === 'deflate') && A.y < 1.6, ballB = B.out && (B.mode === 'ball' || B.mode === 'deflate') && B.y < 1.6;
        if ((A.out && !ballA) || (B.out && !ballB) || (ballA && ballB)) continue;
        if (A.mode === 'teeter' || B.mode === 'teeter') continue;
        const dx = B.x - A.x, dz = B.z - A.z, d = len(dx, dz);
        if (d >= D * (ballA || ballB ? A.size * 0.5 + B.size * 0.5 : 1) || d === 0) continue;
        const nx = dx / d, nz = dz / d;
        if (ballA || ballB) {   // una bola que pasa arrolla al otro
          const [Bl, O, sgn] = ballA ? [A, B, 1] : [B, A, -1];
          this.hitByBall(Bl, O, nx * sgn, nz * sgn, D - d);
          continue;
        }
        const ov = (D - d) / 2;
        A.x -= nx * ov; A.z -= nz * ov; B.x += nx * ov; B.z += nz * ov;
        const vn = (B.vx - A.vx) * nx + (B.vz - A.vz) * nz;
        if (vn < 0) {
          const j = -(1 + 1.15) * vn / 2;
          const fixA = A.mode === 'scared' || A.mode === 'stomp', fixB = B.mode === 'scared' || B.mode === 'stomp';
          if (!fixA) { A.vx -= j * nx; A.vz -= j * nz; }
          if (!fixB) { B.vx += j * nx; B.vz += j * nz; }
          if (-vn > 2.2) {
            A.sq = B.sq = Math.min(1, -vn / 8);
            if (!fixA) A.vy = Math.max(A.vy, 2.5); if (!fixB) B.vy = Math.max(B.vy, 2.5);
            if (this.time - (this.boingT || 0) > 0.09) { this.boingT = this.time; SFX.boing(-vn > 7); }
          }
          for (const Q of [A, B]) { const s = len(Q.vx, Q.vz); if (s > 11) { Q.vx *= 11 / s; Q.vz *= 11 / s; } }
        }
      }
    }
    hitByBall(Bl, O, nx, nz, ov) {
      const ev = Bl.ev;
      if (ev && ev.type === 'bowl' && ev.victims.includes(O.i) && !O.out) {
        this.launch(O, [nx + O.x * 0.05, nz + O.z * 0.05], 8);
        O.how = 'bowl';
        SFX.boing(true); this.hype = 1;
        ev.hits = (ev.hits || 0) + 1;
        if (ev.hits === ev.victims.length - 1) {
          this.comment(ev.victims.length > 2 ? `¡CHUZA! ${this.N(Bl.i)} se lleva puestos a ${ev.victims.slice(1).map(v => this.N(v)).join(' y ')}.` : `¡Bolos! ${this.N(Bl.i)} se lleva puesto a ${this.N(O.i)}.`, 5);
          this.banner = { text: ev.victims.length > 2 ? '¡CHUZA!' : '¡BOLOS!', color: '#ffd34d', at: this.time };
        }
        return;
      }
      if (O.out) return;
      O.x += nx * ov; O.z += nz * ov;
      O.vx += nx * 6; O.vz += nz * 6; O.vy = 4; O.sq = 0.8;
      SFX.boing();
    }

    /** Lo saca volando del ring: cae afuera, en la dirección del golpe. */
    launch(p, dir, vy) {
      let [dx, dz] = dir;
      const d0 = len(p.x, p.z) || 1;
      dx += p.x / d0 * 0.7; dz += p.z / d0 * 0.7;
      const dl = len(dx, dz) || 1; dx /= dl; dz /= dl;
      const pd = p.x * dx + p.z * dz, c0 = p.x * p.x + p.z * p.z - R * R;
      const sExit = -pd + Math.sqrt(Math.max(0, pd * pd - c0));
      const dist = sExit + rnd(2, 3.8);
      const T = (vy + Math.sqrt(vy * vy + 2 * G * (p.y - FLOOR))) / G;
      p.out = true; p.mode = 'fly';
      p.vx = dx * dist / T; p.vz = dz * dist / T; p.vy = vy;
      p.vrot = (Math.random() < 0.5 ? -1 : 1) * rnd(6, 11);
      p.face = Math.sign(dx) || p.face;
      this.say(p.i, pick(LINES.flying), 1.4, true);
    }

    /* ---------- Eliminaciones ---------- */
    prepEvent(e) {
      e.state = 'prep';
      const vs = e.victims.map(v => this.P[v]);
      const busy = this.busyIdx();
      const v0 = vs[0];
      const cands = this.alive().filter(p => !e.victims.includes(p.i) && !busy.has(p.i) && !this.events.some(o => o !== e && o.state !== 'done' && o.victims.includes(p.i)));
      cands.sort((a, b) => len(a.x - v0.x, a.z - v0.z) - len(b.x - v0.x, b.z - v0.z));
      e.att = cands.length ? cands[0].i : null;
      if (e.att == null) e.type = 'slip';
      if (e.type !== 'dodge') vs.forEach(p => { p.mode = 'scared'; this.say(p.i, pick(LINES.scared), 1.2); });
      const who = [...e.victims]; if (e.att != null) who.push(e.att);
      this.focusOn({ who, dur: e.type === 'pop' ? 3.6 : 2.6, prio: 3 });
    }
    runEvent(e) {
      e.state = 'run'; e.t0 = this.t;
      const A = e.att != null ? this.P[e.att] : null, V = this.P[e.victims[0]];
      if (e.type === 'slip') {
        e.victims.forEach(v => {
          const Q = this.P[v], d = len(Q.x, Q.z) || 1;
          Q.out = true; Q.mode = 'ball'; Q.how = 'slip'; Q.vx = Q.x / d * 8; Q.vz = Q.z / d * 8; Q.rollDir = Math.sign(Q.vx) || 1;
        });
        this.comment(e.victims.length > 1 ? 'Se resbalaron solitos. Nadie los tocó.' : `${this.N(V.i)} se resbaló solito. Nadie lo tocó.`, 4);
        e.state = 'done';
        return;
      }
      if (e.type === 'dodge') {
        V.mode = 'charge'; V.chargeAt = A.i; V.chargeSp = 11;
        A.mode = 'scared';
        this.say(V.i, '¡AHÍ VOOOY!', 1.2, true);
        this.comment(`${this.N(V.i)} toma carrera hacia ${this.N(A.i)}…`, 3);
      } else {
        A.mode = 'charge'; A.chargeAt = V.i; A.chargeSp = e.type === 'pop' ? 8 : 11;
        if (Math.random() < 0.6) this.say(A.i, pick(['¡AHÍ VOOOY!', '¡panzaaa!', '¡HAAA!']), 1, true);
      }
      e.deadline = this.t + 2.4;
    }
    updateEvent(e, dt) {
      const t = this.t, A = e.att != null ? this.P[e.att] : null, V = this.P[e.victims[0]];
      const r = this.rad;
      if (e.hit) {
        // fin del suceso: cuando ya salieron todos sus perdedores
        if (e.type === 'bowl' && e.hit && !e.swept && (len(V.x, V.z) > R + 0.5 || t > e.hit + 3)) {
          e.swept = true;
          const left = e.victims.slice(1).filter(v => !this.P[v].out);
          left.forEach(v => { const p = this.P[v]; p.how = 'bowl'; this.launch(p, [p.x, p.z], 6); });
          if (left.length) this.comment('…y los demás se tiran solos del susto.', 4);
        }
        if (e.victims.every(v => this.P[v].out) && t > e.hit + 0.6) e.state = 'done';
        if (A && A.mode === 'recoil' && t > A.until) A.mode = 'fight';
        return;
      }
      const touching = (P, Q, k = 1) => len(P.x - Q.x, P.z - Q.z) < 2 * r * k;
      if (e.type === 'dodge') {
        if (!e.ole && len(V.x - A.x, V.z - A.z) < 3.4 * r) {
          e.ole = true;
          A.ignore = V.i; V.ignore = A.i;
          const d = len(V.vx, V.vz) || 1, px = -V.vz / d, pz = V.vx / d, s = Math.random() < 0.5 ? 1 : -1;
          A.mode = 'dodge'; A.until = t + 0.55; A.vx = px * s * 7; A.vz = pz * s * 7; A.vy = 3;
          V.out = true; V.mode = 'ball'; V.how = 'dodge'; V.vx = V.vx / d * 11; V.vz = V.vz / d * 11; V.rollDir = Math.sign(V.vx) || 1;
          V.chargeAt = null;
          this.say(A.i, pick(LINES.ole), 1.2, true);
          this.later(() => this.say(V.i, '¡¿QUÉ?!', 1.1, true), 250);
          this.comment(`¡${this.N(A.i)} se corre como un torero y ${this.N(V.i)} sigue de largo!`, 4);
          this.banner = { text: '¡OLÉ!', color: '#ff6b8b', at: this.time };
          SFX.crowd(0.2); this.hype = 1; this.slowmo(0.45, 0.8);
          e.hit = t;
          this.later(() => { A.ignore = V.ignore = undefined; }, 1500);
        } else if (t > e.deadline) {
          V.out = true; V.mode = 'ball'; V.how = 'slip'; const d = len(V.x, V.z) || 1; V.vx = V.x / d * 9; V.vz = V.z / d * 9; e.hit = t; A.mode = 'fight';
        }
        return;
      }
      if (touching(A, V, 0.98) || t > e.deadline) {
        e.hit = t;
        const dx = V.x - A.x, dz = V.z - A.z, d = len(dx, dz) || 1, nx = dx / d, nz = dz / d;
        A.mode = 'recoil'; A.until = t + 0.5; A.vx = -nx * 4; A.vz = -nz * 4; A.vy = 3; A.sq = 1; V.sq = 1;
        A.chargeAt = null;
        this.hype = 1;
        this.focusOn({ who: [V.i, A.i], dur: 1.8, prio: 4, force: true });
        this.slowmo(0.45, 0.7);
        switch (e.type) {
          case 'push':
            SFX.boing(true); V.how = 'push';
            this.launch(V, [nx, nz], 8);
            this.comment(pick([`¡${this.N(A.i)} manda a volar a ${this.N(V.i)}!`, `¡${this.N(V.i)} sale despedido! Gracias por participar.`]), 4);
            break;
          case 'bounce':
            SFX.boing(true); SFX.boing(false, 0.15); V.how = 'bounce';
            this.launch(V, [nx, nz], 15);
            this.comment(`¡Panzazo de ${this.N(A.i)}! ${this.N(V.i)} despega…`, 4);
            this.later(() => this.comment(`…y ${this.N(V.i)} aterriza afuera. Pide asiento en la tribuna.`, 3), 1800);
            break;
          case 'pop':
            Sound.pop(); SFX.hiss(2.4); V.how = 'pop';
            V.out = true; V.mode = 'deflate'; V.pop0 = t; V.head = Math.atan2(nz, nx) + rnd(-1, 1);
            this.say(V.i, pick(LINES.pop), 1.6, true);
            this.comment(`¡Se pinchó el traje de ${this.N(V.i)}! Sale como un globo de cumpleaños.`, 5);
            this.banner = { text: '¡PFFFF!', color: '#ffffff', at: this.time };
            this.focusOn({ who: [V.i], pts: [[0, 0]], dur: 2.8, prio: 5, force: true });
            break;
          case 'bowl': {
            SFX.boing(true); V.how = 'ball';
            const rest = e.victims.slice(1).map(v => this.P[v]);
            const cx = rest.reduce((s, p) => s + p.x, 0) / rest.length, cz = rest.reduce((s, p) => s + p.z, 0) / rest.length;
            const gx = cx - V.x, gz = cz - V.z, gl = len(gx, gz) || 1;
            V.out = true; V.mode = 'ball'; V.ev = e; V.vx = gx / gl * 13; V.vz = gz / gl * 13; V.rollDir = Math.sign(gx) || 1;
            this.say(V.i, '¡soy una bolaaa!', 1.3, true);
            this.comment(`¡${this.N(A.i)} convierte a ${this.N(V.i)} en bola de bowling!`, 4);
            this.focusOn({ who: e.victims, dur: 2.4, prio: 4, force: true });
            break;
          }
        }
      }
    }

    /* ---------- La final ---------- */
    startFinal() {
      const W = this.P[this.w];
      if (this.lanes.length === 1) {
        this.fin = { stage: 'solo', t0: this.t };
        W.mode = 'celebrate'; W.vy = 6;
        this.comment(`¡${this.N(W.i)} gana por abandono! Nadie se animó.`, 8);
        this.say(W.i, pick(LINES.win), 2.5, true);
        this.endAt = this.time + 2.8;
        return;
      }
      const Rn = this.P[this.runner];
      const side = Math.random() < 0.5 ? -1 : 1;
      this.fin = { stage: 'approach', t0: this.t, side };
      W.mode = 'stand'; W.goal = [-4 * side, 0];
      Rn.mode = 'stand'; Rn.goal = [4 * side, 0];
      const [a, b] = Math.random() < 0.5 ? [W.i, Rn.i] : [Rn.i, W.i];
      this.comment(`¡Quedan dos! ${this.N(a)} contra ${this.N(b)} por la weekly.`, 8);
      this.focusOn({ who: [W.i, Rn.i], pts: [[-6, 0], [6, 0]], dur: 99, prio: 10 });
      SFX.drum(1.5); SFX.crowd(0.25); this.hype = 1;
    }
    updateFinal(dt) {
      const f = this.fin, t = this.t, u = t - f.t0;
      if (f.stage === 'solo') return;
      const W = this.P[this.w], Rn = this.P[this.runner];
      const both = [W, Rn];
      if (f.stage === 'approach' && u > 1.4) {
        f.stage = 'stomp'; f.ts = t;
        both.forEach(p => { p.mode = 'stomp'; p.stomp0 = t; p.stompPh = 0; p.face = Math.sign(-p.x) || 1; });
        this.say(W.i, pick(LINES.final), 1.3, true);
        this.later(() => this.say(Rn.i, pick(LINES.final), 1.3, true), 600);
        this.comment('Pisotones de calentamiento… el ring tiembla.', 7);
      }
      if (f.stage === 'stomp' && t - f.ts > 1.25) {
        f.stage = 'clash1'; f.tc = t;
        both.forEach(p => { p.mode = 'charge'; p.chargeAt = (p === W ? Rn : W).i; p.chargeSp = 9; });
      }
      if (f.stage === 'clash1') {
        if (len(W.x - Rn.x, W.z - Rn.z) < 2 * this.rad || t - f.tc > 2.5) {
          f.stage = 'edges'; f.te = t;
          SFX.boing(true); SFX.boing(true, 0.1); this.hype = 1;
          this.slowmo(0.4, 1.2);
          both.forEach(p => {
            const o = p === W ? Rn : W, dx = p.x - o.x, dz = p.z - o.z, d = len(dx, dz) || 1;
            p.mode = 'fight'; p.chargeAt = null; p.teeterLong = 1.35;
            p.vx = dx / d * 14; p.vz = dz / d * 14; p.vy = 4; p.sq = 1;
            p.mode = 'stand'; p.goal = [p.x + dx / d * 20, p.z + dz / d * 20];
          });
          this.comment('¡Choque de panzas!', 8);
          this.banner = { text: '¡BOING!', color: '#ffd34d', at: this.time };
        }
      }
      if (f.stage === 'edges') {
        // vuelan hacia los bordes: se los frena el borde (se tambalean)
        both.forEach(p => { if (p.mode === 'stand') { p.vx *= Math.exp(-dt * 0.3); p.vz *= Math.exp(-dt * 0.3); } });
        if (both.every(p => p.mode === 'teeter') && this.once('edgesC')) this.comment('¡Los dos al borde! ¿Quién se cae?', 9);
        if (t - f.te > 1.2 && both.some(p => p.mode === 'stand')) both.forEach(p => { if (p.mode === 'stand') this.teeter(p, 1.35); });
        if (both.every(p => p.mode !== 'teeter' && p.mode !== 'stand') || t - f.te > 4.5) {
          f.stage = 'clash2'; f.tc = t;
          both.forEach(p => { p.teeterLong = 0; });
          if (this.finalType === 'dodge') {
            Rn.mode = 'charge'; Rn.chargeAt = W.i; Rn.chargeSp = 11; W.mode = 'scared';
            this.say(Rn.i, '¡ESTA ES MÍA!', 1.2, true);
          } else {
            both.forEach(p => { p.mode = 'charge'; p.chargeAt = (p === W ? Rn : W).i; p.chargeSp = p === W ? 11 : 8; });
          }
          this.comment('¡Van de nuevo!', 8);
          SFX.drum(1);
        }
      }
      if (f.stage === 'clash2') {
        const d = len(W.x - Rn.x, W.z - Rn.z);
        if (this.finalType === 'dodge' && (d < 3.4 * this.rad || t - f.tc > 2.6)) {
          f.stage = 'out'; f.to = t;
          const vl = len(Rn.vx, Rn.vz) || 1, px = -Rn.vz / vl, pz = Rn.vx / vl, s = Math.random() < 0.5 ? 1 : -1;
          W.ignore = Rn.i; Rn.ignore = W.i;
          W.mode = 'dodge'; W.until = t + 0.6; W.vx = px * s * 7; W.vz = pz * s * 7; W.vy = 3;
          Rn.out = true; Rn.mode = 'ball'; Rn.how = 'dodge'; Rn.vx = Rn.vx / vl * 11; Rn.vz = Rn.vz / vl * 11; Rn.chargeAt = null; Rn.rollDir = Math.sign(Rn.vx) || 1;
          this.say(W.i, '¡OLÉ!', 1.4, true);
          this.banner = { text: '¡OLÉ!', color: '#ff6b8b', at: this.time };
          this.slowmo(0.3, 1.8);
          this.comment(`¡${this.N(W.i)} lo esquiva y ${this.N(Rn.i)} sigue de largo!`, 9);
        } else if (this.finalType !== 'dodge' && (d < 2 * this.rad || t - f.tc > 2.6)) {
          f.stage = 'out'; f.to = t;
          const dx = Rn.x - W.x, dz = Rn.z - W.z, dl = len(dx, dz) || 1;
          W.mode = 'recoil'; W.vx = -dx / dl * 2; W.vz = -dz / dl * 2; W.sq = 1;
          Rn.how = 'final'; this.launch(Rn, [dx / dl, dz / dl], 13);
          SFX.boing(true); SFX.boing(true, 0.12);
          this.slowmo(0.3, 1.8);
          this.banner = { text: '¡AFUERA!', color: '#ffd34d', at: this.time };
          this.comment(`¡${this.N(W.i)} saca a ${this.N(Rn.i)} del ring!`, 9);
        }
      }
      if (f.stage === 'out') {
        if (W.mode === 'recoil' && t - f.to > 0.5) W.mode = 'stand', W.goal = [W.x * 0.5, W.z * 0.5];
        if (Rn.mode === 'down' && !f.won) {
          f.won = t;
          W.mode = 'celebrate'; W.vy = 6;
          Sound.cheer(2.5, 0.15); SFX.crowd(0.3); this.hype = 1;
          this.say(W.i, pick(LINES.win), 2.6, true);
          this.comment(`¡${this.N(W.i)} es el campeón del sumo inflable!`, 10);
          this.focusOn({ who: [W.i], dur: 99, prio: 11, maxZoom: 2.6 });
          const r = this.el.canvas.getBoundingClientRect();
          Confetti.burst(r.left + this.sx(W.x), r.top + this.sy(W.z, 2), { count: 90, power: 10, angle: Math.PI / 2, spread: 2.2, colors: [this.lanes[W.i].color, '#fff', '#ffd34d'] });
          this.endAt = this.time + 2.0;
        }
      }
    }

    /* ---------- Partículas ---------- */
    puff(x, z, n) {
      for (let k = 0; k < n; k++) this.parts.push({ x: x + rnd(-0.5, 0.5), z: z + rnd(-0.3, 0.3), y: 0.1, vx: rnd(-2, 2), vz: rnd(-1, 1), vy: rnd(0.5, 2.5), g: 3, life: rnd(0.4, 0.8), r: rnd(0.2, 0.45), color: 'rgba(240,225,190,.8)' });
    }
    stepParts(dt) {
      for (const p of this.parts) { p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt; p.vy -= p.g * dt; p.life -= dt; }
      this.parts = this.parts.filter(p => p.life > 0);
    }

    /* ---------- Dibujo ---------- */
    draw() {
      const c = this.ctx, W = this.W, H = this.H;
      if (!W) return;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const bg = c.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#1d1340'); bg.addColorStop(1, '#3a2466');
      c.fillStyle = bg; c.fillRect(0, 0, W, H);
      // focos
      for (const [fx, a] of [[0.2, 0.16], [0.5, 0.2], [0.8, 0.16]]) {
        const g = c.createRadialGradient(W * fx, -20, 0, W * fx, -20, H * 0.9);
        g.addColorStop(0, `rgba(255,240,200,${a})`); g.addColorStop(1, 'rgba(255,240,200,0)');
        c.fillStyle = g; c.fillRect(0, 0, W, H);
      }
      this.drawCrowd(c);
      this.drawFloor(c);
      this.drawReferee(c);
      this.drawRing(c);
      const L = [];
      const order = [...this.P].sort((a, b) => a.z - b.z);
      // los que están en el piso de afuera y atrás del ring se dibujan antes del borde frontal… simplificado: por profundidad
      const inFront = p => p.out && p.z > 0 && len(p.x, p.z) > R;
      for (const p of order) if (!inFront(p)) { const lab = this.drawFighter(c, p); if (lab) L.push(lab); }
      this.drawRingFront(c);
      for (const p of order) if (inFront(p)) { const lab = this.drawFighter(c, p); if (lab) L.push(lab); }
      for (const p of this.parts) {
        c.globalAlpha = clamp(p.life * 2, 0, 1); c.fillStyle = p.color;
        c.beginPath(); c.arc(this.sx(p.x), this.sy(p.z, p.y), clamp(p.r * this.cam.s, 1.5, 14), 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;
      this.spreadLabels(c, L);
      for (const l of L) this.drawLabel(c, l, 'tag');
      for (const l of L) this.drawLabel(c, l, 'bubble');
      if (this.state !== 'ready' && !this.fin) this.drawStandings(c);
      if (this.state === 'fight' && this.t > 1.4 && this.t < 2.9) this.drawBanner(c, '¡HAKKEYOI!', '#ff4d6d', (this.t - 1.4) / 1.5);
      if (this.banner && this.time - this.banner.at < 1.3) this.drawBanner(c, this.banner.text, this.banner.color, (this.time - this.banner.at) / 1.3);
      if (this.tscale < 0.8) this.drawSlowmo(c);
      this.drawComm(c);
    }

    drawCrowd(c) {
      const k = this.cam.s, hype = this.hype || 0;
      for (let row = 3; row >= 0; row--) {
        const z = -(R + 4.5 + row * 1.6), y = 1.2 + row * 1.1;
        for (const p of this.crowd) {
          if (p.row !== row) continue;
          const jump = Math.max(0, Math.sin(this.time * (6 + hype * 6) + p.ph)) * (0.15 + hype * 0.5);
          const x = this.sx(p.x), yy = this.sy(z, y + jump), r = 0.55 * k;
          if (x < -r || x > this.W + r) continue;
          c.fillStyle = shade(p.c, -0.35 - row * 0.08); rrect(c, x - r, yy, r * 2, r * 2.4, r * 0.8); c.fill();
          c.fillStyle = shade(p.skin, -0.3 - row * 0.08); c.beginPath(); c.arc(x, yy - r * 0.2, r * 0.6, 0, Math.PI * 2); c.fill();
          if (hype > 0.4 && (p.ph * 10 | 0) % 3 === 0) { c.strokeStyle = shade(p.skin, -0.3); c.lineWidth = r * 0.3; c.beginPath(); c.moveTo(x - r * 0.8, yy + r * 0.3); c.lineTo(x - r * 1.1, yy - r * 0.9); c.moveTo(x + r * 0.8, yy + r * 0.3); c.lineTo(x + r * 1.1, yy - r * 0.9); c.stroke(); }
        }
      }
    }
    drawFloor(c) {
      const y0 = this.sy(-(R + 3.5), FLOOR);
      const g = c.createLinearGradient(0, y0, 0, this.H);
      g.addColorStop(0, '#3b2f6b'); g.addColorStop(1, '#2a2050');
      c.fillStyle = g; c.fillRect(0, y0, this.W, this.H - y0);
    }
    drawRing(c) {
      const k = this.cam.s, cx = this.sx(0), cy = this.sy(0), rx = (R + 0.9) * k, ry = (R + 0.9) * k * TILT, side = -FLOOR * k;
      // costado del ring (elevado)
      c.fillStyle = '#9c7446';
      c.beginPath(); c.ellipse(cx, cy + side, rx, ry, 0, 0, Math.PI * 2); c.fill();
      c.fillRect(cx - rx, cy, rx * 2, side);
      c.fillStyle = 'rgba(0,0,0,.18)';
      for (let j = -6; j <= 6; j++) c.fillRect(cx + j * rx / 6.5 - 1, cy + side * 0.2, 2, side * 0.9);
      // arriba
      const g = c.createRadialGradient(cx, cy - ry * 0.3, 0, cx, cy, rx);
      g.addColorStop(0, '#f2dcaa'); g.addColorStop(1, '#ddc08a');
      c.fillStyle = g; c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); c.fill();
      // cuerda (tawara) de atrás
      c.strokeStyle = '#b48c4f'; c.lineWidth = Math.max(3, 0.4 * k);
      c.beginPath(); c.ellipse(cx, cy, R * k, R * k * TILT, 0, Math.PI, Math.PI * 2); c.stroke();
      // líneas de salida
      c.fillStyle = 'rgba(255,255,255,.85)';
      for (const s of [-1, 1]) c.fillRect(this.sx(s * 1.2) - 1.5, this.sy(-0.9), 3, 1.8 * k * TILT);
    }
    drawRingFront(c) {
      const k = this.cam.s, cx = this.sx(0), cy = this.sy(0);
      c.strokeStyle = '#c9a25a'; c.lineWidth = Math.max(3, 0.4 * k);
      c.beginPath(); c.ellipse(cx, cy, R * k, R * k * TILT, 0, 0, Math.PI); c.stroke();
    }

    drawReferee(c) {
      const k = this.cam.s, x = this.sx(0), y = this.sy(-(R + 2.2), FLOOR), s = k * 1.1;
      if (this.state === 'ready') return;
      const win = this.fin && this.fin.won;
      const W = this.P[this.w];
      const dir = win ? Math.sign(W.x) || 1 : Math.sin(this.time * 1.3) > 0 ? 1 : -1;
      c.save();
      c.fillStyle = '#7c3aed'; rrect(c, x - s * 0.55, y - s * 2.1, s * 1.1, s * 1.5, s * 0.3); c.fill();
      c.fillStyle = '#ffd34d'; c.fillRect(x - s * 0.55, y - s * 1.25, s * 1.1, s * 0.15);
      c.fillStyle = '#e8b68f'; c.beginPath(); c.arc(x, y - s * 2.45, s * 0.38, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#1b1b1b'; rrect(c, x - s * 0.3, y - s * 3.05, s * 0.6, s * 0.4, s * 0.1); c.fill();
      const ang = win ? -1.2 : -0.5 + 0.25 * Math.sin(this.time * 3);
      const hx = x + dir * s * 0.55, hy = y - s * 1.8, ex = hx + dir * Math.cos(ang) * s * 1.1, ey = hy + Math.sin(ang) * s * 1.1;
      c.strokeStyle = '#e8b68f'; c.lineWidth = s * 0.18; c.lineCap = 'round';
      c.beginPath(); c.moveTo(hx, hy); c.lineTo(ex, ey); c.stroke();
      c.fillStyle = '#ffd34d'; c.beginPath(); c.ellipse(ex + dir * s * 0.25, ey - s * 0.25, s * 0.35, s * 0.42, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#7c3aed'; c.font = `700 ${s * 0.4}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('★', ex + dir * s * 0.25, ey - s * 0.25);
      c.restore();
    }

    /** Luchador inflable: un globo enorme del color de la persona, con cabecita, bracitos y patitas. */
    drawFighter(c, p) {
      const l = this.lanes[p.i];
      if (!l) return null;
      const k = this.cam.s, S = this.rad * k * p.size, tm = this.time;
      const gx = this.sx(p.x), groundY = len(p.x, p.z) < R ? 0 : FLOOR;
      const gy = this.sy(p.z, groundY), by = this.sy(p.z, p.y);
      // sombra
      c.fillStyle = 'rgba(0,0,0,.22)';
      const sh = clamp(1 - (p.y - groundY) * 0.15, 0.3, 1);
      c.beginPath(); c.ellipse(gx, gy, S * 0.95 * sh, S * 0.32 * sh, 0, 0, Math.PI * 2); c.fill();
      const mode = p.mode, sq = p.sq;
      const wob = Math.sin(tm * 30) * sq;
      const scx = 1 + 0.18 * sq + 0.06 * wob, scy = 1 - 0.16 * sq - 0.05 * wob;
      let rot = 0;
      if (mode === 'fly' || mode === 'ball' || mode === 'deflate') rot = p.rot;
      else if (mode === 'down') rot = Math.PI / 2 * (p.face || 1);
      else if (mode === 'teeter') { const d = len(p.x, p.z) || 1; rot = (p.x / d) * (0.35 + 0.25 * Math.sin(tm * 9)); }
      else if (mode === 'charge') rot = 0.25 * (p.face || 1);
      else if (mode === 'bow' && this.state === 'fight') rot = 0.4 * Math.max(0, Math.sin(Math.min(1, this.t / 1.4) * Math.PI)) * (p.face || 1);
      const cy = by - S * 1.0 * (mode === 'down' ? 0.75 : 1);
      c.save();
      c.translate(gx, cy);
      c.rotate(rot);
      c.scale(scx, scy);
      const f = p.face || 1;
      // patitas
      const legLift = mode === 'stomp' ? Math.max(0, Math.sin((this.t - p.stomp0) / 0.55 * Math.PI)) : 0;
      const step = ['fight', 'charge', 'stand'].includes(mode) && len(p.vx, p.vz) > 0.5 ? Math.sin(tm * 16) : 0;
      c.fillStyle = l.skin;
      for (const s of [-1, 1]) {
        const lift = (s === 1 ? legLift : 0) + Math.max(0, step * s) * 0.15;
        const kick = mode === 'down' || mode === 'fly' || mode === 'ball' ? Math.sin(tm * 14 + s) * 0.15 : 0;
        rrect(c, s * S * 0.42 - S * 0.17, S * 0.72 - lift * S * 0.5 + kick * S, S * 0.34, S * 0.42, S * 0.12); c.fill();
      }
      // bracitos
      let armA = 0.4;
      if (mode === 'teeter') armA = tm * 18;
      else if (mode === 'celebrate' || mode === 'fly') armA = -1.2 + 0.3 * Math.sin(tm * 12);
      else if (mode === 'scared') armA = -0.9 + 0.2 * Math.sin(tm * 30);
      else if (mode === 'charge') armA = -0.2;
      else if (mode === 'deflate') armA = Math.sin(tm * 14);
      c.strokeStyle = l.skin; c.lineWidth = S * 0.22; c.lineCap = 'round';
      for (const s of [-1, 1]) {
        const a = mode === 'teeter' ? armA + (s > 0 ? 0 : Math.PI) : armA;
        const ax = s * S * 0.92, ay = -S * 0.05;
        c.beginPath(); c.moveTo(ax, ay); c.lineTo(ax + s * Math.cos(a) * S * 0.45, ay + Math.sin(a) * S * 0.45); c.stroke();
      }
      // el traje
      const body = c.createRadialGradient(-S * 0.35, -S * 0.4, S * 0.1, 0, 0, S * 1.1);
      body.addColorStop(0, shade(l.color, 0.45)); body.addColorStop(0.6, l.color); body.addColorStop(1, shade(l.color, -0.25));
      c.fillStyle = body;
      c.beginPath();
      if (p.size < 0.95) { // desinflado: arrugado
        for (let j = 0; j <= 20; j++) { const a = j / 20 * Math.PI * 2, rr = 1 + 0.08 * Math.sin(a * 7 + tm * 20) * (1 - p.size) * 2; c.lineTo(Math.cos(a) * S * rr, Math.sin(a) * S * 1.05 * rr); }
      } else c.ellipse(0, 0, S, S * 1.05, 0, 0, Math.PI * 2);
      c.fill();
      // mawashi (cinturón)
      c.save(); c.clip();
      c.fillStyle = 'rgba(255,255,255,.88)'; c.fillRect(-S * 1.1, S * 0.32, S * 2.2, S * 0.24);
      c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(-S * 1.1, S * 0.56, S * 2.2, S * 0.6);
      c.restore();
      c.fillStyle = 'rgba(255,255,255,.45)'; c.beginPath(); c.ellipse(-S * 0.4, -S * 0.5, S * 0.22, S * 0.12, -0.6, 0, Math.PI * 2); c.fill();
      // cabecita que sale del traje
      const hr = S * 0.44, hx = f * S * 0.05, hy = -S * 1.02;
      c.fillStyle = l.skin; c.beginPath(); c.arc(hx, hy, hr, 0, Math.PI * 2); c.fill();
      c.fillStyle = l.hair;
      c.beginPath(); c.arc(hx, hy - hr * 0.1, hr * 1.0, Math.PI * 1.05, Math.PI * 1.95); c.fill();
      c.beginPath(); c.ellipse(hx - f * hr * 0.1, hy - hr * 1.05, hr * 0.35, hr * 0.22, 0, 0, Math.PI * 2); c.fill(); // rodete
      // cara
      const big = hr > 9;
      const scaredFace = ['scared', 'teeter', 'fly', 'deflate', 'ball'].includes(mode);
      const angry = mode === 'charge' || mode === 'stomp';
      const ex = hx + f * hr * 0.18, ey = hy + hr * 0.05;
      if (mode === 'down' && this.t - (p.landedAt || 0) < 2.5 || mode === 'ball') {
        c.fillStyle = '#1a1020'; c.font = `700 ${hr * 0.7}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('×', ex - hr * 0.3, ey); c.fillText('×', ex + hr * 0.3, ey);
      } else {
        for (const s of [-1, 1]) {
          const x = ex + s * hr * 0.3, er = hr * (scaredFace ? 0.27 : 0.2);
          if (big) { c.fillStyle = '#fff'; c.beginPath(); c.arc(x, ey, er, 0, Math.PI * 2); c.fill(); }
          c.fillStyle = '#1a1020'; c.beginPath(); c.arc(x + f * er * 0.3, ey, big ? er * 0.5 : Math.max(1, hr * 0.1), 0, Math.PI * 2); c.fill();
          if (angry || scaredFace) {
            c.strokeStyle = '#1a1020'; c.lineWidth = Math.max(1, hr * 0.09);
            c.beginPath();
            if (angry) { c.moveTo(x - er, ey - er * 1.6 - s * er * 0.3 * f * 0); c.lineTo(x + er, ey - er * 1.2 + (s === f ? 0.5 : -0.5) * er); }
            else { c.moveTo(x - er, ey - er * 1.5); c.lineTo(x + er, ey - er * 1.8); }
            c.stroke();
          }
        }
      }
      c.fillStyle = '#1a1020';
      const my = hy + hr * 0.5;
      if (scaredFace || mode === 'down') { c.beginPath(); c.ellipse(ex, my, hr * 0.16, hr * 0.22, 0, 0, Math.PI * 2); c.fill(); }
      else if (mode === 'celebrate' || mode === 'dodge') { c.beginPath(); c.arc(ex, my - hr * 0.08, hr * 0.26, 0.1, Math.PI - 0.1); c.fill(); }
      else if (angry) { c.fillRect(ex - hr * 0.2, my - hr * 0.03, hr * 0.4, hr * 0.08); }
      else { c.strokeStyle = '#1a1020'; c.lineWidth = Math.max(1, hr * 0.08); c.beginPath(); c.arc(ex, my - hr * 0.15, hr * 0.18, 0.3, Math.PI - 0.3); c.stroke(); }
      c.restore();
      // estrellitas del mareo
      if (mode === 'down' && this.t - (p.landedAt || 0) < 2.5) {
        for (let j = 0; j < 3; j++) { const a = tm * 5 + j * 2.1; star(c, gx + Math.cos(a) * S * 0.7, cy - S * 0.9 + Math.sin(a) * S * 0.2, Math.max(2, S * 0.12), '#ffd34d'); }
      }
      // etiqueta
      let text = l.name;
      if (p.out && p.how && (mode === 'down')) text += ' · ' + (HOW[p.how] || '');
      if (this.fin && this.fin.won && p.i === this.w) text = '👑 ' + text;
      const top = mode === 'down' ? cy - S * 0.9 : cy - S * 1.5 * scy;
      return { x: gx, y: top - 4, text, color: l.color, fx: this.fx && this.fx[p.i], dim: p.out && mode === 'down' };
    }

    spreadLabels(c, labels) {
      const fsz = this.labelSize(), ph = fsz + 6;
      c.font = `800 ${fsz}px Nunito, sans-serif`;
      for (const L of labels) L.w = Math.min(140, c.measureText(L.text).width) + 14;
      labels.sort((a, b) => b.y - a.y);
      labels.forEach((L, k) => {
        for (let pass = 0; pass < 4; pass++) {
          let moved = false;
          for (let j = 0; j < k; j++) {
            const M = labels[j];
            if (Math.abs(L.x - M.x) < (L.w + M.w) / 2 && Math.abs(L.y - M.y) < ph + 1) { L.y = M.y - ph - 2; moved = true; }
          }
          if (!moved) break;
        }
      });
    }
    labelSize() { return clamp(this.cam.s * 0.42, 11, 16); }
    drawLabel(c, L, mode) {
      const fsz = this.labelSize();
      c.font = `800 ${fsz}px Nunito, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const text = ellipsize(c, L.text, 140);
      const tw = c.measureText(text).width, ph = fsz + 6, pw = tw + 12;
      const y = clamp(L.y - ph / 2, ph / 2 + 2, this.H - ph / 2 - 2), x = clamp(L.x, pw / 2 + 2, this.W - pw / 2 - 2);
      if (mode !== 'bubble') {
        c.globalAlpha = L.dim ? 0.7 : 1;
        c.fillStyle = L.color; rrect(c, x - pw / 2, y - ph / 2, pw, ph, ph / 2); c.fill();
        c.fillStyle = '#fff'; c.fillText(text, x, y + 0.5);
        c.globalAlpha = 1;
      }
      const f = L.fx;
      if (mode !== 'tag' && f && f.bubble && this.time < f.until) {
        const a = clamp(Math.min((this.time - f.from) * 8, (f.until - this.time) * 4), 0, 1);
        const bt = ellipsize(c, f.bubble, 240), bw = c.measureText(bt).width + 16, bh = fsz + 10;
        const bx = clamp(x, bw / 2 + 2, this.W - bw / 2 - 2), by = Math.max(bh / 2 + 2, y - ph / 2 - bh / 2 - 8);
        c.globalAlpha = a;
        c.fillStyle = '#fff'; rrect(c, bx - bw / 2, by - bh / 2, bw, bh, 9); c.fill();
        c.beginPath(); c.moveTo(x - 5, by + bh / 2 - 1); c.lineTo(x + 5, by + bh / 2 - 1); c.lineTo(x, by + bh / 2 + 6); c.fill();
        c.fillStyle = '#2a1650'; c.fillText(bt, bx, by + 0.5);
        c.globalAlpha = 1;
      }
    }

    drawStandings(c) {
      const inRing = this.P.filter(p => !p.out), outs = this.P.filter(p => p.out && p.mode === 'down').sort((a, b) => (b.landedAt || 0) - (a.landedAt || 0));
      const rows = [...inRing.map(p => ({ p, right: '🤼' })), ...outs.map(p => ({ p, right: HOW[p.how] || '❌' }))];
      const fsz = 12, rh = 18, w = 170, h = 26 + rows.length * rh;
      c.save();
      c.fillStyle = 'rgba(16,8,40,.62)'; rrect(c, 10, 10, w, h, 10); c.fill();
      c.font = '900 10px Nunito, sans-serif'; c.fillStyle = 'rgba(255,255,255,.7)'; c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText(`🤼 EN EL RING: ${inRing.length}`, 20, 23);
      rows.forEach((r, k) => {
        const y = 23 + (k + 1) * rh, l = this.lanes[r.p.i];
        c.globalAlpha = r.p.out ? 0.55 : 1;
        c.fillStyle = l.color; c.beginPath(); c.arc(24, y, 4, 0, Math.PI * 2); c.fill();
        c.font = `800 ${fsz}px Nunito, sans-serif`; c.fillStyle = '#fff'; c.textAlign = 'left';
        c.fillText(ellipsize(c, l.name, 100), 34, y);
        c.textAlign = 'right'; c.fillText(r.right, w + 2, y);
      });
      c.globalAlpha = 1;
      c.restore();
    }
    drawComm(c) {
      const cm = this.comm;
      if (!cm) return;
      const age = this.time - cm.from, a = clamp(age * 6, 0, 1);
      const fsz = clamp(this.W * 0.018, 13, 17);
      c.save();
      c.font = `800 ${fsz}px Nunito, sans-serif`; c.textBaseline = 'middle'; c.textAlign = 'left';
      const shown = cm.text.slice(0, Math.floor(age * 50));
      const full = c.measureText('🎙️  ' + cm.text).width;
      const w = Math.min(this.W - 20, full + 28), h = fsz + 16, x = (this.W - w) / 2, y = this.H - h - 10;
      c.globalAlpha = a;
      c.fillStyle = 'rgba(16,8,40,.8)'; rrect(c, x, y, w, h, h / 2); c.fill();
      c.fillStyle = '#ffd34d'; c.fillText('🎙️', x + 12, y + h / 2 + 1);
      c.fillStyle = '#fff'; c.fillText(ellipsize(c, shown, w - 50), x + 12 + fsz * 1.6, y + h / 2 + 1);
      c.restore();
    }
    drawSlowmo(c) {
      const a = clamp((0.8 - this.tscale) * 3, 0, 1);
      c.save(); c.globalAlpha = a;
      const g = c.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.35, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,4,30,.5)');
      c.fillStyle = g; c.fillRect(0, 0, this.W, this.H);
      c.font = '800 12px Nunito, sans-serif'; c.textAlign = 'right'; c.textBaseline = 'top';
      c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText('● CÁMARA LENTA', this.W - 14, 14);
      c.restore();
    }
    drawBanner(c, text, color, p) {
      const a = clamp(Math.min(p * 5, (1 - p) * 4), 0, 1);
      const sz = clamp(this.W * 0.08, 30, 72) * (0.7 + 0.3 * Math.min(1, p * 5));
      c.save(); c.globalAlpha = a;
      c.font = `700 ${sz}px Fredoka, Nunito, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = sz * 0.14; c.strokeStyle = '#1b0e38'; c.strokeText(text, this.W / 2, this.H * 0.28);
      c.fillStyle = color; c.fillText(text, this.W / 2, this.H * 0.28);
      c.restore();
    }
  }

  let inst = null;
  Games.register({
    id: 'sumo',
    title: 'Sumo',
    icon: '<span class="tab-emoji" aria-hidden="true">🤼</span>',
    mount(el) { inst = new Sumo(el); },
    unmount() { if (inst) inst.destroy(); inst = null; },
  });

  window.Selector.sumoSim = { makeBout, current: () => inst };
})();
