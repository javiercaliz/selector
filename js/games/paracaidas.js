/* Minijuego: Paracaidistas.
   Todos saltan del avión, caen en caída libre, abren el paracaídas (a veces no a la primera…) y tratan
   de aterrizar en la diana. Presenta quien queda más cerca del centro.
   Justicia: el ganador se sortea ANTES de saltar (azar criptográfico, uniforme). Después se arma un
   salto al azar para todos en el que ese ganador queda más cerca del centro que el resto. */
(() => {
  'use strict';
  const { Store, Sound, Confetti, Games, util } = window.Selector;

  /* ---------- Constantes del salto (metros y segundos) ---------- */
  const H0 = 720;            // altura del avión
  const PLANE_V = 34;        // velocidad del avión
  const PLANE_X0 = -150;     // dónde aparece el avión
  const DOOR = -3.5;         // la puerta, respecto del centro del avión
  const GREEN = 1.3;         // luz verde: empiezan a saltar
  const GAP = 0.2;           // tiempo entre un salto y el siguiente
  const OPEN = 0.6;          // lo que tarda en inflarse el paracaídas
  const FAIL = 1.5;          // lo que dura el lío cuando el principal falla
  const SCARED = 1.8;        // lo que tarda en soltarse el que no se anima
  const TARGET_R = 13;       // radio de la diana
  const RINGS = 5;
  const SPOTS = {
    pool: { kind: 'pool', x: -42, w: 14, top: 0, icon: '🏊' },
    cow: { kind: 'cow', x: -26, w: 6, top: 2.6, icon: '🐄' },
    tree: { kind: 'tree', x: 32, w: 9, top: 9, icon: '🌳' },
    house: { kind: 'house', x: 53, w: 18, top: 9.4, icon: '🏠' },
    tree2: { kind: 'tree', x: -64, w: 9, top: 9, icon: '🌳' },
  };

  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const smooth = p => p * p * (3 - 2 * p);
  const bump = u => (u <= 0 || u >= 1) ? 0 : Math.sin(Math.PI * u) ** 2;
  const planeX = t => PLANE_X0 + PLANE_V * t;
  function shuffleR(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ---------- Guion del salto ---------- */
  /** Altura de los pies en el instante t. */
  function altAt(s, t) {
    if (t <= s.tj) return H0;
    const tf = Math.min(t, s.tEff) - s.tj;
    let h = H0 - (tf < 1 ? s.vf * tf * tf / 2 : s.vf * (tf - 0.5));
    if (t <= s.tEff) return h;
    const u = Math.min(t - s.tEff, OPEN);
    h -= s.vf * u - (s.vf - s.vc) * u * u / (2 * OPEN);
    if (t <= s.tEff + OPEN) return h;
    return Math.max(s.groundH, h - s.vc * (t - s.tEff - OPEN));
  }
  function phaseAt(s, t) {
    if (t < s.tj) return s.scared && t >= s.tCling ? 'cling' : 'plane';
    if (t < s.topen) return 'free';
    if (t < s.tEff) return 'fail';
    if (t < s.tEff + OPEN) return 'open';
    if (t < s.tland) return 'canopy';
    return 'landed';
  }
  function windAt(ex, t) {
    let w = 0;
    for (const g of ex.wind) w += g.dir * 11 * bump((t - g.t0) / g.dur);
    return w;
  }
  function slideDur(s) { return s.style === 'cow' ? 3 : s.style === 'drag' ? 1.6 : s.style === 'roll' ? 0.8 : 0; }
  function xAt(s, ex, t) {
    if (t < s.tj) return planeX(t) + DOOR;
    if (t < s.tEff) return lerp(s.xExit, s.xOpen, smooth(clamp((t - s.tj) / (s.tEff - s.tj), 0, 1)));
    if (t < s.tland) {
      const p = (t - s.tEff) / (s.tland - s.tEff);
      return lerp(s.xOpen, s.xTouch, smooth(p)) + windAt(ex, t) * (1 - p * p * p);
    }
    const d = slideDur(s);
    if (!d) return s.xLand;
    const u = clamp((t - s.tland) / d, 0, 1);
    if (s.style === 'cow') return s.xTouch - 9 * Math.sin(Math.PI * u);   // la vaca da una vuelta y vuelve
    return lerp(s.xTouch, s.xLand, 1 - (1 - u) ** 2);
  }

  /** Busca el momento de abrir para tocar el piso justo en s.tland. */
  function solve(s) {
    for (let k = 0; k < 60; k++) {
      const Hn = H0 - s.groundH;
      const tEff = (OPEN + (Hn + s.vf * (s.tj + 0.5) - OPEN * (s.vf + s.vc) / 2) / s.vc - s.tland) / (s.vf / s.vc - 1);
      const hc = Hn - s.vf * (tEff - s.tj - 0.5) - OPEN * (s.vf + s.vc) / 2;
      const topen = tEff - (s.malf ? FAIL : 0);
      if (topen - s.tj >= 3 && hc >= 45) { s.tEff = tEff; s.topen = topen; return; }
      s.tland += hc < 45 ? 0.4 : -0.4;
    }
  }

  /** Arma el salto de n personas de modo que `w` quede más cerca del centro que todos. */
  function makeJump(n, w) {
    const order = shuffleR([...Array(n).keys()]);
    const scaredIdx = n >= 3 && Math.random() < 0.6 ? order[n - 1] : -1;
    const spots = shuffleR(Object.keys(SPOTS));
    const winD = rnd(0.05, 0.85);
    const tWin = rnd(23, 24.4);
    const others = shuffleR(order.filter(i => i !== w));
    const kindOf = {};
    let spotsLeft = spots.length;
    others.forEach((i, k) => {
      const r = Math.random();
      kindOf[i] = (k === 0 && n >= 3) || r < 0.3 ? 'near' : (r < 0.6 || !spotsLeft) ? 'grass' : 'spot';
      if (kindOf[i] === 'spot') spotsLeft--;
    });
    const sc = [];
    let malfs = 0, umbrella = false;
    order.forEach((i, k) => {
      const s = { i };
      s.scared = i === scaredIdx;
      s.tCling = GREEN + k * GAP;
      s.tj = s.tCling + (s.scared ? SCARED : 0);
      s.xExit = planeX(s.tj) + DOOR;
      s.vf = s.scared ? 100 : rnd(56, 64);
      s.vc = rnd(13, 16);
      s.gear = !umbrella && Math.random() < 0.09 ? 'umbrella' : 'chute';
      if (s.gear === 'umbrella') umbrella = true;
      s.malf = s.gear === 'chute' && malfs < 2 && Math.random() < 0.26 ? pick(['laundry', 'tangle', 'tiny']) : null;
      if (s.malf) malfs++;
      s.free = s.scared ? 'dive' : pick(['star', 'star', 'star', 'dive', 'sit', 'swim', 'tumble']);
      const side = Math.random() < 0.5 ? -1 : 1;
      s.groundH = 0; s.spot = null;
      const ground = ['stand', 'stand', 'roll', 'face', 'butt', 'drag'];
      if (i === w) { s.kind = 'win'; s.xLand = side * winD; s.style = 'perfect'; }
      else if (kindOf[i] === 'near') { s.kind = 'near'; s.xLand = side * rnd(winD + 0.7, TARGET_R - 0.6); s.style = pick(ground); }
      else if (kindOf[i] === 'grass') { s.kind = 'grass'; s.xLand = side > 0 ? rnd(15.5, 24) : -rnd(15.5, 20); s.style = pick(ground); }
      else {
        const key = spots.pop(), sp = SPOTS[key];
        s.spot = key; s.kind = sp.kind; s.style = sp.kind; s.groundH = sp.top;
        s.xLand = sp.x + (sp.kind === 'tree' ? side * 2.8 : sp.kind === 'pool' ? rnd(-3, 3) : 0);
      }
      if (s.gear === 'umbrella' && (s.style === 'drag' || s.style === 'roll')) s.style = 'stand';
      s.xTouch = s.xLand;
      const away = Math.sign(s.xLand) || 1;
      if (s.style === 'drag') s.xTouch = s.xLand - away * 7;
      if (s.style === 'roll') s.xTouch = s.xLand - away * 1.4;
            s.dist = Math.abs(s.xLand);
      s.tland = i === w ? tWin : rnd(19.5, 26);
      sc[i] = s;
    });
    // al abrir quedan repartidos por el cielo (si no, los paracaídas se apilan)
    const slots = shuffleR(order.map((_, k) => -58 + (k + 0.5) * 108 / n));
    sc.forEach((s, k) => { s.xOpen = slots[k] * 0.8 + s.xTouch * 0.2 + rnd(-2, 2); });
    // suspenso: el que casi gana aterriza después del ganador
    if (n >= 3 && Math.random() < 0.6) sc[others[0]].tland = tWin + rnd(0.7, 1.5);
    // que no aterricen todos juntos
    const byT = [...sc].sort((a, b) => a.tland - b.tland);
    for (let k = 1; k < byT.length; k++) if (byT[k].tland - byT[k - 1].tland < 0.35) byT[k].tland = byT[k - 1].tland + 0.35;
    sc.forEach(solve);

    /* sucesos */
    const ex = { wind: [], lost: [], goose: null, highfive: null, selfie: null };
    if (n >= 2 && Math.random() < 0.7) {
      const k = Math.floor(Math.random() * (n - 1)), a = sc[order[k]], b = sc[order[k + 1]];
      if (!a.scared && !b.scared) {
        const tc = b.tj + rnd(2.2, 3.4);
        if (tc + 1.8 < Math.min(a.topen, b.topen)) ex.highfive = { a: a.i, b: b.i, tc, side: Math.sign(xAt(a, ex, tc) - xAt(b, ex, tc)) || 1 };
      }
    }
    const busy = new Set(ex.highfive ? [ex.highfive.a, ex.highfive.b] : []);
    if (Math.random() < 0.65) {
      const s = sc[Math.floor(Math.random() * n)];
      const c0 = s.tEff + OPEN + 1.5, c1 = s.tland - 3.5;
      if (c1 - c0 > 0.5) ex.goose = { i: s.i, tb: rnd(c0, c1), type: 'perch', dir: Math.random() < 0.5 ? -1 : 1 };
      else if (s.topen - s.tj > 4 && !busy.has(s.i)) ex.goose = { i: s.i, tb: s.tj + rnd(1.5, s.topen - s.tj - 1.5), type: 'hit', dir: Math.random() < 0.5 ? -1 : 1 };
      if (ex.goose) busy.add(s.i);
    }
    const free = shuffleR(sc.filter(s => !busy.has(s.i) && s.free === 'star'));
    if (free.length && Math.random() < 0.45) {
      const s = free.pop(), t = s.tj + rnd(1.5, 2.5);
      if (t + 1.6 < s.topen) { ex.selfie = { i: s.i, t }; busy.add(s.i); }
    }
    for (const s of shuffleR([...sc])) {
      if (ex.lost.length >= 3 || busy.has(s.i) || Math.random() > 0.3) continue;
      const t = s.tj + rnd(1, 2.5);
      if (t < s.topen - 0.6) ex.lost.push({ i: s.i, t, kind: pick(['hat', 'shoe', 'phone', 'glasses']) });
    }
    const gusts = Math.random() < 0.5 ? 2 : 1;
    for (let k = 0; k < gusts; k++) ex.wind.push({ t0: k ? rnd(17.5, 20.5) : rnd(13, 16), dur: 2.6, dir: Math.random() < 0.5 ? -1 : 1 });
    return { scripts: sc, ex, order };
  }

  /* ---------- Dibujo: utilidades ---------- */
  const SKINS = ['#f6d3b3', '#e8b68f', '#c98e62', '#a8693f', '#7a4a2a', '#f1c6a4'];
  const HAIRS = ['#2b1a12', '#4a2c17', '#8a5a2b', '#d9a441', '#1b1b1b', '#b5462e', '#6b6b6b'];
  const LINES = {
    jump: ['¡GERÓNIMOOO!', '¡allá voy!', '¡yiiihaaa!', '¡nos vemos abajo!', '¡mamaaaá!', '🤘'],
    scared: ['no no no no…', 'mejor me quedo…', '¿y si hay viento?', '¡suéltenme!'],
    pushed: ['¡NOOOOO!', '¡me empujaron!', '¡espérenmeee!'],
    free: ['aaaAAAAAH', '¡woooo!', '¡siento la cara en la nuca!', '¡sin manos!', '¡soy un pájaro!'],
    sit: ['¿y el control remoto?', 'cómodo, eh', '☕'],
    calm: ['qué paz…', '¡qué vista!', 'creo que dejé el horno prendido', '🎶', 'desde acá se ve mi casa'],
    laundry: ['¡esa es la ropa sucia!', '¿¡medias!?', 'me equivoqué de mochila'],
    tangle: ['¡se hizo un nudo!', '¡spaghetti!', 'eso no va así'],
    tiny: ['¿esto es todo?', 'mmm… chiquito', '¿talle S?'],
    reserve: ['¡RESERVA!', '¡uff, la de repuesto!', '¡plan B!'],
    hf: ['¡chocá esos cinco!', '✋', '¡equipo!'],
    goose: ['¡un ganso!', '¡ey, bajate!', 'tengo un pasajero'],
    honk: ['¡HONK!', '¡CUAC!'],
    lost: { hat: '¡mi gorro!', shoe: '¡mi zapatilla!', phone: '¡mi celu!', glasses: '¡mis anteojos!' },
    wind: ['¡vientooo!', '¡para el otro lado!', 'uuuy'],
    near: ['¡casi!', '¡uff, por poco!', '¡cerquita!'],
    grass: ['bueno, cerca…', 'aterrizaje perfecto (?)', '¿dónde está la diana?'],
    face: ['mmf', 'estoy bien 👍', '¡aterricé bien, eh!'],
    drag: ['¡paren el paracaídas!', '¡aaaah!', '¡estaba en el centro!'],
    tree: ['¿alguien tiene una escalera?', 'hola, pajaritos', 'me quedo un rato'],
    pool: ['¡al agua!', 'glub glub', '¡está fría!'],
    roof: ['hola, vecinos', '¿me alcanzan una escalera?', 'linda vista'],
    cow: ['¡arre!', '¡yiiihaa!', '¡paren la vaca!'],
    win: ['¡EN EL CENTRO!', '¡SÍÍÍ!', '¡diez puntos!'],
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
  function rrect(c, x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); }
  function star(c, x, y, r, color) {
    c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath(); c.fill();
  }

  /** Personita. Ángulos de extremidades medidos desde "hacia los pies"; positivo = hacia la panza.
      (x, y) es la cadera; con o.snap, y es el piso y se apoya el punto más bajo. Devuelve hombros y cabeza. */
  function drawGuy(c, x, y, s, o) {
    const lw = Math.max(1.8, s * 0.085);
    const L1 = s * 0.22, L2 = s * 0.22, A1 = s * 0.15, A2 = s * 0.14, T = s * 0.3, HR = s * 0.11;
    const end = (ox, oy, a, l) => [ox + Math.sin(a) * l, oy + Math.cos(a) * l];
    const legs = o.legs.map(([a, b]) => { const k = end(0, 0, a, L1); return [k, end(k[0], k[1], b, L2)]; });
    const arms = o.arms.map(([a, b]) => { const e = end(0, -T, a, A1); return [e, end(e[0], e[1], b, A2)]; });
    const head = [0, -T - HR * 1.3];
    const rot = o.rot || 0, cs = Math.cos(rot), sn = Math.sin(rot), fl = o.flip ? -1 : 1;
    const R = p => [(p[0] * cs - p[1] * sn) * fl, p[0] * sn + p[1] * cs];
    let oy = 0;
    if (o.snap) {
      const pts = [[0, 0], ...legs.flat(), ...arms.flat()].map(p => R(p)[1]);
      pts.push(R(head)[1] + HR);
      oy = -Math.max(...pts) + (o.sink || 0);
    }
    const X = x, Y = y + oy;
    c.save();
    c.globalAlpha = o.alpha ?? 1;
    c.translate(X, Y);
    if (o.flip) c.scale(-1, 1);
    c.rotate(rot);
    c.lineCap = 'round'; c.lineJoin = 'round';
    const line = (pts, color, w) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) c.lineTo(p[0], p[1]); c.stroke(); };
    const dark = shade(o.skin, -0.25);
    line([[0, 0], ...legs[1]], dark, lw);
    line([[0, -T], ...arms[1]], dark, lw * 0.9);
    // mochila
    if (o.pack !== false) { c.fillStyle = '#3a2f55'; rrect(c, -lw * 2.3, -T * 0.92, lw * 1.6, T * 0.75, lw * 0.4); c.fill(); }
    line([[0, 0], [0, -T]], o.color, lw * 2.1);
    c.fillStyle = '#2a2140';
    c.beginPath(); c.arc(0, 0, lw * 1.05, 0, Math.PI * 2); c.fill();
    line([[0, 0], ...legs[0]], o.skin, lw);
    // cabeza
    const flap = o.flap ? 1 + 0.12 * Math.sin(o.time * 40) : 1;
    c.fillStyle = o.skin;
    c.beginPath(); c.ellipse(head[0], head[1], HR * flap, HR / flap, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = o.hair;
    c.beginPath(); c.arc(head[0] - HR * 0.15, head[1] - HR * 0.15, HR * 0.95, Math.PI * 0.95, Math.PI * 2.05); c.fill();
    if (o.helmet) { c.fillStyle = o.color; c.beginPath(); c.arc(head[0] - HR * 0.1, head[1] - HR * 0.1, HR * 1.05, Math.PI * 0.95, Math.PI * 2.05); c.fill(); }
    c.fillStyle = '#1a1020';
    if (o.dizzy) { c.font = `700 ${HR}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('×', head[0] + HR * 0.45, head[1] - HR * 0.1); }
    else { c.beginPath(); c.arc(head[0] + HR * 0.48, head[1] - HR * 0.12, Math.max(0.9, HR * 0.14), 0, Math.PI * 2); c.fill(); }
    if (o.mouth === 'o') { c.beginPath(); c.ellipse(head[0] + HR * 0.62, head[1] + HR * 0.42, HR * 0.2, HR * 0.28, 0, 0, Math.PI * 2); c.fill(); }
    else if (o.mouth === 'grin') { c.beginPath(); c.arc(head[0] + HR * 0.45, head[1] + HR * 0.25, HR * 0.35, 0.1, Math.PI * 0.75); c.fill(); }
    else { c.strokeStyle = '#1a1020'; c.lineWidth = Math.max(0.8, HR * 0.12); c.beginPath(); c.arc(head[0] + HR * 0.5, head[1] + HR * 0.2, HR * 0.28, 0.2, Math.PI * 0.7); c.stroke(); }
    line([[0, -T], ...arms[0]], o.skin, lw * 0.9);
    if (o.phone) {
      const h = arms[0][1];
      c.fillStyle = '#16121f'; rrect(c, h[0] - lw * 0.7, h[1] - lw * 1.3, lw * 1.4, lw * 2.4, lw * 0.3); c.fill();
    }
    c.restore();
    const W = p => { const r = R(p); return [X + r[0], Y + r[1]]; };
    return { sh: W([0, -T]), head: W(head), hip: [X, Y], hands: arms.map(a => W(a[1])), HR };
  }

  /** Paracaídas visto de frente, con celdas y líneas hasta los hombros. */
  function drawCanopy(c, sh, s, o) {
    const k = o.scale ?? 1, open = o.open ?? 1;
    const w = s * 1.9 * k * (0.25 + 0.75 * open), hgt = s * 0.5 * k * (0.5 + 0.5 * open);
    const dist = s * (1.05 + 0.2 * k) * (0.7 + 0.3 * open);
    const cx = sh[0] + Math.sin(o.tilt || 0) * dist, cy = sh[1] - Math.cos(o.tilt || 0) * dist;
    c.save();
    c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 0.9;
    c.beginPath();
    for (const f of [-0.48, -0.2, 0.2, 0.48]) { c.moveTo(sh[0], sh[1]); c.lineTo(cx + f * w * Math.cos(o.tilt || 0), cy + hgt * 0.3); }
    c.stroke();
    c.translate(cx, cy); c.rotate(o.tilt || 0);
    c.beginPath();
    c.moveTo(-w / 2, hgt * 0.3);
    c.quadraticCurveTo(-w / 2, -hgt, 0, -hgt);
    c.quadraticCurveTo(w / 2, -hgt, w / 2, hgt * 0.3);
    c.quadraticCurveTo(0, 0, -w / 2, hgt * 0.3);
    c.closePath();
    c.fillStyle = o.color; c.fill();
    c.save(); c.clip();
    c.fillStyle = o.stripe || 'rgba(255,255,255,.55)';
    for (let i = -2; i <= 2; i += 2) c.fillRect(i * w / 7 - w / 14, -hgt * 1.2, w / 7, hgt * 2);
    c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(-w, hgt * 0.05, w * 2, hgt);
    c.restore();
    c.restore();
  }

  function drawUmbrella(c, hand, s, color, tilt) {
    const r = s * 0.85;
    const cx = hand[0] + Math.sin(tilt) * s * 0.75, cy = hand[1] - Math.cos(tilt) * s * 0.75;
    c.save();
    c.strokeStyle = '#3a2f55'; c.lineWidth = Math.max(1.5, s * 0.05); c.lineCap = 'round';
    c.beginPath(); c.moveTo(hand[0], hand[1]); c.lineTo(cx, cy); c.stroke();
    c.beginPath(); c.arc(hand[0] + s * 0.06, hand[1], s * 0.06, 0, Math.PI); c.stroke();
    c.translate(cx, cy); c.rotate(tilt);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i % 2 ? '#fff' : color;
      c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r, Math.PI + i * Math.PI / 6, Math.PI + (i + 1) * Math.PI / 6); c.closePath(); c.fill();
    }
    c.fillStyle = 'rgba(0,0,0,.12)';
    for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(-r + r / 6 + i * r / 3, 0, r / 6, 0, Math.PI); c.fill(); }
    c.restore();
  }

  function drawPlane(c, x, y, k, time, light) {
    c.save(); c.translate(x, y); c.scale(k, k);
    c.lineJoin = 'round';
    // cola
    c.fillStyle = '#ff4d8d';
    c.beginPath(); c.moveTo(-12.5, -1.4); c.lineTo(-8.5, -1.6); c.lineTo(-12, -6.2); c.lineTo(-13.6, -6.2); c.closePath(); c.fill();
    // fuselaje
    c.fillStyle = '#f4f1fb';
    c.beginPath();
    c.moveTo(-13.5, -1.6); c.lineTo(8, -2.2); c.quadraticCurveTo(13.5, -2.1, 13.5, 0); c.quadraticCurveTo(13.5, 2.1, 8, 2.2); c.lineTo(-6, 2.2); c.lineTo(-13.5, 0.2); c.closePath(); c.fill();
    c.fillStyle = '#ff4d8d'; c.fillRect(-12, 0.1, 21, 0.55);
    c.fillStyle = '#7c5cff'; c.fillRect(-12, 0.65, 21, 0.4);
    // ventanillas
    c.fillStyle = '#4bb8f0';
    for (let wx = 1; wx <= 7; wx += 2) { c.beginPath(); c.arc(wx, -0.8, 0.5, 0, Math.PI * 2); c.fill(); }
    c.beginPath(); c.moveTo(9.8, -1.8); c.quadraticCurveTo(12.4, -1.7, 12.8, -0.6); c.lineTo(9.8, -0.6); c.closePath(); c.fill();
    // puerta abierta y luz
    c.fillStyle = '#2a2140'; rrect(c, DOOR - 1.4, -1.7, 2.8, 3.4, 0.4); c.fill();
    c.fillStyle = light;
    c.beginPath(); c.arc(DOOR, -2.6, 0.45, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 0.3; c.beginPath(); c.arc(DOOR, -2.6, 1.1, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1;
    // ala
    c.fillStyle = '#c8c2dc';
    c.beginPath(); c.ellipse(1.5, 0.9, 6.5, 0.75, 0, 0, Math.PI * 2); c.fill();
    // hélice
    c.fillStyle = '#555'; c.beginPath(); c.arc(13.6, 0, 0.5, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(60,60,70,.55)';
    c.beginPath(); c.ellipse(13.9, 0, 0.3, 3 * Math.abs(Math.sin(time * 37)) + 0.3, 0, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  function drawGoose(c, x, y, s, dir, time, sitting) {
    c.save(); c.translate(x, y); c.scale(dir * s / 30, s / 30);
    const fl = sitting ? 0.2 : Math.sin(time * 16);
    c.fillStyle = '#ecebf2';
    c.beginPath(); c.moveTo(-3, 0); c.quadraticCurveTo(-6, -10 - 9 * fl, -14, -12 - 12 * fl); c.quadraticCurveTo(-8, -3, -3, 2); c.fill();
    c.fillStyle = '#fff';
    c.beginPath(); c.ellipse(0, 0, 11, 6, -0.1, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 3.4; c.lineCap = 'round';
    c.beginPath(); c.moveTo(8, -2); c.quadraticCurveTo(13, -6, 12, -11); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(12.5, -12, 3, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ff9a1f'; c.beginPath(); c.moveTo(15, -13); c.lineTo(20, -11.5); c.lineTo(15, -10.5); c.fill();
    c.fillStyle = '#1a1020'; c.beginPath(); c.arc(13.5, -12.8, 0.9, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#d7d3e4';
    c.beginPath(); c.moveTo(-2, -1); c.quadraticCurveTo(-5, -7 + 8 * fl, -12, -6 + 10 * fl); c.quadraticCurveTo(-6, 1, -2, 2); c.fill();
    if (sitting) { c.strokeStyle = '#ff9a1f'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(-1, 5); c.lineTo(-1, 9); c.moveTo(2, 5); c.lineTo(2, 9); c.stroke(); }
    c.restore();
  }

  function drawCow(c, x, y, k, time, running, dir = -1) {
    c.save(); c.translate(x, y); c.scale(k * dir * -1, k);
    // patas
    const ph = running ? time * 16 : 0;
    c.strokeStyle = '#efeaf2'; c.lineWidth = 0.55; c.lineCap = 'round';
    for (const [lx, o] of [[-1.9, 0], [-1.2, Math.PI], [1.4, Math.PI], [2.0, 0]]) {
      c.beginPath(); c.moveTo(lx, -1.2); c.lineTo(lx + Math.sin(ph + o) * 0.6, 0); c.stroke();
    }
    c.fillStyle = '#efeaf2';
    rrect(c, -2.6, -2.9, 5.2, 1.9, 0.8); c.fill();
    c.fillStyle = '#1e1b26';
    c.beginPath(); c.ellipse(-1, -2.3, 0.8, 0.5, 0.3, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(1.3, -1.6, 0.6, 0.4, -0.2, 0, Math.PI * 2); c.fill();
    // cabeza (mira a la izquierda)
    const nod = running ? Math.sin(time * 16) * 0.15 : Math.sin(time * 1.5) * 0.3 + 0.5;
    c.save(); c.translate(-2.6, -2.4); c.rotate(-nod);
    c.fillStyle = '#efeaf2'; rrect(c, -1.6, -0.5, 1.7, 1.3, 0.5); c.fill();
    c.fillStyle = '#f4a9b8'; rrect(c, -1.75, 0.2, 0.8, 0.7, 0.3); c.fill();
    c.fillStyle = '#1e1b26'; c.beginPath(); c.arc(-0.9, -0.1, 0.13, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#d9c9a0'; c.fillRect(-0.6, -0.95, 0.2, 0.5); c.fillRect(-0.1, -0.95, 0.2, 0.5);
    c.restore();
    c.strokeStyle = '#efeaf2'; c.lineWidth = 0.25; c.beginPath(); c.moveTo(2.6, -2.6); c.quadraticCurveTo(3.3, -2, 3.1, -1.2); c.stroke();
    c.restore();
  }

  const DEBRIS_COLORS = { sock: '#ffffff', shirt: '#22c3ee', undies: '#ff8fc2', hat: '#ffd34d', shoe: '#3a2f55', phone: '#16121f', glasses: '#16121f', feather: '#ffffff' };

  /* ---------- Juego ---------- */
  const TPL = `
  <div class="race paraca">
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
        <div class="kicker">🎯 Cayó más cerca del centro y presenta la próxima weekly</div>
        <div class="winner"></div>
        <div class="reveal-actions">
          <button class="btn btn-ghost" type="button" data-act="again">🪂 Otro salto</button>
          <button class="btn btn-primary" type="button" data-act="done">¡Listo!</button>
        </div>
        <button class="undo" type="button" data-act="undo">No está hoy · deshacer</button>
      </div>
    </div>`;

  class Paracaidas {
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
      this.scripts = null; this.ex = null;
      this.t = 0; this.time = 0;
      this.timers = [];
      this.cam = { x: 0, h: 20, s: 5 };
      this.parts = []; this.debris = []; this.streaks = [];
      this.clouds = Array.from({ length: 30 }, () => ({ x: rnd(-280, 220), h: rnd(90, 800), r: rnd(9, 22), front: Math.random() < 0.3, vx: rnd(0.5, 2) }));

      this.setupLanes();
      this.resize(true);
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(this.el.board);
      this.unsub = Store.subscribe(() => { if (this.state === 'ready') this.syncLanes(); this.updateUI(); });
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
    jumperFor(p) {
      const h = hash(p.id + p.name);
      return { id: p.id, name: p.name, color: p.color, skin: SKINS[h % SKINS.length], hair: HAIRS[(h >>> 8) % HAIRS.length], helmet: (h >>> 12) % 3 === 0 };
    }
    setupLanes() { this.lanes = shuffle(Store.pool().map(p => this.jumperFor(p))); this.scripts = null; }
    syncLanes() {
      const pool = Store.pool(), ids = new Set(pool.map(p => p.id));
      const lanes = this.lanes.filter(l => ids.has(l.id));
      for (const p of pool) if (!lanes.some(l => l.id === p.id)) lanes.splice(util.rand(lanes.length + 1), 0, this.jumperFor(p));
      this.lanes = lanes.map(l => this.jumperFor(Store.get(l.id)));
    }

    bind() {
      const { main, board, msg } = this.el;
      main.addEventListener('click', () => this.start());
      board.addEventListener('click', e => { if (!e.target.closest('.race-msg')) this.start(); });
      msg.addEventListener('click', e => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        if (b.dataset.act === 'reset') { Store.resetRound(); util.toast('¡Nueva ronda! Todos vuelven al avión'); }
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
      const J = makeJump(this.lanes.length, idx);
      this.scripts = J.scripts; this.ex = J.ex;
      this.lastPhase = this.lanes.map(() => null);
      this.fx = this.lanes.map(() => ({}));
      this.fired = new Set();
      this.parts = []; this.debris = []; this.streaks = [];
      this.t = 0; this.flash = 1;
      this.winnerLanded = false;
      this.lastLand = Math.max(...this.scripts.map(s => s.tland + slideDur(s)));
      this.state = 'flying';
      this.updateCamera(0, true);
      Sound.whoosh();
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
      Store.recordWin(this.winner.id, 'Paracaídas');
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
          : '<div>No hay nadie en el avión</div><button class="pill-btn" type="button" data-act="panel">＋ Agregar nombres</button>';
        if (msg.innerHTML !== html) msg.innerHTML = html;
        msg.hidden = false;
        main.textContent = anyActive ? '🎉  Ronda completa' : 'Sin participantes';
        main.disabled = true;
        hint.textContent = anyActive ? 'Empezá una nueva ronda para volver a sortear' : 'Cargá nombres en el panel de participantes';
        return;
      }
      msg.hidden = true;
      const cfg = {
        ready: ['🪂  ¡A saltar!', `${pool.length} paracaidistas · gana quien caiga más cerca del centro`],
        flying: ['¡Volando!', '¿Quién cae más cerca del centro?'],
        done: ['¡Aterrizaron!', ''],
        reveal: ['¡Aterrizaron!', ''],
      }[this.state];
      main.textContent = cfg[0];
      main.disabled = this.state !== 'ready';
      hint.textContent = cfg[1];
      this.el.board.classList.toggle('can-start', this.state === 'ready');
    }

    /* ---------- Medidas y cámara ---------- */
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
    sx(x) { return this.W / 2 + (x - this.cam.x) * this.cam.s; }
    sy(h) { return this.H / 2 - (h - this.cam.h) * this.cam.s; }
    get fs() { return clamp(this.cam.s * 5.4, 44, 56); }

    /** Posición (pies) de cada uno, con el choque de cinco aplicado. */
    pos(i, t = this.t) {
      const s = this.scripts[i], ex = this.ex;
      let x = xAt(s, ex, t), h = altAt(s, t);
      const hf = ex.highfive;
      if (hf && (i === hf.a || i === hf.b)) {
        const w = bump((t - hf.tc + 1.3) / 2.6);
        if (w > 0) {
          const o = this.scripts[i === hf.a ? hf.b : hf.a];
          const ox = xAt(o, ex, t), oh = altAt(o, t);
          const side = (i === hf.a ? hf.side : -hf.side) * 1.5;
          x += ((x + ox) / 2 + side - x) * w;
          h += ((h + oh) / 2 - h) * w;
        }
      }
      return { x, h };
    }

    updateCamera(dt, snap = false) {
      const W = this.W, H = this.H;
      if (!W) return;
      let tx, th, ts;
      if (this.state === 'ready' || !this.scripts) {
        ts = clamp(Math.min((W - 40) / 64, (H - 40) / 30), 4, 11);
        tx = 0; th = (H * 0.26) / ts;
      } else {
        let x0 = Infinity, x1 = -Infinity, h0 = Infinity, h1 = -Infinity;
        const add = (x, h) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); h0 = Math.min(h0, h); h1 = Math.max(h1, h); };
        const t = this.t, fsu = this.fs / this.cam.s;
        const lastJump = Math.max(...this.scripts.map(s => s.tj));
        if (t < lastJump + 0.5) { const px = planeX(t); add(px - 15, H0 + 7); add(px + 15, H0 - 4); }
        let minAir = Infinity;
        this.scripts.forEach((s, i) => {
          const ph = phaseAt(s, t);
          if (ph === 'plane' || ph === 'cling') return;
          const p = this.pos(i, ph === 'landed' ? t : t + 0.25);   // mira un poco adelante
          const up = ph === 'canopy' || ph === 'open' || ph === 'fail' ? 2.4 : 1.4;
          add(p.x - fsu * 0.8, p.h - fsu * 0.3); add(p.x + fsu * 0.8, p.h + fsu * up);
          if (ph !== 'landed') minAir = Math.min(minAir, p.h);
        });
        if (minAir < 80 || (minAir === Infinity && t > GREEN + 1)) { add(-TARGET_R - 4, -2); add(TARGET_R + 4, 0); }
        ts = clamp(Math.min((W - 90) / Math.max(1, x1 - x0), (H - 130) / Math.max(1, h1 - h0)), 1.5, 7.5);
        tx = (x0 + x1) / 2; th = (h0 + h1) / 2 + 8 / ts;
        th = Math.max(th, (H * 0.25) / ts);
      }
      if (snap) { this.cam = { x: tx, h: th, s: ts }; this.camV = 0; return; }
      const k = 1 - Math.exp(-dt * 4.5), prevH = this.cam.h;
      this.cam.x = lerp(this.cam.x, tx, k);
      this.cam.h = lerp(this.cam.h, th, k);
      this.cam.s = Math.exp(lerp(Math.log(this.cam.s), Math.log(ts), 1 - Math.exp(-dt * 2.2)));
      this.camV = dt ? (this.cam.h - prevH) / dt : 0;
    }

    /* ---------- Bucle ---------- */
    frame(now) {
      const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000));
      this.last = now; this.time += dt;
      if (this.flash) this.flash = Math.max(0, this.flash - dt * 2.5);
      for (const cl of this.clouds) { cl.x += cl.vx * dt; if (cl.x > 240) cl.x = -280; }
      if (this.state !== 'ready' && this.scripts) {
        this.t += dt;
        if (this.state === 'flying') this.events(dt);
        this.sounds(dt);
        if (this.state === 'flying' && this.t >= this.lastLand + 1.6) {
          this.state = 'done'; this.updateUI();
          this.later(() => this.showReveal(), 150);
        }
      }
      this.stepParts(dt);
      this.updateCamera(dt);
      this.draw();
    }

    say(i, text, dur = 1.6, force = false) {
      const f = this.fx[i];
      if (!f) return;
      const busy = this.fx.filter(b => b.bubble && this.time < b.until).length;
      if (!force && (busy >= 3 || (f.bubble && this.time < f.until))) return;
      f.bubble = text; f.until = this.time + dur; f.from = this.time;
    }
    once(key) { if (this.fired.has(key)) return false; this.fired.add(key); return true; }

    events(dt) {
      const ex = this.ex, t = this.t;
      this.scripts.forEach((s, i) => {
        const ph = phaseAt(s, t);
        if (ph === this.lastPhase[i]) return;
        this.lastPhase[i] = ph;
        const p = this.pos(i), l = this.lanes[i];
        switch (ph) {
          case 'cling': this.say(i, pick(LINES.scared), SCARED - 0.3, true); break;
          case 'free':
            Sound.whoosh();
            if (s.scared) this.say(i, pick(LINES.pushed), 1.8, true);
            else if (Math.random() < 0.5) this.say(i, pick(s.free === 'sit' ? LINES.sit : LINES.jump), 1.5);
            break;
          case 'fail':
            Sound.pop();
            if (s.malf === 'laundry') {
              for (let k = 0; k < 7; k++) this.debris.push({ kind: pick(['sock', 'shirt', 'undies', 'sock']), x: p.x, h: p.h + 1.5, vx: rnd(-7, 7), vh: rnd(-4, 12), rot: rnd(0, 6), vr: rnd(-8, 8), life: 4 });
            }
            this.say(i, pick(LINES[s.malf]), 1.4, true);
            break;
          case 'open':
            Sound.noise(0.35, { ftype: 'lowpass', freq: 450, q: 0.8, vol: 0.4 });
            if (s.malf) {
              if (s.malf !== 'laundry') this.debris.push({ kind: s.malf, color: l.color, x: p.x, h: p.h + 3, vx: rnd(-3, 3), vh: 6, rot: 0, vr: rnd(-3, 3), life: 4 });
              this.say(i, pick(LINES.reserve), 1.4, true);
            }
            break;
          case 'landed': this.land(i, s, p); break;
        }
      });
      // sucesos con hora
      const hf = ex.highfive;
      if (hf && t >= hf.tc && this.once('hf')) {
        Sound.noise(0.06, { freq: 2500, q: 1.5, vol: 0.5 });
        const p = this.pos(hf.a), q = this.pos(hf.b);
        this.burst((p.x + q.x) / 2, (p.h + q.h) / 2 + 1, 12, '#ffd34d', 6);
        this.say(hf.a, pick(LINES.hf), 1.3, true);
      }
      const g = ex.goose;
      if (g && t >= g.tb && this.once('goose')) {
        Sound.tone(330, 0.16, { type: 'square', vol: 0.06, slide: 260 }); Sound.tone(330, 0.16, { type: 'square', vol: 0.06, slide: 260, when: 0.2 });
        const p = this.pos(g.i);
        for (let k = 0; k < 10; k++) this.debris.push({ kind: 'feather', x: p.x, h: p.h + 2, vx: rnd(-5, 5), vh: rnd(-2, 6), rot: rnd(0, 6), vr: rnd(-4, 4), life: 3 });
        this.say(g.i, pick(LINES.goose), 1.6, true);
        this.later(() => this.say(g.i, pick(LINES.honk), 0.9), 900);
      }
      const sf = ex.selfie;
      if (sf && t >= sf.t + 0.6 && this.once('selfie')) { Sound.clack(1); this.fx[sf.i].flash = this.time; this.say(sf.i, '📸 ¡selfie!', 1.2, true); }
      for (const lo of ex.lost) {
        if (t < lo.t || !this.once('lost' + lo.i)) continue;
        const p = this.pos(lo.i);
        this.debris.push({ kind: lo.kind, color: this.lanes[lo.i].color, x: p.x, h: p.h + 1.6, vx: rnd(-3, 3), vh: rnd(4, 8), rot: 0, vr: rnd(-9, 9), life: 3.5 });
        this.fx[lo.i].lost = lo.kind;
        this.say(lo.i, LINES.lost[lo.kind], 1.4, true);
      }
      ex.wind.forEach((w, k) => {
        if (t < w.t0 + 0.5 || !this.once('wind' + k)) return;
        Sound.noise(0.6, { ftype: 'lowpass', freq: 600, q: 0.5, vol: 0.25 });
        const flying = this.scripts.filter(s => phaseAt(s, t) === 'canopy');
        if (flying.length) this.say(pick(flying).i, pick(LINES.wind), 1.4, true);
      });
      // charla tranquila bajo el paracaídas
      this.scripts.forEach((s, i) => { if (phaseAt(s, t) === 'canopy' && Math.random() < dt * 0.12) this.say(i, pick(LINES.calm), 1.8); });
      this.scripts.forEach((s, i) => { if (phaseAt(s, t) === 'free' && Math.random() < dt * 0.15) this.say(i, pick(s.free === 'sit' ? LINES.sit : LINES.free), 1.2); });
    }

    land(i, s, p) {
      const l = this.lanes[i];
      const fx = this.fx[i];
      fx.landed = this.time;
      switch (s.style) {
        case 'pool':
          Sound.noise(0.6, { freq: 1300, q: 0.4, vol: 0.4 });
          for (let k = 0; k < 40; k++) this.parts.push({ x: p.x + rnd(-1, 1), h: 0.2, vx: rnd(-7, 7), vh: rnd(6, 16), g: 30, life: rnd(0.6, 1.1), r: rnd(0.15, 0.35), color: pick(['#bfe8ff', '#7cc8f5', '#ffffff']) });
          this.say(i, pick(LINES.pool), 1.8, true);
          break;
        case 'tree':
          Sound.noise(0.6, { freq: 3500, q: 0.5, vol: 0.18 });
          for (let k = 0; k < 18; k++) this.parts.push({ x: p.x + rnd(-2, 2), h: p.h + rnd(2, 5), vx: rnd(-3, 3), vh: rnd(0, 4), g: 6, life: rnd(1, 1.8), r: rnd(0.2, 0.35), color: pick(['#3f9b4b', '#5bbf5a', '#2e7d3c']) });
          this.say(i, pick(LINES.tree), 2, true);
          break;
        case 'roof': case 'house':
          Sound.thud(); Sound.clack(1);
          this.say(i, pick(LINES.roof), 1.8, true);
          break;
        case 'cow':
          Sound.thud();
          Sound.tone(160, 0.9, { type: 'sawtooth', vol: 0.07, slide: 105, when: 0.15 });
          this.later(() => this.say(i, pick(LINES.cow), 1.6, true), 300);
          break;
        default:
          Sound.thud();
          this.burst(p.x, 0.2, s.style === 'face' || s.style === 'drag' ? 22 : 10, '#c8b48a', 4);
          if (s.kind === 'win') {
            this.winnerLanded = true;
            Sound.cheer(2.6, 0.15);
            const r = this.el.canvas.getBoundingClientRect();
            Confetti.burst(r.left + this.sx(0), r.top + this.sy(0), { count: 80, power: 9, angle: Math.PI / 2, spread: 2.2, colors: [l.color, '#fff', '#ffd34d'] });
            this.say(i, pick(LINES.win), 2.5, true);
          } else {
            const pool = LINES[s.style] || LINES[s.kind] || LINES.near;
            this.later(() => this.say(i, pick(pool), 1.8, true), s.style === 'face' ? 500 : 150);
          }
      }
    }

    sounds(dt) {
      const t = this.t;
      const lastJump = Math.max(...this.scripts.map(s => s.tj));
      this.engineT = (this.engineT || 0) - dt;
      if (t < lastJump + 1.5 && this.engineT <= 0) { this.engineT = 0.28; Sound.tone(72, 0.34, { type: 'sawtooth', vol: 0.025 }); }
      this.windT = (this.windT || 0) - dt;
      const falling = this.scripts.some(s => phaseAt(s, t) === 'free');
      if (falling && this.windT <= 0) { this.windT = 0.5; Sound.noise(0.6, { ftype: 'lowpass', freq: 700, q: 0.5, vol: 0.07 }); }
    }

    burst(x, h, n, color, sp) {
      for (let k = 0; k < n; k++) this.parts.push({ x, h, vx: rnd(-sp, sp), vh: rnd(1, sp), g: 12, life: rnd(0.4, 0.9), r: rnd(0.15, 0.4), color });
    }
    stepParts(dt) {
      for (const p of this.parts) { p.x += p.vx * dt; p.h += p.vh * dt; p.vh -= p.g * dt; p.life -= dt; }
      this.parts = this.parts.filter(p => p.life > 0);
      for (const d of this.debris) {
        d.x += d.vx * dt; d.h += d.vh * dt; d.rot += d.vr * dt; d.life -= dt;
        d.vh += (-14 - d.vh) * Math.min(1, dt * 1.5);
        d.vx *= 1 - Math.min(1, dt * 0.8);
      }
      this.debris = this.debris.filter(d => d.life > 0);
      // líneas de velocidad en caída libre
      const v = -(this.camV || 0) * this.cam.s;
      if (v > 120) {
        const n = Math.min(4, v / 250 * dt * 60);
        for (let k = 0; k < n; k++) if (Math.random() < n / 4) this.streaks.push({ x: Math.random() * this.W, y: this.H + 20, len: rnd(20, 60) });
      }
      for (const st of this.streaks) st.y -= Math.max(300, v * 1.6) * dt;
      this.streaks = this.streaks.filter(st => st.y + st.len > -10);
    }

    /* ---------- Poses ---------- */
    poseOf(i, s, ph, t) {
      const tm = this.time, ex = this.ex;
      const STAR = { rot: Math.PI / 2 + 0.08 * Math.sin(tm * 3 + i), legs: [[-0.45, -1.2], [-0.2, -1.0]], arms: [[-2.3, -1.6], [-2.0, -1.3]], mouth: 'o', flap: true };
      const HANG = { rot: 0.05 * Math.sin(tm * 2 + i), legs: [[0.12 + 0.08 * Math.sin(tm * 2.3 + i), 0.05], [-0.06 + 0.08 * Math.sin(tm * 2.3 + i + 1), -0.02]], arms: [[2.75, 2.95], [2.45, 2.8]] };
      const freePose = () => {
        let P;
        switch (s.free) {
          case 'dive': P = { rot: Math.PI - 0.25, legs: [[0.06, 0], [-0.1, -0.08]], arms: [[3.0, 3.1], [3.25, 3.15]], mouth: 'o', flap: true }; break;
          case 'sit': P = { rot: 0.12 * Math.sin(tm * 2), legs: [[1.45, 0.1], [1.3, 0.0]], arms: [[0.9, 2.4], [1.1, 2.6]], mouth: 'smile' }; break;
          case 'swim': {
            const a = Math.sin(tm * 7);
            P = { rot: Math.PI / 2, legs: [[-0.2 + 0.3 * Math.sin(tm * 12), -0.3], [-0.2 - 0.3 * Math.sin(tm * 12), -0.3]], arms: [[-2.1 + 1.3 * a, -1.8 + 1.3 * a], [-2.1 - 1.3 * a, -1.8 - 1.3 * a]], mouth: 'o', flap: true };
            break;
          }
          case 'tumble': P = { ...STAR, rot: tm * 6 + i }; break;
          default: P = { ...STAR };
        }
        const sf = ex.selfie;
        if (sf && sf.i === i && t > sf.t && t < sf.t + 1.6) { P = { ...STAR, arms: [[1.8, 2.6], STAR.arms[1]], phone: true, mouth: 'grin', flap: false }; }
        const hf = ex.highfive;
        if (hf && (hf.a === i || hf.b === i)) {
          if (t > hf.tc - 0.5 && t < hf.tc) P = { ...STAR, arms: [[-3.0, -3.0], STAR.arms[1]], mouth: 'grin' };
          if (t >= hf.tc && t < hf.tc + 0.9) P = { ...STAR, rot: STAR.rot + (t - hf.tc) * 9 * (i === hf.a ? 1 : -1) };
        }
        const g = ex.goose;
        if (g && g.i === i && g.type === 'hit' && t >= g.tb && t < g.tb + 1.1) P = { ...STAR, rot: STAR.rot + (t - g.tb) * 11, dizzy: true };
        if (this.fx[i].lost && P.mouth !== 'grin') P.mouth = 'o';
        return P;
      };
      switch (ph) {
        case 'plane': return null;
        case 'cling': return { rot: -0.5 + 0.12 * Math.sin(tm * 9), legs: [[0.7 * Math.sin(tm * 14), 0.3], [-0.7 * Math.sin(tm * 14), 0.2]], arms: [[3.0, 3.1], [2.8, 3.0]], mouth: 'o' };
        case 'free': return freePose();
        case 'fail': {
          const spin = s.malf === 'tangle' ? tm * 7 : 0.3 * Math.sin(tm * 10);
          const w = Math.sin(tm * 15) * 0.7;
          return { rot: spin, legs: [[0.5 * Math.sin(tm * 13), 0.2], [-0.5 * Math.sin(tm * 13), 0.1]], arms: [[2.4 + w, 2.8], [2.4 - w, 2.9]], mouth: 'o' };
        }
        case 'open': {
          const F = freePose(), p = clamp((t - s.tEff) / OPEN, 0, 1);
          return { ...HANG, rot: lerp(((F.rot % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI, 0, smooth(p)), mouth: 'o' };
        }
        case 'canopy': {
          const left = s.tland - t;
          const g = ex.goose;
          if (left < 0.9 && s.style !== 'tree') return { ...HANG, legs: [[0.6, 0.15], [0.45, 0.1]] };
          return { ...HANG, mouth: g && g.i === i && t > g.tb && t < g.tb + 1.2 ? 'o' : 'smile' };
        }
      }
      // en el piso
      const u = t - s.tland, w = 0.25 * Math.sin(tm * 9);
      const STAND = { rot: 0, legs: [[0.08, 0], [-0.08, 0]], arms: [[0.25, 0.1], [-0.2, -0.05]], snap: true };
      const SIT = { rot: 0, legs: [[1.5, 0], [1.4, 0.05]], arms: [[-0.5, -0.3], [-0.7, -0.4]], snap: true };
      switch (s.style) {
        case 'perfect':
          return u < 0.25 ? { ...STAND, legs: [[0.5, -0.6], [0.4, -0.5]] } : { ...STAND, arms: [[2.6 + w, 2.9 + w], [-2.6 - w, -2.9 - w]], mouth: 'grin' };
        case 'stand': return u < 0.3 ? { ...STAND, legs: [[0.5, -0.6], [0.4, -0.5]] } : { ...STAND, arms: [[1.2, 2.6], [-1.2, -2.6]] };
        case 'roll': {
          if (u < 0.8) return { rot: (Math.sign(s.xLand - s.xTouch) || 1) * (u / 0.8) * Math.PI * 2, legs: [[1.9, -0.6], [1.7, -0.5]], arms: [[1.2, 1.9], [1.0, 1.7]], snap: true, mouth: 'o' };
          return u < 1.8 ? { ...SIT, dizzy: true } : { ...STAND, arms: [[2.6 + w, 2.9 + w], [0.2, 0.1]] };
        }
        case 'butt': return { ...SIT, mouth: u < 1 ? 'o' : 'smile' };
        case 'face': return { rot: 2.55, legs: [[0.3 + 0.4 * Math.sin(tm * 10), -0.2], [-0.2 + 0.4 * Math.sin(tm * 10 + 1), -0.3]], arms: [[2.6, 2.8], [-0.4, 0.1]], snap: true, sink: this.fs * 0.12 };
        case 'drag': {
          const dir = Math.sign(s.xLand - s.xTouch) || 1;
          const fl = u < 1.6 ? Math.sin(tm * 14) * 0.5 : 0;
          return { rot: Math.PI / 2, flip: dir < 0, legs: [[-0.3 + fl, -0.6], [-0.1 - fl, -0.5]], arms: [[-2.6 + fl, -2.9], [-2.3 - fl, -2.6]], snap: true, mouth: 'o', dizzy: u > 1.6 };
        }
        case 'tree': return { rot: 0.12 * Math.sin(tm * 2), legs: [[0.15 * Math.sin(tm * 3), 0.05], [-0.1, -0.05]], arms: [[2.75, 2.95], [2.45, 2.8]], mouth: 'smile' };
        case 'pool': return u < 1.6 ? { ...STAND, arms: [[2.6 + w * 2, 2.9], [-2.6 + w * 2, -2.9]], mouth: 'o', snap: true, sink: this.fs * 0.45 } : { ...STAND, arms: [[1.8, 1.6], [-1.8, -1.6]], snap: true, sink: this.fs * 0.4 };
        case 'house': return { ...SIT, arms: [[2.6 + w, 2.9 + w], [-0.6, -0.4]] };
        case 'cow': return { rot: 0, legs: [[1.0, 0.5], [0.85, 0.45]], arms: [[2.8 + 0.5 * Math.sin(tm * 12), 3.0], [1.2, 1.0]], snap: true, mouth: 'grin' };
      }
      return STAND;
    }

    /* ---------- Dibujo ---------- */
    draw() {
      const c = this.ctx, W = this.W, H = this.H;
      if (!W) return;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const t = this.t, k = this.cam.s;
      // cielo: más oscuro cuanto más alto
      const hTop = this.cam.h + H / 2 / k, hBot = this.cam.h - H / 2 / k;
      const col = h => { const q = clamp(h / 800, 0, 1); return `rgb(${Math.round(lerp(150, 52, q))},${Math.round(lerp(208, 110, q))},${Math.round(lerp(255, 214, q))})`; };
      const sky = c.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, col(hTop)); sky.addColorStop(1, col(hBot));
      c.fillStyle = sky; c.fillRect(0, 0, W, H);
      // sol
      const sun = c.createRadialGradient(W * 0.85, H * 0.14, 0, W * 0.85, H * 0.14, Math.min(W, H) * 0.25);
      sun.addColorStop(0, 'rgba(255,250,215,.95)'); sun.addColorStop(0.15, 'rgba(255,245,200,.6)'); sun.addColorStop(1, 'rgba(255,245,200,0)');
      c.fillStyle = sun; c.fillRect(0, 0, W, H);

      this.drawClouds(c, false);
      this.drawGround(c);

      if (this.state !== 'ready' && this.scripts) {
        const lastJump = Math.max(...this.scripts.map(s => s.tj));
        if (t < lastJump + 6) drawPlane(c, this.sx(planeX(t)), this.sy(H0), k, this.time, t >= GREEN ? '#3dff7a' : '#ff3d5f');
        for (const d of this.debris) this.drawDebris(c, d);
        // los que están más arriba se dibujan primero
        const order = this.scripts.map((s, i) => i).sort((a, b) => this.pos(b).h - this.pos(a).h);
        const labels = [];
        for (const i of order) { const L = this.drawJumper(c, i); if (L) labels.push(L); }
        this.drawGoose(c);
        for (const p of this.parts) {
          c.globalAlpha = clamp(p.life * 2, 0, 1); c.fillStyle = p.color;
          c.beginPath(); c.arc(this.sx(p.x), this.sy(p.h), clamp(p.r * k, 1, 6), 0, Math.PI * 2); c.fill();
        }
        c.globalAlpha = 1;
        this.drawClouds(c, true);
        c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 1.5;
        c.beginPath(); for (const st of this.streaks) { c.moveTo(st.x, st.y); c.lineTo(st.x, st.y + st.len); } c.stroke();
        this.spreadLabels(c, labels);
        for (const L of labels) this.drawLabel(c, L);
        this.drawStandings(c);
        if (t > GREEN - 0.2 && t < GREEN + 1.1) this.banner(c, '¡LUZ VERDE!', '#3dff7a', (t - GREEN + 0.2) / 1.3);
      } else {
        this.drawLineup(c);
      }
      if (this.flash) { c.fillStyle = `rgba(255,255,255,${this.flash})`; c.fillRect(0, 0, W, H); }
    }

    drawClouds(c, front) {
      const k = this.cam.s;
      for (const cl of this.clouds) {
        if (cl.front !== front) continue;
        const x = this.sx(cl.x), y = this.sy(cl.h), r = cl.r * k;
        if (x + r * 2.5 < 0 || x - r * 2.5 > this.W || y + r < 0 || y - r > this.H) continue;
        c.fillStyle = front ? 'rgba(255,255,255,.78)' : 'rgba(255,255,255,.9)';
        c.beginPath();
        c.arc(x - r * 0.9, y, r * 0.65, 0, Math.PI * 2);
        c.arc(x, y - r * 0.3, r * 0.85, 0, Math.PI * 2);
        c.arc(x + r * 0.95, y, r * 0.6, 0, Math.PI * 2);
        c.rect(x - r * 0.9, y, r * 1.85, r * 0.6);
        c.fill();
      }
    }

    drawGround(c) {
      const k = this.cam.s, W = this.W, H = this.H, y0 = this.sy(0);
      if (y0 > H + 400) return;
      // cerros lejanos
      const off = this.cam.x * k * 0.35;
      c.fillStyle = '#8fc6a2';
      c.beginPath(); c.moveTo(0, y0);
      for (let x = 0; x <= W + 20; x += 20) c.lineTo(x, y0 - (26 + 18 * Math.sin((x + off) * 0.011) + 10 * Math.sin((x + off) * 0.027)) * Math.min(1.4, k / 4));
      c.lineTo(W, y0); c.closePath(); c.fill();
      c.fillStyle = '#6fb784';
      c.beginPath(); c.moveTo(0, y0);
      for (let x = 0; x <= W + 20; x += 20) c.lineTo(x, y0 - (12 + 9 * Math.sin((x + off * 1.6) * 0.017 + 2)) * Math.min(1.4, k / 4));
      c.lineTo(W, y0); c.closePath(); c.fill();
      // pasto
      const g = c.createLinearGradient(0, y0, 0, H);
      g.addColorStop(0, '#5cc46a'); g.addColorStop(1, '#3a9a50');
      c.fillStyle = g; c.fillRect(0, y0, W, Math.max(0, H - y0));
      const t = this.t;
      // árboles
      for (const key of ['tree', 'tree2']) {
        const sp = SPOTS[key], x = this.sx(sp.x);
        c.fillStyle = '#7a4f2f'; c.fillRect(x - 0.6 * k, this.sy(6), 1.2 * k, 6 * k);
        c.fillStyle = '#2e7d3c';
        c.beginPath(); c.arc(x - 2.2 * k, this.sy(8.5), 3.2 * k, 0, Math.PI * 2); c.arc(x + 2.2 * k, this.sy(8.5), 3.2 * k, 0, Math.PI * 2); c.arc(x, this.sy(11), 4 * k, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.arc(x - 1 * k, this.sy(12), 2 * k, 0, Math.PI * 2); c.fill();
      }
      // casa
      { const sp = SPOTS.house, x0 = this.sx(sp.x - 8), x1 = this.sx(sp.x + 8);
        c.fillStyle = '#f2e3c9'; c.fillRect(x0, this.sy(5.5), x1 - x0, 5.5 * k);
        c.fillStyle = '#7a4f2f'; c.fillRect(this.sx(sp.x - 1.2), this.sy(3.2), 2.4 * k, 3.2 * k);
        c.fillStyle = '#7cc8f5'; c.fillRect(this.sx(sp.x - 6), this.sy(4), 3 * k, 2 * k); c.fillRect(this.sx(sp.x + 3), this.sy(4), 3 * k, 2 * k);
        c.fillStyle = '#c8473b'; c.fillRect(this.sx(sp.x + 4), this.sy(10.5), 1.6 * k, 4 * k);
        c.fillStyle = '#e0584a';
        c.beginPath(); c.moveTo(this.sx(sp.x - 9.5), this.sy(5.3)); c.lineTo(this.sx(sp.x), this.sy(9.4)); c.lineTo(this.sx(sp.x + 9.5), this.sy(5.3)); c.closePath(); c.fill(); }
      // pileta
      { const sp = SPOTS.pool, x = this.sx(sp.x), rx = sp.w / 2 * k, ry = Math.max(4, rx * 0.16);
        c.fillStyle = '#e8eef5'; c.beginPath(); c.ellipse(x, y0, rx + 0.8 * k, ry + 0.4 * k, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#3fa7e6'; c.beginPath(); c.ellipse(x, y0, rx, ry, 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 1.2;
        c.beginPath(); c.ellipse(x + Math.sin(this.time) * rx * 0.2, y0, rx * 0.5, ry * 0.4, 0, 0, Math.PI); c.stroke(); }
      // diana
      { const x = this.sx(0), R = TARGET_R * k, ry = Math.max(5, R * 0.16);
        for (let r = RINGS; r >= 1; r--) {
          c.fillStyle = r === 1 ? '#ffd34d' : r % 2 ? '#ffffff' : '#ff3d5f';
          c.beginPath(); c.ellipse(x, y0, R * r / RINGS, ry * r / RINGS, 0, 0, Math.PI * 2); c.fill();
        }
      }
      // manga de viento
      { const x = this.sx(-9), top = this.sy(6.5), wnd = this.ex ? windAt(this.ex, t) : 0;
        c.strokeStyle = '#d6d0e2'; c.lineWidth = Math.max(1.5, 0.3 * k); c.beginPath(); c.moveTo(x, y0); c.lineTo(x, top); c.stroke();
        const dir = (Math.sign(wnd) || 1), len = (2.4 + Math.abs(wnd) * 0.15) * k, fl = Math.sin(this.time * 9) * 0.06;
        c.save(); c.translate(x, top); c.scale(dir, 1); c.rotate(0.25 - Math.min(0.2, Math.abs(wnd) * 0.02) + fl);
        for (let s = 0; s < 4; s++) {
          c.fillStyle = s % 2 ? '#fff' : '#ff7a45';
          const a = s / 4, b = (s + 1) / 4, h0 = 0.8 * k * (1 - a * 0.5), h1 = 0.8 * k * (1 - b * 0.5);
          c.beginPath(); c.moveTo(a * len, -h0 / 2); c.lineTo(b * len, -h1 / 2); c.lineTo(b * len, h1 / 2); c.lineTo(a * len, h0 / 2); c.fill();
        }
        c.restore(); }
      // vaca (si nadie la montó todavía, pasta)
      const rider = this.scripts && this.scripts.find(s => s.style === 'cow');
      const ridden = rider && t >= rider.tland;
      if (!ridden) drawCow(c, this.sx(SPOTS.cow.x), y0, Math.max(k, this.fs / 5), this.time, false);
    }

    drawLineup(c) {
      const n = this.lanes.length, fs = this.fs;
      const gap = Math.min(84, (this.W - 30) / Math.max(1, n));
      this.lanes.forEach((l, i) => {
        const x = this.W / 2 + (i - (n - 1) / 2) * gap, y = this.sy(0) - (i % 2) * fs * 0.1;
        const G = drawGuy(c, x, y, fs, { rot: 0, legs: [[0.08, 0], [-0.08, 0]], arms: [[0.3 + 0.1 * Math.sin(this.time * 2 + i), 0.1], [-0.2, -0.05]], snap: true, color: l.color, skin: l.skin, hair: l.hair, helmet: l.helmet, time: this.time });
        this.drawLabel(c, { x, y: G.head[1] - G.HR - 6 - (i % 2) * 22 * (gap < 70), text: l.name, color: l.color, max: gap < 70 ? 120 : gap - 8 });
      });
    }

    drawJumper(c, i) {
      const s = this.scripts[i], l = this.lanes[i], t = this.t, ph = phaseAt(s, t);
      if (ph === 'plane') return null;
      const fs = this.fs, k = this.cam.s, fx = this.fx[i];
      const P = this.poseOf(i, s, ph, t);
      const p = this.pos(i);
      let x = this.sx(p.x), y;
      const base = { color: l.color, skin: l.skin, hair: l.hair, helmet: l.helmet, time: this.time };
      const vx = (xAt(s, this.ex, t + 0.05) - xAt(s, this.ex, t - 0.05)) / 0.1;
      const tilt = clamp(vx * 0.025, -0.4, 0.4);
      let G;
      if (ph === 'cling') {
        x = this.sx(planeX(t) + DOOR - 0.6);
        G = drawGuy(c, x, this.sy(H0 - 1.2), fs, { ...base, ...P });
      } else if (ph === 'landed') {
        const sp = s.spot ? SPOTS[s.spot] : null;
        if (s.style === 'tree') {
          // paracaídas enganchado en la copa
          const tx = this.sx(sp.x);
          G = drawGuy(c, x, this.sy(s.groundH) - fs * 0.4, fs, { ...base, ...P, rot: P.rot });
          c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 0.9;
          c.beginPath(); c.moveTo(G.sh[0], G.sh[1]); c.lineTo(tx + (x - tx) * 0.3, this.sy(13.5)); c.moveTo(G.sh[0], G.sh[1]); c.lineTo(tx - (x - tx) * 0.5, this.sy(12.5)); c.stroke();
          c.fillStyle = l.color; c.globalAlpha = 0.92;
          c.beginPath(); c.ellipse(tx, this.sy(13.6), 4.6 * k, 1.6 * k, (x - tx) > 0 ? 0.2 : -0.2, Math.PI, Math.PI * 2); c.fill();
          c.globalAlpha = 1;
        } else if (s.style === 'cow') {
          const u = t - s.tland, run = u < 3.2 && u > 0;
          const y0 = this.sy(0);
          const ck = Math.max(k, fs / 5);
          drawCow(c, x, y0, ck, this.time, run, u < 1.5 ? -1 : 1);
          G = drawGuy(c, x + 0.3 * ck * (u < 1.5 ? 1 : -1), y0 - 2.9 * ck - (run ? Math.abs(Math.sin(this.time * 16)) * 0.5 * ck : 0), fs, { ...base, ...P, snap: true });
        } else if (s.style === 'pool') {
          const y0 = this.sy(0);
          c.save(); c.beginPath(); c.rect(0, 0, this.W, y0 + 1); c.clip();
          G = drawGuy(c, x, y0, fs, { ...base, ...P });
          c.restore();
          c.fillStyle = l.color; c.globalAlpha = 0.8;
          c.beginPath(); c.ellipse(x - Math.sign(s.xLand - sp.x || 1) * fs * 0.9, y0, fs * 0.8, fs * 0.12, 0, 0, Math.PI * 2); c.fill();
          c.globalAlpha = 1;
          c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.3;
          const rr = fs * (0.35 + 0.15 * Math.sin(this.time * 4));
          c.beginPath(); c.ellipse(x, y0, rr, rr * 0.2, 0, 0, Math.PI * 2); c.stroke();
        } else {
          const gy = this.sy(s.groundH);
          // paracaídas que se desinfla al costado
          const u = t - s.tland, away = Math.sign(s.xLand) || 1;
          if (s.gear === 'chute') {
            if (s.style === 'drag' && u < slideDur(s)) {
              drawCanopy(c, [x + away * fs * 0.4, gy - fs * 0.15], fs, { color: l.color, tilt: away * 1.35, open: 1 });
            } else {
              const q = clamp(u / 0.9, 0, 1);
              const hx = x + away * fs * (0.6 + 0.5 * q);
              c.fillStyle = l.color;
              c.beginPath(); c.ellipse(hx, gy - fs * 0.05, fs * (0.55 + 0.25 * q), fs * (0.6 * (1 - q) + 0.16), 0, Math.PI, Math.PI * 2); c.fill();
              c.fillStyle = 'rgba(255,255,255,.4)';
              c.beginPath(); c.ellipse(hx, gy - fs * 0.05, fs * (0.3 + 0.15 * q), fs * (0.4 * (1 - q) + 0.09), 0, Math.PI, Math.PI * 2); c.fill();
            }
          }
          G = drawGuy(c, x, gy, fs, { ...base, ...P });
          if (s.gear === 'umbrella') drawUmbrella(c, G.hands[0], fs, l.color, 0.15);
          if (s.style === 'face' && u > 0.1) {
            c.fillStyle = '#c8b48a'; c.beginPath(); c.ellipse(G.head[0], gy, fs * 0.22, fs * 0.07, 0, 0, Math.PI * 2); c.fill();
          }
        }
        if (P.dizzy || s.style === 'face') {
          for (let kk = 0; kk < 3; kk++) {
            const a = this.time * 4 + kk * 2.1;
            star(c, G.head[0] + Math.cos(a) * fs * 0.22, G.head[1] - fs * 0.2 + Math.sin(a) * fs * 0.06, Math.max(2, fs * 0.06), '#ffd34d');
          }
        }
      } else {
        y = this.sy(p.h) - fs * 0.4;
        G = drawGuy(c, x, y, fs, { ...base, ...P });
        if (ph === 'fail') this.drawMalf(c, s, G, fs, l);
        if (ph === 'open' || ph === 'canopy') {
          const open = ph === 'open' ? clamp((t - s.tEff) / OPEN, 0, 1) : 1;
          if (s.gear === 'umbrella') drawUmbrella(c, G.hands[0], fs, l.color, tilt * 0.6);
          else drawCanopy(c, G.sh, fs, { color: s.malf ? '#f1eff8' : l.color, stripe: s.malf ? l.color : null, tilt, open: 1 - (1 - open) ** 3 });
        }
        if (fx.flash && this.time - fx.flash < 0.25) {
          c.fillStyle = `rgba(255,255,255,${1 - (this.time - fx.flash) / 0.25})`;
          c.beginPath(); c.arc(G.hands[0][0], G.hands[0][1], fs * 0.8, 0, Math.PI * 2); c.fill();
        }
        if (P.dizzy) for (let kk = 0; kk < 3; kk++) { const a = this.time * 6 + kk * 2.1; star(c, G.head[0] + Math.cos(a) * fs * 0.22, G.head[1] - fs * 0.15 + Math.sin(a) * fs * 0.08, Math.max(2, fs * 0.06), '#ffd34d'); }
      }
      // etiqueta
      let top = G.head[1] - G.HR - 6;
      if (ph === 'open' || ph === 'canopy' || ph === 'fail') top = Math.min(top, G.sh[1] - fs * 1.75);
      const gs = this.ex.goose;
      if (ph === 'canopy' && gs && gs.i === i && gs.type === 'perch' && t > gs.tb - 0.4) top -= fs * 0.55;
      const landed = ph === 'landed';
      let text = l.name;
      if (landed && t - s.tland > 0.5) {
        const sp = s.spot ? SPOTS[s.spot] : null;
        text += sp ? ` · ${sp.icon}` : ` · ${s.dist.toFixed(1).replace('.', ',')} m`;
        if (this.state !== 'flying' && l === this.winner) text = '👑 ' + text;
      }
      return { x: G.head[0], y: top, text, color: l.color, fx };
    }

    drawMalf(c, s, G, fs, l) {
      const sh = G.sh, tm = this.time;
      c.save();
      if (s.malf === 'tangle') {
        c.strokeStyle = l.color; c.lineWidth = Math.max(2, fs * 0.08); c.lineCap = 'round';
        for (let k = 0; k < 3; k++) {
          c.beginPath(); c.moveTo(sh[0], sh[1]);
          for (let j = 1; j <= 8; j++) c.lineTo(sh[0] + Math.sin(tm * 9 + j + k * 2) * fs * 0.18, sh[1] - j * fs * 0.15);
          c.stroke();
        }
        c.fillStyle = l.color; c.beginPath(); c.arc(sh[0], sh[1] - fs * 1.25, fs * 0.2, 0, Math.PI * 2); c.fill();
      } else if (s.malf === 'tiny') {
        drawCanopy(c, sh, fs, { color: l.color, scale: 0.28, tilt: 0.2 * Math.sin(tm * 5), open: 1 });
      } else {
        c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 1;
        c.beginPath(); c.moveTo(sh[0], sh[1]); c.lineTo(sh[0] + Math.sin(tm * 7) * fs * 0.2, sh[1] - fs * 0.9); c.stroke();
        c.fillStyle = '#ff8fc2'; c.beginPath(); c.arc(sh[0] + Math.sin(tm * 7) * fs * 0.2, sh[1] - fs * 0.95, fs * 0.12, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }

    drawDebris(c, d) {
      const x = this.sx(d.x), y = this.sy(d.h), fs = this.fs * 0.5;
      if (x < -50 || x > this.W + 50 || y < -50 || y > this.H + 50) return;
      c.save(); c.translate(x, y); c.rotate(d.rot); c.globalAlpha = clamp(d.life, 0, 1);
      const col = d.color || DEBRIS_COLORS[d.kind] || '#fff';
      c.fillStyle = col; c.strokeStyle = col; c.lineCap = 'round';
      switch (d.kind) {
        case 'sock': c.lineWidth = fs * 0.22; c.beginPath(); c.moveTo(0, -fs * 0.4); c.lineTo(0, fs * 0.15); c.lineTo(fs * 0.3, fs * 0.3); c.stroke(); c.strokeStyle = '#ff4d8d'; c.lineWidth = fs * 0.08; c.beginPath(); c.moveTo(-fs * 0.1, -fs * 0.3); c.lineTo(fs * 0.1, -fs * 0.3); c.stroke(); break;
        case 'shirt': c.beginPath(); c.moveTo(-fs * 0.3, -fs * 0.3); c.lineTo(fs * 0.3, -fs * 0.3); c.lineTo(fs * 0.5, -fs * 0.05); c.lineTo(fs * 0.3, 0); c.lineTo(fs * 0.3, fs * 0.35); c.lineTo(-fs * 0.3, fs * 0.35); c.lineTo(-fs * 0.3, 0); c.lineTo(-fs * 0.5, -fs * 0.05); c.closePath(); c.fill(); break;
        case 'undies': c.beginPath(); c.moveTo(-fs * 0.35, -fs * 0.2); c.lineTo(fs * 0.35, -fs * 0.2); c.lineTo(fs * 0.25, fs * 0.15); c.lineTo(0, fs * 0.05); c.lineTo(-fs * 0.25, fs * 0.15); c.closePath(); c.fill(); c.fillStyle = '#fff'; c.font = `${fs * 0.3}px sans-serif`; c.textAlign = 'center'; c.fillText('♥', 0, -fs * 0.02); break;
        case 'hat': c.beginPath(); c.arc(0, 0, fs * 0.3, Math.PI, 0); c.fill(); c.fillRect(0, -fs * 0.04, fs * 0.45, fs * 0.08); break;
        case 'shoe': rrect(c, -fs * 0.3, -fs * 0.12, fs * 0.6, fs * 0.24, fs * 0.1); c.fill(); c.fillStyle = '#fff'; c.fillRect(-fs * 0.3, fs * 0.06, fs * 0.6, fs * 0.06); break;
        case 'phone': rrect(c, -fs * 0.14, -fs * 0.25, fs * 0.28, fs * 0.5, fs * 0.05); c.fill(); c.fillStyle = '#4bb8f0'; c.fillRect(-fs * 0.1, -fs * 0.2, fs * 0.2, fs * 0.38); break;
        case 'glasses': c.lineWidth = fs * 0.06; c.beginPath(); c.arc(-fs * 0.15, 0, fs * 0.12, 0, Math.PI * 2); c.moveTo(fs * 0.27, 0); c.arc(fs * 0.15, 0, fs * 0.12, 0, Math.PI * 2); c.moveTo(-fs * 0.03, 0); c.lineTo(fs * 0.03, 0); c.stroke(); break;
        case 'feather': c.beginPath(); c.ellipse(0, 0, fs * 0.08, fs * 0.25, 0, 0, Math.PI * 2); c.fill(); break;
        case 'tangle': c.lineWidth = fs * 0.12; c.beginPath(); for (let j = 0; j < 10; j++) c.lineTo(Math.sin(j * 1.7) * fs * 0.4, (j - 5) * fs * 0.18); c.stroke(); break;
        case 'tiny': drawCanopy(c, [0, fs * 0.6], fs * 2, { color: col, scale: 0.28, open: 1 }); break;
      }
      c.restore();
    }

    drawGoose(c) {
      const g = this.ex && this.ex.goose;
      if (!g) return;
      const t = this.t, s = this.scripts[g.i], fs = this.fs;
      const sp = 26;
      let gx, gh, sitting = false;
      const target = this.pos(g.i, g.tb);
      const top = g.type === 'perch' ? fs * 2.15 / this.cam.s : fs * 0.9 / this.cam.s;
      if (t < g.tb) {
        if (t < g.tb - 3.5) return;
        gx = target.x - g.dir * sp * (g.tb - t); gh = this.pos(g.i, t).h + top;
      } else if (g.type === 'perch' && t < s.tland - 0.3) {
        const p = this.pos(g.i); gx = p.x; gh = p.h + top; sitting = true;
      } else {
        const t1 = g.type === 'perch' ? s.tland - 0.3 : g.tb;
        if (t > t1 + 3) return;
        const base = g.type === 'perch' ? this.pos(g.i, t1) : target;
        gx = base.x + g.dir * sp * (t - t1); gh = base.h + top + 6 * (t - t1);
      }
      drawGoose(c, this.sx(gx), this.sy(gh), fs * 0.85, g.dir, this.time, sitting);
    }

    /** Corre hacia arriba las etiquetas que se pisan. */
    spreadLabels(c, labels) {
      const fsz = clamp(this.fs * 0.42, 11, 15), ph = fsz + 6;
      c.font = `800 ${fsz}px Nunito, sans-serif`;
      for (const L of labels) L.w = Math.min(L.max || 150, c.measureText(L.text).width) + 14;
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

    drawLabel(c, L) {
      const fsz = clamp(this.fs * 0.42, 11, 15);
      c.font = `800 ${fsz}px Nunito, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const text = ellipsize(c, L.text, L.max || 150);
      const tw = c.measureText(text).width, ph = fsz + 6, pw = tw + 12;
      const y = clamp(L.y - ph / 2, ph / 2 + 2, this.H - ph / 2 - 2), x = clamp(L.x, pw / 2 + 2, this.W - pw / 2 - 2);
      c.fillStyle = L.color; rrect(c, x - pw / 2, y - ph / 2, pw, ph, ph / 2); c.fill();
      c.fillStyle = '#fff'; c.fillText(text, x, y + 0.5);
      const f = L.fx;
      if (f && f.bubble && this.time < f.until) {
        const a = clamp(Math.min((this.time - f.from) * 8, (f.until - this.time) * 4), 0, 1);
        c.font = `800 ${fsz}px Nunito, sans-serif`;
        const bt = ellipsize(c, f.bubble, 220), bw = c.measureText(bt).width + 16, bh = fsz + 10;
        const bx = clamp(x, bw / 2 + 2, this.W - bw / 2 - 2), by = y - ph / 2 - bh / 2 - 8;
        c.globalAlpha = a;
        c.fillStyle = '#fff'; rrect(c, bx - bw / 2, by - bh / 2, bw, bh, 9); c.fill();
        c.beginPath(); c.moveTo(x - 5, by + bh / 2 - 1); c.lineTo(x + 5, by + bh / 2 - 1); c.lineTo(x, by + bh / 2 + 6); c.fill();
        c.fillStyle = '#2a1650'; c.fillText(bt, bx, by + 0.5);
        c.globalAlpha = 1;
      }
    }

    drawStandings(c) {
      const t = this.t;
      const landed = this.scripts.map((s, i) => ({ s, i })).filter(o => t >= o.s.tland + 0.5).sort((a, b) => a.s.dist - b.s.dist);
      const air = this.scripts.length - landed.length;
      const rows = landed.length + (air ? 1 : 0);
      if (!landed.length) return;
      const fsz = 12, rh = 18, w = 168, h = 26 + rows * rh;
      c.save();
      c.fillStyle = 'rgba(16,8,40,.62)'; rrect(c, 10, 10, w, h, 10); c.fill();
      c.font = `900 10px Nunito, sans-serif`; c.fillStyle = 'rgba(255,255,255,.7)'; c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText('🎯 MÁS CERCA DEL CENTRO', 20, 23);
      landed.forEach((o, r) => {
        const y = 23 + (r + 1) * rh, l = this.lanes[o.i];
        c.font = `800 ${fsz}px Nunito, sans-serif`;
        c.fillStyle = r === 0 ? '#ffd34d' : '#fff'; c.textAlign = 'left';
        c.fillText(String(r + 1), 20, y);
        c.fillStyle = l.color; c.beginPath(); c.arc(38, y, 4, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#fff'; c.fillText(ellipsize(c, l.name, 72), 47, y);
        const sp = o.s.spot ? SPOTS[o.s.spot] : null;
        c.textAlign = 'right'; c.fillStyle = 'rgba(255,255,255,.8)';
        c.fillText(sp ? sp.icon : `${o.s.dist.toFixed(1).replace('.', ',')} m`, w, y);
      });
      if (air) {
        c.font = `700 ${fsz}px Nunito, sans-serif`; c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,.6)';
        c.fillText(`🪂 ${air} en el aire…`, 20, 23 + (landed.length + 1) * rh);
      }
      c.restore();
    }

    banner(c, text, color, p) {
      const a = clamp(Math.min(p * 5, (1 - p) * 4), 0, 1);
      const sz = clamp(this.W * 0.07, 28, 64) * (0.8 + 0.2 * Math.min(1, p * 4));
      c.save(); c.globalAlpha = a;
      c.font = `700 ${sz}px Fredoka, Nunito, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = sz * 0.14; c.strokeStyle = '#1b0e38'; c.strokeText(text, this.W / 2, this.H * 0.3);
      c.fillStyle = color; c.fillText(text, this.W / 2, this.H * 0.3);
      c.restore();
    }
  }

  let inst = null;
  Games.register({
    id: 'paracaidas',
    title: 'Paracaídas',
    icon: '<span class="tab-emoji" aria-hidden="true">🪂</span>',
    mount(el) { inst = new Paracaidas(el); },
    unmount() { if (inst) inst.destroy(); inst = null; },
  });

  window.Selector.paraSim = { makeJump, altAt, phaseAt, current: () => inst };
})();
