/* Minijuego: Paracaidistas.
   Todos saltan del avión, caen en caída libre, abren el paracaídas (a veces no a la primera…) y tratan
   de aterrizar en la diana. Se cuelgan unos de otros, se enredan, los gansos se llevan a alguno…
   Al final un juez mide quién quedó más cerca del centro: esa persona presenta.
   Justicia: el ganador se sortea ANTES de saltar (azar criptográfico, uniforme). Después se arma un
   salto al azar para todos en el que ese ganador queda más cerca del centro que el resto. Lo que pasa
   en el aire (choques, enredos, gansos) nunca cambia dónde termina cada uno, salvo a quien se llevan
   los gansos, que no es nunca el ganador. */
(() => {
  'use strict';
  const { Store, Sound, Confetti, Games, util } = window.Selector;

  /* ---------- Constantes del salto (metros y segundos de juego) ---------- */
  const H0 = 600;            // altura del avión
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
  const fmt = d => `${d.toFixed(1).replace('.', ',')} m`;
  function shuffleR(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* ---------- Guion del salto ---------- */
  /** Altura de los pies en el instante t. */
  function altAt(s, t) {
    if (s.carried && t > s.carried.tk) return s.carried.hk + 7 * (t - s.carried.tk);
    if (s.attach && t >= s.attach.tg) return altAttached(s, t);
    if (t <= s.tj) return H0;
    const tf = Math.min(t, s.tEff) - s.tj;
    let h = H0 - (tf < 1 ? s.vf * tf * tf / 2 : s.vf * (tf - 0.5));
    if (t <= s.tEff) return Math.max(s.groundH, h);
    const u = Math.min(t - s.tEff, OPEN);
    h -= s.vf * u - (s.vf - s.vc) * u * u / (2 * OPEN);
    if (t <= s.tEff + OPEN) return h;
    return Math.max(s.groundH, h - s.vc * (t - s.tEff - OPEN));
  }
  /** Colgado de las piernas de otro, o haciendo surf sobre su paracaídas; después se suelta y abre el suyo. */
  function altAttached(s, t) {
    const a = s.attach;
    if (t <= a.tr) return altAt(a.D, t) + a.off;
    const u = t - a.tr;
    if (u <= a.f2) return a.hr - (a.v0 * u + 0.5 * a.acc * u * u);
    const v1 = a.v0 + a.acc * a.f2, h1 = a.hr - (a.v0 * a.f2 + 0.5 * a.acc * a.f2 * a.f2);
    const w = Math.min(u - a.f2, OPEN);
    const h = h1 - (v1 * w - (v1 - s.vc) * w * w / (2 * OPEN));
    if (u - a.f2 <= OPEN) return h;
    return Math.max(s.groundH, h - s.vc * (u - a.f2 - OPEN));
  }
  function phaseAt(s, t) {
    if (t < s.tj) return s.scared && t >= s.tCling ? 'cling' : 'plane';
    if (s.carried && t >= s.carried.tk) return 'carried';
    if (t >= s.tland) return 'landed';
    if (t < s.topen) return 'free';
    if (s.attach && t < s.attach.tr) return 'attached';
    if (t < s.tEff) return s.attach && s.attach.kind === 'surf' ? 'free' : 'fail';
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
    if (s.carried && t >= s.carried.tk) return s.carried.xk + s.carried.dir * 14 * (t - s.carried.tk);
    const a = s.attach;
    if (a && t < a.tg) return lerp(s.xExit, a.xg, smooth(clamp((t - s.tj) / (a.tg - s.tj), 0, 1)));
    if (a && t <= a.tr) return xAt(a.D, ex, t);
    if (a && t < s.tland) {
      const p = (t - a.tr) / (s.tland - a.tr);
      return lerp(a.xr, s.xTouch, smooth(p)) + windAt(ex, t) * (1 - p * p * p) * smooth(Math.min(1, t - a.tr));
    }
    if (s.malf === 'laundry') return t < s.tland ? lerp(s.xExit, s.xLand, smooth(clamp((t - s.tj) / (s.tland - s.tj), 0, 1))) : s.xLand;
    if (!a && t < s.tEff) return lerp(s.xExit, s.xOpen, smooth(clamp((t - s.tj) / (s.tEff - s.tj), 0, 1)));
    if (!a && t < s.tland) {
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
      const topen = tEff - (s.malf === 'tangle' ? FAIL : 0);
      if (topen - s.tj >= 3 && hc >= (s.hcMin || 45)) { s.tEff = tEff; s.topen = topen; return; }
      s.tland += hc < 45 ? 0.4 : -0.4;
    }
  }

  /** Arma el salto de n personas de modo que `w` quede más cerca del centro que todos. */
  function makeJump(n, w) {
    const order = shuffleR([...Array(n).keys()]);
    const scaredIdx = n >= 3 && Math.random() < 0.6 ? order[n - 1] : -1;
    const spots = shuffleR(Object.keys(SPOTS));
    const winD = rnd(0.05, 0.85), wSide = Math.random() < 0.5 ? -1 : 1;
    const tW = rnd(19, 20);
    const others = shuffleR(order.filter(i => i !== w));
    const runner = others.length ? others[0] : -1;          // pelea el centro hasta el final
    const kindOf = {};
    let spotsLeft = spots.length;
    others.forEach((i, k) => {
      const r = Math.random();
      kindOf[i] = k === 0 || r < 0.3 ? 'near' : (r < 0.6 || !spotsLeft) ? 'grass' : 'spot';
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
      const ground = ['stand', 'stand', 'perfect', 'roll', 'face', 'butt', 'drag'];
      if (i === w) { s.kind = 'win'; s.xLand = wSide * winD; s.style = pick(['perfect', 'perfect', 'stand']); }
      else if (i === runner) { s.kind = 'near'; s.xLand = -wSide * rnd(winD + 0.7, Math.min(TARGET_R - 0.6, winD + 4)); s.style = pick(['stand', 'perfect', 'butt', 'face']); }
      else if (kindOf[i] === 'near') { s.kind = 'near'; s.xLand = side * rnd(winD + 0.7, TARGET_R - 0.6); s.style = pick(ground); }
      else if (kindOf[i] === 'grass') { s.kind = 'grass'; s.xLand = side > 0 ? rnd(15.5, 24) : -rnd(15.5, 20); s.style = pick(ground); }
      else {
        const key = spots.pop(), sp = SPOTS[key];
        s.spot = key; s.kind = sp.kind; s.style = sp.kind; s.groundH = sp.top;
        s.xLand = sp.x + (sp.kind === 'tree' ? side * 2.8 : sp.kind === 'pool' ? rnd(-3, 3) : 0);
      }
      if (s.gear === 'umbrella' && (s.style === 'drag' || s.style === 'roll')) s.style = 'stand';
      // ropa sucia: no hay reserva, cae nomás (nunca a los dos que pelean el centro)
      if (s.malf === 'laundry' && sc.some(o => o && o.malf === 'laundry')) s.malf = 'tiny';
      if ((s.malf === 'laundry' || s.malf === 'tiny') && (i === w || i === runner)) s.malf = 'tangle';
      if (s.malf === 'laundry') {
        if (s.spot) { s.spot = null; s.kind = 'grass'; s.groundH = 0; s.xLand = side > 0 ? rnd(15.5, 24) : -rnd(15.5, 20); }
        s.style = 'crater';
      }
      // paracaídas chiquito: se queda con ese y baja mucho más rápido
      if (s.malf === 'tiny') {
        s.vc = rnd(27, 31); s.hcMin = 95;
        if (!s.spot && i !== w) s.style = pick(['face', 'butt', 'roll']);
      }
      s.xTouch = s.xLand;
      const away = Math.sign(s.xLand) || 1;
      if (s.style === 'drag') s.xTouch = s.xLand - away * 7;
      if (s.style === 'roll') s.xTouch = s.xLand - away * 1.4;
      s.dist = Math.abs(s.xLand);
      s.tland = i === w ? tW : i === runner ? tW + rnd(0.15, 0.3) : rnd(15, tW - 1.3);
      sc[i] = s;
    });
    // al abrir quedan repartidos por el cielo (si no, los paracaídas se apilan)
    const slots = shuffleR(order.map((_, k) => -58 + (k + 0.5) * 108 / n));
    sc.forEach((s, k) => { s.xOpen = slots[k] * 0.8 + s.xTouch * 0.2 + rnd(-2, 2); });
    // si va a haber alguien colgado: el de abajo abre alto (aterriza tarde) y el de arriba abre bajo
    const wantAttach = n >= 3 && Math.random() < 0.65;
    let pre = null;
    if (wantAttach) {
      const ok = s => !s.scared && s.gear === 'chute' && !s.malf;
      const Ds = shuffleR(sc.filter(ok)), Cs = shuffleR(sc.filter(s => ok(s) && s.i !== w && s.i !== runner));
      for (const C of Cs) { const D = Ds.find(d => d !== C && d.tj < C.tj); if (D) { pre = [C, D]; break; } }
      if (pre) { pre[0].tland = 15; if (pre[1].i !== w && pre[1].i !== runner) pre[1].tland = tW - 1.3; }
    }
    // que el resto no aterrice todo junto (el final queda para los dos que pelean el centro)
    const rest = sc.filter(s => s.i !== w && s.i !== runner).sort((a, b) => a.tland - b.tland);
    for (let k = 1; k < rest.length; k++) if (rest[k].tland - rest[k - 1].tland < 0.35) rest[k].tland = rest[k - 1].tland + 0.35;
    // el del paracaídas chico abre a la altura de siempre (así se ve cómo pasa a los demás)
    for (const s of sc) if (s.malf === 'tiny') {
      const hc = rnd(130, 170), Hn = H0 - s.groundH;
      const tEff = s.tj + 0.5 + (Hn - hc - OPEN * (s.vf + s.vc) / 2) / s.vf;
      s.tland = tEff + OPEN + hc / s.vc;
    }
    sc.forEach(s => { if (s.malf !== 'laundry') solve(s); });
    for (const s of sc) if (s.malf === 'laundry') {
      const tEnd = sc[w].tland - 3.6 - 1.6;
      s.vf = clamp((H0 - s.groundH) / (tEnd - s.tj - 0.5), 42, 80);
      s.tland = s.tj + 0.5 + (H0 - s.groundH) / s.vf;
      s.tEff = Infinity; s.topen = s.tj + rnd(2.5, 4);
    }

    const ex = { wind: [], lost: [], goose: null, highfive: null, selfie: null, attach: null, flock: null, tangle: null, bonk: null, dog: null, showdown: null, winner: w, runner };
    const gusts = Math.random() < 0.5 ? 2 : 1;
    for (let k = 0; k < gusts; k++) ex.wind.push({ t0: k ? rnd(14.5, 16.5) : rnd(11, 13), dur: 2.6, dir: Math.random() < 0.5 ? -1 : 1 });

    const protect = new Set([w, runner]);      // a estos no se les cambia el guion
    const busy = new Set();
    // cada suceso ocupa un rato de cámara: que no se pisen entre sí
    const wins = [];
    const clear = (a, b) => wins.every(([c, d]) => b + 0.5 < c || a > d + 0.5);
    const reg = (a, b) => wins.push([a, b]);
    for (const s of sc) if (s.malf === 'laundry') reg(s.tland - 1.8, s.tland + 1.3);
    const pickT = (lo, hi, pre, post) => {
      if (hi < lo) return null;
      for (let k = 0; k < 14; k++) { const t = rnd(lo, hi); if (clear(t - pre, t + post)) return t; }
      return null;
    };
    const tShow = sc[w].tland - 3.6;          // a partir de acá, todo es para el final

    /* se cuelga de las piernas de otro / surf sobre su paracaídas */
    if (wantAttach) {
      const kind = Math.random() < 0.5 ? 'hitch' : 'surf';
      for (let tries = 0; tries < 25 && !ex.attach; tries++) {
        const kc = 1 + Math.floor(Math.random() * (n - 1)), kd = Math.floor(Math.random() * kc);
        const [C, D] = tries === 0 && pre ? pre : [sc[order[kc]], sc[order[kd]]];
        if (protect.has(C.i) || C.scared || D.scared || C.gear !== 'chute' || D.gear !== 'chute' || C.malf || D.malf || C.tj <= D.tj) continue;
        const rel = kind === 'hitch' ? 2.4 : 2.0;
        let lo = D.tEff + OPEN + 0.1, hi = Math.min(C.topen - 0.1, D.tland - 1.2 - rel, tShow - 0.2 - rel);
        if (hi <= lo) continue;
        const diff = t => altAt(C, t) - altAt(D, t);
        if (diff(lo) <= 0 || diff(hi) >= 0) continue;
        for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (diff(m) > 0) lo = m; else hi = m; }
        const tg = (lo + hi) / 2, tr = tg + rel;
        if (C.tj > tg - 3 || !clear(tg - 0.8, tr + 0.6)) continue;
        const a = { kind, D, tg, tr, f2: kind === 'hitch' ? 0.55 : 0.35, acc: 35, v0: D.vc, off: kind === 'hitch' ? -1 : 1 };
        a.hr = altAt(D, tr) + a.off;
        a.xg = xAt(D, ex, tg); a.xr = xAt(D, ex, tr);
        const v1 = a.v0 + a.acc * a.f2, h1 = a.hr - (a.v0 * a.f2 + 0.5 * a.acc * a.f2 * a.f2);
        const hOpen = h1 - OPEN * (v1 + C.vc) / 2;
        if (hOpen - C.groundH < 20) continue;
        const tland = tr + a.f2 + OPEN + (hOpen - C.groundH) / C.vc;
        if (tland > tShow + 2) continue;
        Object.assign(C, { attach: a, topen: tg, tEff: tr + a.f2, tland, malf: kind === 'hitch' ? 'hitch' : null });
        ex.attach = { c: C.i, d: D.i, kind, tg, tr };
        busy.add(C.i); busy.add(D.i); reg(tg - 0.8, tr + 0.6);
      }
    }
    /* una bandada de gansos se lleva a alguien */
    if (n >= 3 && Math.random() < 0.45) {
      const cands = shuffleR(sc.filter(s => !protect.has(s.i) && !busy.has(s.i) && s.gear === 'chute' && !s.attach));
      for (const s of cands) {
        const t0 = s.tEff + OPEN + 1.2, t1 = Math.min(s.tland - 4, tShow - 3);
        const tk = pickT(t0, t1, 1.8, 3.2);
        if (tk == null) continue;
        reg(tk - 1.8, tk + 3.2);
        const dir = Math.random() < 0.5 ? -1 : 1;
        const xk = xAt(s, ex, tk), hk = altAt(s, tk);
        s.carried = { tk, xk, hk, dir };
        s.kind = 'carried'; s.style = 'carried'; s.dist = Infinity; s.tland = Infinity; s.spot = null;
        ex.flock = { i: s.i, tk, dir };
        busy.add(s.i);
        break;
      }
    }
    const canopyWin = (s, pad = 1) => [s.tEff + OPEN + pad, Math.min(s.carried ? s.carried.tk - 1 : s.tland - 3, tShow)];
    /* dos paracaídas que se enredan */
    if (n >= 2 && Math.random() < 0.55) {
      const cands = shuffleR(sc.filter(s => !busy.has(s.i) && s.gear === 'chute'));
      outer: for (let a = 0; a < cands.length; a++) for (let b = a + 1; b < cands.length; b++) {
        const A = cands[a], B = cands[b], [a0, a1] = canopyWin(A), [b0, b1] = canopyWin(B);
        const t0 = Math.max(a0, b0), t1 = Math.min(a1, b1) - 2.6;
        const tt = pickT(t0, t1, 0.3, 2.8);
        if (tt == null) continue;
        reg(tt - 0.3, tt + 2.8);
        ex.tangle = { a: A.i, b: B.i, t0: tt, dur: 2.6 };
        busy.add(A.i); busy.add(B.i);
        break outer;
      }
    }
    /* se le cae la zapatilla y le pega a uno de abajo */
    if (n >= 2 && Math.random() < 0.55) {
      const cands = shuffleR(sc.filter(s => !busy.has(s.i)));
      outer2: for (const X of cands) for (const Y of cands) {
        if (X === Y) continue;
        const [x0, x1] = canopyWin(X, 0.6), [y0, y1] = canopyWin(Y, 0.6);
        const lo = Math.max(x0, y0), hi = Math.min(x1, y1) - 1.2;
        for (let k = 0; k < 6 && hi > lo; k++) {
          const t0 = pickT(lo, hi, 0.4, 1.9);
          if (t0 == null) break;
          if (altAt(X, t0) - altAt(Y, t0 + 1) > 8 && Math.abs(xAt(X, ex, t0) - xAt(Y, ex, t0 + 1)) < 35) {
            ex.bonk = { x: X.i, y: Y.i, t0, t1: t0 + 1 }; reg(t0 - 0.4, t0 + 1.9);
            busy.add(X.i); busy.add(Y.i);
            break outer2;
          }
        }
      }
    }
    /* choca los cinco en caída libre */
    if (n >= 2 && Math.random() < 0.6) {
      for (let tries = 0; tries < 6 && !ex.highfive; tries++) {
        const k = Math.floor(Math.random() * (n - 1)), a = sc[order[k]], b = sc[order[k + 1]];
        if (a.scared || b.scared || busy.has(a.i) || busy.has(b.i) || a.attach || b.attach) continue;
        const tc = b.tj + rnd(2.0, 3.0);
        if (tc + 1.8 < Math.min(a.topen, b.topen) && clear(tc - 0.8, tc + 1)) ex.highfive = { a: a.i, b: b.i, tc, side: Math.sign(xAt(a, ex, tc) - xAt(b, ex, tc)) || 1 };
      }
      if (ex.highfive) { busy.add(ex.highfive.a); busy.add(ex.highfive.b); reg(ex.highfive.tc - 0.8, ex.highfive.tc + 1); }
    }
    /* un ganso que se sienta en el paracaídas (o te pega en caída libre) */
    if (Math.random() < 0.5) {
      const cands = shuffleR(sc.filter(s => !busy.has(s.i)));
      for (const s of cands) {
        const [c0, c1] = canopyWin(s, 1.5);
        const tp = pickT(c0, c1, 1, 1.3), th = s.attach ? null : pickT(s.tj + 1.5, s.topen - 1.5, 1, 1.3);
        if (tp != null) ex.goose = { i: s.i, tb: tp, type: 'perch', dir: Math.random() < 0.5 ? -1 : 1 };
        else if (th != null) ex.goose = { i: s.i, tb: th, type: 'hit', dir: Math.random() < 0.5 ? -1 : 1 };
        if (ex.goose) { busy.add(s.i); reg(ex.goose.tb - 1, ex.goose.tb + 1.3); break; }
      }
    }
    const free = shuffleR(sc.filter(s => !busy.has(s.i) && s.free === 'star' && !s.attach));
    if (free.length && Math.random() < 0.45) {
      const s = free.pop(), t = s.tj + rnd(1.5, 2.5);
      if (t + 1.6 < s.topen) { ex.selfie = { i: s.i, t }; busy.add(s.i); }
    }
    for (const s of shuffleR([...sc])) {
      if (ex.lost.length >= 2 || busy.has(s.i) || s.attach || Math.random() > 0.3) continue;
      const t = s.tj + rnd(1, 2.5);
      if (t < s.topen - 0.6) ex.lost.push({ i: s.i, t, kind: pick(['hat', 'shoe', 'phone', 'glasses']) });
    }
    /* un perro le roba la zapatilla al que ya aterrizó */
    // (pasa cuando ya aterrizaron todos, antes de que el juez mida)
    if (Math.random() < 0.55) {
      const cands = shuffleR(sc.filter(s => !protect.has(s.i) && (s.kind === 'near' || s.kind === 'grass') && ['stand', 'perfect', 'butt', 'face'].includes(s.style)));
      const allIn = Math.max(...sc.filter(s => isFinite(s.tland)).map(s => s.tland + slideDur(s)));
      if (cands.length) { const s = cands[0]; ex.dog = { i: s.i, t: allIn + 0.4, dir: Math.sign(s.xLand) || 1 }; }
    }
    /* el final: mano a mano por el centro */
    if (runner >= 0) ex.showdown = { w, r: runner, t0: sc[w].tland - 3.4, tb: Math.random() < 0.55 ? sc[w].tland - 1.5 : null };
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
    tangled: ['¡ese es mi lado!', '¡no tires!', '¡me estás pisando!', '¿bailamos?'],
    near: ['¡casi!', '¡uff, por poco!', '¡cerquita!'],
    grass: ['bueno, cerca…', 'aterrizaje perfecto (?)', '¿dónde está la diana?'],
    face: ['mmf', 'estoy bien 👍', '¡aterricé bien, eh!'],
    drag: ['¡paren el paracaídas!', '¡aaaah!', '¡estaba en el centro!'],
    tree: ['¿alguien tiene una escalera?', 'hola, pajaritos', 'me quedo un rato'],
    pool: ['¡al agua!', 'glub glub', '¡está fría!'],
    house: ['hola, vecinos', '¿me alcanzan una escalera?', 'linda vista'],
    cow: ['¡arre!', '¡yiiihaa!', '¡paren la vaca!'],
    target: ['¡en la diana!', '¡adentro!', '¿estoy cerca?'],
  };

  const SFX = {
    slide() { Sound.tone(1500, 0.9, { type: 'sine', vol: 0.08, slide: 260 }); },
    boing() { Sound.tone(170, 0.35, { type: 'triangle', vol: 0.2, slide: 640 }); },
    bonk() { Sound.tone(950, 0.12, { type: 'square', vol: 0.07, slide: 380 }); Sound.thud(); },
    honk(w = 0) { Sound.tone(330, 0.16, { type: 'square', vol: 0.05, slide: 250, when: w }); },
    bark(w = 0) { Sound.tone(520, 0.09, { type: 'square', vol: 0.06, slide: 300, when: w }); },
    clap() { Sound.noise(0.06, { freq: 2500, q: 1.5, vol: 0.5 }); },
    drum(d) { for (let k = 0; k * 0.05 < d; k++) Sound.noise(0.04, { freq: 900, q: 1, vol: 0.06 + 0.14 * (k * 0.05) / d, when: k * 0.05 }); },
    crash() { Sound.noise(0.6, { freq: 6000, q: 0.5, vol: 0.3 }); Sound.tone(110, 0.25, { vol: 0.25, slide: 50 }); },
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
    if (o.pack !== false) { c.fillStyle = '#3a2f55'; rrect(c, -lw * 2.3, -T * 0.92, lw * 1.6, T * 0.75, lw * 0.4); c.fill(); }
    line([[0, 0], [0, -T]], o.color, lw * 2.1);
    if (o.stripes) {
      c.strokeStyle = '#fff'; c.lineWidth = lw * 0.5;
      for (let k = 1; k <= 3; k++) { c.beginPath(); c.moveTo(-lw, -T * k / 4); c.lineTo(lw, -T * k / 4); c.stroke(); }
    }
    c.fillStyle = '#2a2140';
    c.beginPath(); c.arc(0, 0, lw * 1.05, 0, Math.PI * 2); c.fill();
    line([[0, 0], ...legs[0]], o.skin, lw);
    // cabeza
    const flap = o.flap ? 1 + 0.12 * Math.sin(o.time * 40) : 1;
    c.fillStyle = o.skin;
    c.beginPath(); c.ellipse(head[0], head[1], HR * flap, HR / flap, 0, 0, Math.PI * 2); c.fill();
    if (o.flap && s >= 50) {    // cachetes que flamean
      c.fillStyle = shade(o.skin, -0.08);
      c.beginPath(); c.ellipse(head[0] + HR * 0.35, head[1] + HR * 0.55, HR * 0.42 * flap, HR * 0.3, 0, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = o.hair;
    if (o.flap) {               // pelo parado por el viento
      c.beginPath(); c.moveTo(head[0] - HR, head[1]);
      for (let k = 0; k <= 4; k++) c.lineTo(head[0] - HR - HR * (0.6 + 0.3 * Math.sin(o.time * 30 + k)), head[1] - HR + k * HR * 0.45);
      c.lineTo(head[0] - HR * 0.3, head[1] + HR * 0.4); c.closePath(); c.fill();
    }
    c.beginPath(); c.arc(head[0] - HR * 0.15, head[1] - HR * 0.15, HR * 0.95, Math.PI * 0.95, Math.PI * 2.05); c.fill();
    if (o.helmet) { c.fillStyle = o.helmetColor || o.color; c.beginPath(); c.arc(head[0] - HR * 0.1, head[1] - HR * 0.1, HR * 1.05, Math.PI * 0.95, Math.PI * 2.05); c.fill(); }
    const big = s >= 50, ex = head[0] + HR * 0.45, ey = head[1] - HR * 0.15;
    c.fillStyle = '#1a1020';
    if (o.dizzy) { c.font = `700 ${HR * 1.1}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('×', ex, ey); }
    else if (big) {
      const er = HR * (o.mouth === 'o' ? 0.34 : 0.25);
      c.fillStyle = '#fff'; c.beginPath(); c.arc(ex, ey, er, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#1a1020'; c.beginPath(); c.arc(ex + er * 0.35, ey, er * (o.mouth === 'o' ? 0.4 : 0.55), 0, Math.PI * 2); c.fill();
      if (o.mouth === 'o') { c.strokeStyle = '#1a1020'; c.lineWidth = Math.max(1, HR * 0.1); c.beginPath(); c.moveTo(ex - er, ey - er * 1.5); c.lineTo(ex + er, ey - er * 1.9); c.stroke(); }
    } else { c.beginPath(); c.arc(ex, ey, Math.max(0.9, HR * 0.14), 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#1a1020';
    if (o.mouth === 'o') { c.beginPath(); c.ellipse(head[0] + HR * 0.62, head[1] + HR * 0.45, HR * (big ? 0.26 : 0.2), HR * (big ? 0.36 : 0.28), 0, 0, Math.PI * 2); c.fill(); }
    else if (o.mouth === 'grin') { c.beginPath(); c.arc(head[0] + HR * 0.45, head[1] + HR * 0.25, HR * 0.35, 0.1, Math.PI * 0.75); c.fill(); }
    else { c.strokeStyle = '#1a1020'; c.lineWidth = Math.max(0.8, HR * 0.12); c.beginPath(); c.arc(head[0] + HR * 0.5, head[1] + HR * 0.2, HR * 0.28, 0.2, Math.PI * 0.7); c.stroke(); }
    line([[0, -T], ...arms[0]], o.skin, lw * 0.9);
    if (o.phone) {
      const h = arms[0][1];
      c.fillStyle = '#16121f'; rrect(c, h[0] - lw * 0.7, h[1] - lw * 1.3, lw * 1.4, lw * 2.4, lw * 0.3); c.fill();
    }
    c.restore();
    const W = p => { const r = R(p); return [X + r[0], Y + r[1]]; };
    const feet = legs.map(l => W(l[1]));
    return { sh: W([0, -T]), head: W(head), hip: [X, Y], hands: arms.map(a => W(a[1])), feet: [(feet[0][0] + feet[1][0]) / 2, Math.max(feet[0][1], feet[1][1])], HR };
  }

  /** Paracaídas visto de frente, con celdas y líneas hasta los hombros. Devuelve la punta de arriba. */
  function drawCanopy(c, sh, s, o) {
    const k = o.scale ?? 1, open = o.open ?? 1, tilt = o.tilt || 0;
    const w = s * 1.9 * k * (0.25 + 0.75 * open), hgt = s * 0.5 * k * (0.5 + 0.5 * open);
    const dist = s * (1.05 + 0.2 * k) * (0.7 + 0.3 * open);
    const cx = sh[0] + Math.sin(tilt) * dist, cy = sh[1] - Math.cos(tilt) * dist;
    c.save();
    c.strokeStyle = 'rgba(255,255,255,.65)'; c.lineWidth = 0.9;
    c.beginPath();
    for (const f of [-0.48, -0.2, 0.2, 0.48]) { c.moveTo(sh[0], sh[1]); c.lineTo(cx + f * w * Math.cos(tilt), cy + hgt * 0.3 + f * w * Math.sin(tilt)); }
    c.stroke();
    c.translate(cx, cy); c.rotate(tilt);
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
    return [cx + Math.sin(tilt) * hgt * 0.75, cy - Math.cos(tilt) * hgt * 0.75];
  }

  /** El paracaídas ya en el piso: tela que se desinfla, flamea un ratito y queda arrugada, con las cuerdas a la espalda. */
  function drawSlumped(c, x, gy, s, u, away, time, color, stripe, k = 1) {
    const q = smooth(clamp(u / 1.1, 0, 1));                       // 0 recién tocó, 1 ya desinflado
    const flap = 0.04 + 0.3 * (1 - smooth(clamp((u - 0.6) / 1.8, 0, 1)));
    const wdt = s * k * (0.55 + 0.35 * q), hgt = s * k * (0.75 * (1 - q) + 0.2);
    const cx = x + away * (s * 0.35 + wdt * 0.95);
    const N = 14, pts = [];
    for (let j = 0; j <= N; j++) {
      const v = j / N * 2 - 1, e = Math.pow(Math.max(0, 1 - v * v), 0.6);
      const wob = 1 + flap * Math.sin(time * 9 + j * 1.3) + 0.12 * Math.sin(j * 2.7);
      pts.push([cx + v * wdt, gy - hgt * e * wob]);
    }
    // cuerdas desde la espalda hasta el borde de la tela
    c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 0.9;
    c.beginPath();
    const back = [x + away * s * 0.08, gy - s * 0.45];
    for (const j of [1, 4, 7]) {
      const p = pts[away > 0 ? j : N - j];
      c.moveTo(back[0], back[1]); c.quadraticCurveTo((back[0] + p[0]) / 2, gy - s * 0.05, p[0], p[1] + hgt * 0.3);
    }
    c.stroke();
    // la tela
    c.save();
    c.beginPath(); c.moveTo(cx - wdt, gy);
    for (const p of pts) c.lineTo(p[0], p[1]);
    c.lineTo(cx + wdt, gy); c.closePath();
    c.fillStyle = color; c.fill();
    c.clip();
    c.fillStyle = stripe || 'rgba(255,255,255,.5)';
    for (let i = -2; i <= 2; i += 2) c.fillRect(cx + i * wdt / 3.2 - wdt / 7, gy - s * 1.2, wdt / 3.5, s * 1.3);
    // pliegues
    c.strokeStyle = 'rgba(0,0,0,.16)'; c.lineWidth = Math.max(1, s * 0.025);
    for (const f of [-0.55, -0.15, 0.3, 0.65]) {
      const p = pts[Math.round((f + 1) / 2 * N)];
      c.beginPath(); c.moveTo(p[0], p[1] + 2); c.quadraticCurveTo(p[0] + wdt * 0.12, (p[1] + gy) / 2, p[0] - wdt * 0.05, gy); c.stroke();
    }
    c.fillStyle = 'rgba(0,0,0,.12)'; c.fillRect(cx - wdt, gy - hgt * 0.25, wdt * 2, hgt);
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
    return [cx + Math.sin(tilt) * r, cy - Math.cos(tilt) * r];
  }

  function drawPlane(c, x, y, k, time, light) {
    c.save(); c.translate(x, y); c.scale(k, k);
    c.lineJoin = 'round';
    c.fillStyle = '#ff4d8d';
    c.beginPath(); c.moveTo(-12.5, -1.4); c.lineTo(-8.5, -1.6); c.lineTo(-12, -6.2); c.lineTo(-13.6, -6.2); c.closePath(); c.fill();
    c.fillStyle = '#f4f1fb';
    c.beginPath();
    c.moveTo(-13.5, -1.6); c.lineTo(8, -2.2); c.quadraticCurveTo(13.5, -2.1, 13.5, 0); c.quadraticCurveTo(13.5, 2.1, 8, 2.2); c.lineTo(-6, 2.2); c.lineTo(-13.5, 0.2); c.closePath(); c.fill();
    c.fillStyle = '#ff4d8d'; c.fillRect(-12, 0.1, 21, 0.55);
    c.fillStyle = '#7c5cff'; c.fillRect(-12, 0.65, 21, 0.4);
    c.fillStyle = '#4bb8f0';
    for (let wx = 1; wx <= 7; wx += 2) { c.beginPath(); c.arc(wx, -0.8, 0.5, 0, Math.PI * 2); c.fill(); }
    c.beginPath(); c.moveTo(9.8, -1.8); c.quadraticCurveTo(12.4, -1.7, 12.8, -0.6); c.lineTo(9.8, -0.6); c.closePath(); c.fill();
    c.fillStyle = '#2a2140'; rrect(c, DOOR - 1.4, -1.7, 2.8, 3.4, 0.4); c.fill();
    c.fillStyle = light;
    c.beginPath(); c.arc(DOOR, -2.6, 0.45, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 0.3; c.beginPath(); c.arc(DOOR, -2.6, 1.1, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1;
    c.fillStyle = '#c8c2dc';
    c.beginPath(); c.ellipse(1.5, 0.9, 6.5, 0.75, 0, 0, Math.PI * 2); c.fill();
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
    c.strokeStyle = '#ff9a1f'; c.lineWidth = 1.6;
    if (sitting) { c.beginPath(); c.moveTo(-1, 5); c.lineTo(-1, 9); c.moveTo(2, 5); c.lineTo(2, 9); c.stroke(); }
    else { c.beginPath(); c.moveTo(-6, 4); c.lineTo(-11, 6); c.moveTo(-5, 5); c.lineTo(-10, 8); c.stroke(); }
    c.restore();
  }

  function drawCow(c, x, y, k, time, running, dir = -1) {
    c.save(); c.translate(x, y); c.scale(k * dir * -1, k);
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

  function drawDog(c, x, y, k, time, dir, running, shoe) {
    c.save(); c.translate(x, y); c.scale(k * dir, k);
    const ph = running ? time * 20 : 0;
    c.strokeStyle = '#8a5530'; c.lineWidth = 0.32; c.lineCap = 'round';
    for (const [lx, o] of [[-0.9, 0], [-0.6, Math.PI], [0.7, Math.PI], [1.0, 0]]) {
      c.beginPath(); c.moveTo(lx, -0.8); c.lineTo(lx + Math.sin(ph + o) * 0.35, 0); c.stroke();
    }
    c.fillStyle = '#b0703f';
    c.beginPath(); c.ellipse(0, -1.0, 1.35, 0.5, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(1.5, -1.55, 0.5, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(2.0, -1.4, 0.4, 0.25, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#6e4220'; c.beginPath(); c.ellipse(1.25, -1.6, 0.2, 0.45, 0.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#1a1020'; c.beginPath(); c.arc(1.65, -1.7, 0.08, 0, Math.PI * 2); c.arc(2.38, -1.45, 0.09, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#b0703f'; c.lineWidth = 0.22;
    c.beginPath(); c.moveTo(-1.3, -1.2); c.lineTo(-1.8, -1.7 + Math.sin(time * 18) * 0.25); c.stroke();
    if (shoe) { c.fillStyle = '#3a2f55'; rrect(c, 1.9, -1.35, 0.9, 0.35, 0.12); c.fill(); c.fillStyle = '#fff'; c.fillRect(1.9, -1.1, 0.9, 0.08); }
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
      this.t = 0; this.time = 0; this.tscale = 1;
      this.timers = [];
      this.cam = { x: 0, h: 20, s: 5 };
      this.parts = []; this.debris = []; this.streaks = [];
      this.comm = null; this.commQ = [];
      this.clouds = Array.from({ length: 30 }, () => ({ x: rnd(-280, 220), h: rnd(90, 700), r: rnd(9, 22), front: Math.random() < 0.3, vx: rnd(0.5, 2) }));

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
      this.geo = [];
      this.fired = new Set();
      this.parts = []; this.debris = []; this.streaks = [];
      this.comm = null; this.commQ = [];
      this.focus = null; this.meas = null;
      this.t = 0; this.flash = 1; this.tscale = 1;
      this.lastLand = Math.max(...this.scripts.filter(s => isFinite(s.tland)).map(s => s.tland + slideDur(s)));
      this.lastJump = Math.max(...this.scripts.map(s => s.tj));
      this.state = 'flying';
      this.updateCamera(0, true);
      Sound.whoosh();
      const n = this.lanes.length;
      this.comment(n === 1 ? `¡Despega el avión con ${this.lanes[0].name} a bordo!` : `¡Despega el avión con ${n} valientes a bordo!`, 1);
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
      this.comm = null; this.commQ = [];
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
        measure: ['📏 Midiendo…', 'Medición oficial'],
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
    get fs() { return clamp(this.cam.s * 5.4, 44, 90); }

    /** Posición (pies) de cada uno, con los acercamientos de los sucesos; px es un corrimiento en pantalla. */
    pos(i, t = this.t) {
      const s = this.scripts[i], ex = this.ex;
      let x = xAt(s, ex, t), h = altAt(s, t), px = 0;
      const other = j => ({ x: xAt(this.scripts[j], ex, t), h: altAt(this.scripts[j], t) });
      const hf = ex.highfive;
      if (hf && (i === hf.a || i === hf.b)) {
        const w = bump((t - hf.tc + 1.3) / 2.6);
        if (w > 0) {
          const o = other(i === hf.a ? hf.b : hf.a);
          x += ((x + o.x) / 2 - x) * w; h += ((h + o.h) / 2 - h) * w;
          px += (i === hf.a ? hf.side : -hf.side) * this.fs * 0.3 * w;
        }
      }
      const tg = ex.tangle;
      if (tg && (i === tg.a || i === tg.b)) {
        const u = (t - tg.t0) / tg.dur;
        if (u > 0 && u < 1) {
          const w = smooth(clamp(u / 0.18, 0, 1)) * smooth(clamp((1 - u) / 0.22, 0, 1));
          const o = other(i === tg.a ? tg.b : tg.a);
          x += ((x + o.x) / 2 - x) * w; h += ((h + o.h) / 2 - h) * w;
          px += (i === tg.a ? 1 : -1) * this.fs * 0.55 * Math.cos((t - tg.t0) * 5) * w;
        }
      }
      const sd = ex.showdown;
      if (sd && (i === sd.w || i === sd.r)) {
        // los dos bajan lado a lado (solo en pantalla; cada uno aterriza donde le toca)
        const me = this.scripts[i], tl = Math.min(this.scripts[sd.w].tland, this.scripts[sd.r].tland);
        const w = smooth(clamp((t - sd.t0) / 0.8, 0, 1)) * smooth(clamp((tl - 0.25 - t) / 0.9, 0, 1));
        if (w > 0) {
          if (i === sd.r) h += (altAt(this.scripts[sd.w], t) - h) * w;
          const hit = sd.tb ? bump((t - sd.tb + 0.4) / 0.8) : 0;
          px += (Math.sign(me.xLand) || (i === sd.w ? 1 : -1)) * this.fs * 0.75 * w * (1 - hit);
        }
      }
      if (sd && sd.tb && (i === sd.w || i === sd.r)) {
        const b = bump((t - sd.tb + 0.4) / 0.8);
        if (b > 0) {
          const gx = (other(i === sd.w ? sd.r : sd.w).x - x) * this.cam.s;
          px += (gx / 2 - Math.sign(gx || 1) * this.fs * 0.3) * b;
        }
      }
      return { x, h, px };
    }

    curFocus() { return this.focus && this.time < this.focus.until ? this.focus : null; }
    /** Primer plano: who = personas, pts = puntos del mundo, plane = la puerta del avión. */
    focusOn(o) {
      const cur = this.curFocus();
      if (cur && (cur.prio || 0) > (o.prio || 0)) return;
      if (cur && (cur.prio || 0) === (o.prio || 0) && this.time - cur.from < 1) return;
      this.focus = { ...o, from: this.time, until: this.time + o.dur };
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
        const t = this.t, k = this.cam.s, fsu = this.fs / k;
        const addPlane = () => { const px = planeX(t); add(px + DOOR - 8, H0 + 5); add(px + DOOR + 10, H0 - 5); };
        const addJ = (i, look) => {
          const s = this.scripts[i], ph = phaseAt(s, t);
          if (ph === 'plane' || ph === 'cling') { addPlane(); return; }
          const p = this.pos(i, ph === 'landed' || !look ? t : t + 0.25);
          const up = ['canopy', 'open', 'fail', 'carried', 'attached'].includes(ph) ? 2.5 : 1.4;
          const x = p.x + p.px / k;
          add(x - fsu * 0.8, p.h - fsu * (ph === 'attached' ? 1.4 : 0.3)); add(x + fsu * 0.8, p.h + fsu * up);
          return ph === 'landed' ? Infinity : p.h;
        };
        const F = this.curFocus();
        let minAir = Infinity;
        if (F) {
          (F.who || []).forEach(i => addJ(i, false));
          (F.pts || []).forEach(q => add(q[0], q[1]));
          if (F.plane) addPlane();
        } else {
          if (t < this.lastJump + 0.5) addPlane();
          this.scripts.forEach((s, i) => {
            const ph = phaseAt(s, t);
            if (ph === 'plane' || ph === 'cling') return;
            if (ph === 'carried' && t > s.carried.tk + 1.8) return;
            minAir = Math.min(minAir, addJ(i, true));
          });
          if (minAir < 80 || (minAir === Infinity && t > GREEN + 1)) { add(-TARGET_R - 4, -2); add(TARGET_R + 4, 0); }
        }
        if (x0 === Infinity) { add(-20, 0); add(20, 20); }
        const minW = F ? 13 : 30, minH = F ? 9 : 16;
        if (x1 - x0 < minW) { const m = (x0 + x1) / 2; x0 = m - minW / 2; x1 = m + minW / 2; }
        if (h1 - h0 < minH) { const m = (h0 + h1) / 2; h0 = m - minH / 2; h1 = m + minH / 2; }
        ts = clamp(Math.min((W - 90) / (x1 - x0), (H - 130) / (h1 - h0)), 1.5, F ? (F.maxS || 15) : 7.5);
        tx = (x0 + x1) / 2; th = (h0 + h1) / 2 + 8 / ts;
        th = Math.max(th, (H * 0.25) / ts);
      }
      if (snap) { this.cam = { x: tx, h: th, s: ts }; this.camV = 0; return; }
      const k = 1 - Math.exp(-dt * 4.5), prevH = this.cam.h;
      this.cam.x = lerp(this.cam.x, tx, k);
      this.cam.h = lerp(this.cam.h, th, k);
      this.cam.s = Math.exp(lerp(Math.log(this.cam.s), Math.log(ts), 1 - Math.exp(-dt * 3)));
      this.camV = dt ? (this.cam.h - prevH) / dt : 0;
    }

    /* ---------- Bucle ---------- */
    slowTarget() {
      if (this.state !== 'flying') return 1;
      const sd = this.ex.showdown;
      if (sd) {
        const W = this.scripts[sd.w], R = this.scripts[sd.r];
        if (this.t > W.tland - 2.3 && this.t < Math.max(W.tland, R.tland) + 0.3) return 0.33;
      }
      const F = this.curFocus();
      return F && F.slow ? F.slow : 1;
    }

    frame(now) {
      const rdt = Math.max(0, Math.min(0.05, (now - this.last) / 1000));
      this.last = now; this.time += rdt;
      if (this.flash) this.flash = Math.max(0, this.flash - rdt * 2.5);
      for (const cl of this.clouds) { cl.x += cl.vx * rdt; if (cl.x > 240) cl.x = -280; }
      let dt = rdt;
      if (this.state !== 'ready' && this.scripts) {
        this.tscale += (this.slowTarget() - this.tscale) * Math.min(1, rdt * 7);
        dt = rdt * this.tscale;
        this.t += dt;
        if (this.state === 'flying') {
          this.events(dt);
          if (this.t >= Math.max(this.lastLand + 0.7, this.ex.dog ? this.ex.dog.t + 3.9 : 0)) this.startMeasure();
        }
        if (this.state === 'measure') this.stepMeasure(rdt);
        this.sounds(dt);
      }
      this.stepParts(dt);
      this.stepComm();
      this.updateCamera(rdt);
      this.draw();
    }

    say(i, text, dur = 1.6, force = false) {
      const f = this.fx && this.fx[i];
      if (!f) return;
      const busy = this.fx.filter(b => b.bubble && this.time < b.until).length;
      if (!force && (busy >= 3 || (f.bubble && this.time < f.until))) return;
      f.bubble = text; f.until = this.time + dur; f.from = this.time;
    }
    once(key) { if (this.fired.has(key)) return false; this.fired.add(key); return true; }

    /* ---------- Relator ---------- */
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

    events(dt) {
      const ex = this.ex, t = this.t, N = i => this.lanes[i].name;
      const at = (key, when, f) => { if (t >= when && this.once(key)) f(); };
      at('green', GREEN, () => this.comment('¡Luz verde! Se tiran todos…', 2));

      /* anticipación: la cámara llega antes que el suceso */
      const hf = ex.highfive;
      if (hf) {
        at('hf0', hf.tc - 0.7, () => this.focusOn({ who: [hf.a, hf.b], dur: 1.7, slow: 0.4, prio: 4 }));
        at('hf1', hf.tc, () => {
          SFX.clap();
          const p = this.pos(hf.a), q = this.pos(hf.b);
          this.burst((p.x + q.x) / 2, (p.h + q.h) / 2 + 1, 12, '#ffd34d', 6);
          this.say(hf.a, pick(LINES.hf), 1.3, true);
          this.comment(`¡Choque de cinco en el aire entre ${N(hf.a)} y ${N(hf.b)}!`, 3);
        });
      }
      const A = ex.attach;
      if (A) {
        at('at0', A.tg - 0.7, () => this.focusOn({ who: [A.c, A.d], dur: A.kind === 'hitch' ? 3.4 : 3.0, slow: 0.55, prio: 5 }));
        at('at2', A.tr - 0.3, () => this.focusOn({ who: [A.c, A.d], dur: 1.7, slow: 0.6, prio: 5 }));
        if (A.kind === 'hitch') at('at1', A.tr - 1.0, () => this.say(A.d, '¡SOLTAME!', 1.1, true));
      }
      const tg = ex.tangle;
      if (tg) at('tg0', tg.t0 - 0.2, () => {
        this.focusOn({ who: [tg.a, tg.b], dur: 2.9, slow: 0.6, prio: 4 });
        Sound.noise(0.5, { freq: 1500, q: 0.6, vol: 0.2 });
        this.say(tg.a, pick(LINES.tangled), 1.4, true);
        this.later(() => this.say(tg.b, pick(LINES.tangled), 1.4, true), 700);
        this.comment(`¡Se enredaron ${N(tg.a)} y ${N(tg.b)}! Esto parece un baile.`, 4);
      });
      const bk = ex.bonk;
      if (bk) {
        at('bk0', bk.t0 - 0.3, () => this.focusOn({ who: [bk.x, bk.y], dur: 2.1, slow: 0.45, prio: 4 }));
        at('bk1', bk.t0, () => { this.say(bk.x, '¡mi zapatilla!', 1.2, true); SFX.slide(); });
        at('bk2', bk.t1, () => {
          SFX.bonk();
          this.fx[bk.y].dizzyUntil = t + 1.8;
          const p = this.pos(bk.y);
          this.debris.push({ kind: 'shoe', x: p.x, h: p.h + 4, vx: rnd(-6, 6), vh: 10, rot: 0, vr: rnd(-12, 12), life: 2.5 });
          this.say(bk.y, '¡AUCH!', 1.3, true);
          this.comment(`Se le cayó la zapatilla a ${N(bk.x)}… ¡y le pegó a ${N(bk.y)}!`, 4);
        });
      }
      const g = ex.goose;
      if (g) {
        at('go0', g.tb - 0.9, () => this.focusOn({ who: [g.i], dur: 2.1, slow: g.type === 'hit' ? 0.5 : 0.7, prio: 3 }));
        at('go1', g.tb, () => {
          SFX.honk(); SFX.honk(0.2);
          const p = this.pos(g.i);
          for (let k = 0; k < 10; k++) this.debris.push({ kind: 'feather', x: p.x, h: p.h + 2, vx: rnd(-5, 5), vh: rnd(-2, 6), rot: rnd(0, 6), vr: rnd(-4, 4), life: 3 });
          this.say(g.i, pick(LINES.goose), 1.6, true);
          this.later(() => this.say(g.i, pick(LINES.honk), 0.9), 900);
          this.comment(g.type === 'perch' ? `Un ganso eligió el paracaídas de ${N(g.i)} para descansar.` : `¡Un ganso se cruzó con ${N(g.i)}!`, 3);
        });
      }
      const fl = ex.flock;
      if (fl) {
        at('fl0', fl.tk - 1.6, () => {
          this.focusOn({ who: [fl.i], dur: 4.2, slow: 0.6, prio: 6, pts: [[this.pos(fl.i, fl.tk).x - fl.dir * 16, this.pos(fl.i, fl.tk).h + 6]] });
          [0, 0.15, 0.4, 0.55, 0.8].forEach(w => SFX.honk(w));
          this.comment('Atención: se acerca una bandada de gansos…', 5);
        });
        at('fl2', fl.tk + 2.8, () => this.comment(`Nos informan que ${N(fl.i)} ya está en Brasil. 🇧🇷`, 4));
      }
      const dg = ex.dog;
      if (dg) {
        at('dg0', dg.t - 0.2, () => { const x = this.scripts[dg.i].xLand; this.focus = null; this.focusOn({ who: [dg.i], pts: [[x + dg.dir * 9, 0]], dur: 3, prio: 3 }); });
        at('dg1', dg.t + 1.0, () => { SFX.bark(); SFX.bark(0.15); this.say(dg.i, '¡mi zapatilla!', 1.4, true); });
        at('dg2', dg.t + 1.6, () => { this.say(dg.i, '¡VOLVÉ!', 1.3, true); this.comment(`Un perro le robó la zapatilla a ${N(dg.i)}. Hoy no es su día.`, 3); });
      }
      this.scripts.forEach((s, i) => {
        if (s.malf === 'laundry') at('cr' + i, s.tland - 1.1, () => {
          this.focusOn({ who: [i], pts: [[s.xLand - 4, 0], [s.xLand + 4, 0]], dur: 4.6, slow: 0.4, prio: 6 });
          SFX.slide(); this.say(i, '¡AAAAAAAH!', 1.4, true);
          this.comment(`${N(i)} sigue cayendo con la ropa sucia… ¡cuidado abajo!`, 5);
        });
      });
      const sd = ex.showdown;
      if (sd) {
        at('sd0', sd.t0, () => {
          this.focusOn({ who: [sd.w, sd.r], pts: [[-TARGET_R * 0.5, 0], [TARGET_R * 0.5, 0]], dur: 99, prio: 10 });
          const [a, b] = Math.random() < 0.5 ? [sd.w, sd.r] : [sd.r, sd.w];
          this.comment(`¡Mano a mano entre ${N(a)} y ${N(b)} por el centro!`, 8);
          SFX.drum(1.2);
        });
        if (sd.tb) at('sd1', sd.tb, () => {
          SFX.boing();
          this.say(sd.w, '¡ey!', 1, true); this.say(sd.r, '¡correte!', 1, true);
          this.comment('¡Se chocaron! ¿Quién quedó más cerca?', 8);
        });
      }

      /* cambios de fase de cada uno */
      this.scripts.forEach((s, i) => {
        const ph = phaseAt(s, t), prev = this.lastPhase[i];
        if (ph === prev) return;
        this.lastPhase[i] = ph;
        const p = this.pos(i), l = this.lanes[i];
        switch (ph) {
          case 'cling':
            this.say(i, pick(LINES.scared), SCARED, true);
            this.focusOn({ plane: true, dur: SCARED + 0.3, prio: 3, maxS: 9 });
            this.comment(`${N(i)} no se quiere soltar de la puerta. Clásico.`, 3);
            break;
          case 'free':
            if (prev === 'attached') { this.say(i, '¡me bajo acá!', 1.3, true); SFX.boing(); break; }
            Sound.whoosh();
            if (s.scared) { this.say(i, pick(LINES.pushed), 1.8, true); this.comment('…y alguien le dio una ayudita. 🦶', 3); }
            else if (Math.random() < 0.5) this.say(i, pick(s.free === 'sit' ? LINES.sit : LINES.jump), 1.5);
            break;
          case 'attached': {
            const d = s.attach.D.i;
            if (s.attach.kind === 'hitch') {
              Sound.thud(); this.say(i, '¡llevame!', 1.4, true);
              this.later(() => this.say(d, '¡¿QUÉ?!', 1.2, true), 500);
              this.comment(`¡${N(i)} se colgó de las piernas de ${N(d)}! Viaje gratis.`, 5);
            } else {
              SFX.boing(); this.say(i, '¡trampolín!', 1.4, true);
              this.later(() => this.say(d, '¡bajate de ahí!', 1.3, true), 700);
              this.comment(`¡${N(i)} hace surf sobre el paracaídas de ${N(d)}!`, 5);
            }
            break;
          }
          case 'fail':
            if (s.malf === 'hitch') {
              SFX.slide(); this.say(i, '¡chauuu!', 1.2, true);
              this.comment(`${N(s.attach.D.i)} se sacó de encima a ${N(i)}.`, 4);
              break;
            }
            Sound.pop();
            if (s.malf === 'laundry') {
              for (let k = 0; k < 7; k++) this.debris.push({ kind: pick(['sock', 'shirt', 'undies', 'sock']), x: p.x, h: p.h + 1.5, vx: rnd(-7, 7), vh: rnd(-4, 12), rot: rnd(0, 6), vr: rnd(-8, 8), life: 4 });
            }
            this.say(i, pick(LINES[s.malf]), 1.4, true);
            this.focusOn({ who: [i], dur: 1.9, slow: 0.45, prio: 4 });
            this.comment({
              laundry: `${N(i)} abrió la mochila equivocada: ¡es la ropa sucia! Y no hay reserva…`,
              tangle: `${N(i)} armó un nudo marinero con el paracaídas.`,
              tiny: `El paracaídas de ${N(i)} es… talle infantil.`,
            }[s.malf], 4);
            break;
          case 'open':
            Sound.noise(0.35, { ftype: 'lowpass', freq: 450, q: 0.8, vol: 0.4 });
            if (s.malf === 'tiny') {
              this.say(i, pick(LINES.tiny), 1.6, true);
              this.focusOn({ who: [i], dur: 1.9, slow: 0.5, prio: 4 });
              this.comment(`El paracaídas de ${N(i)} es… talle infantil. Baja como una piedra.`, 4);
            } else if (s.malf) {
              if (s.malf === 'tangle') this.debris.push({ kind: s.malf, color: l.color, x: p.x, h: p.h + 3, vx: rnd(-3, 3), vh: 6, rot: 0, vr: rnd(-3, 3), life: 4 });
              this.say(i, pick(LINES.reserve), 1.4, true);
              this.comment(`Reserva abierta. ${N(i)} respira de nuevo.`, 2);
            }
            break;
          case 'carried':
            [0, 0.2, 0.45].forEach(w => SFX.honk(w));
            this.say(i, '¡BÁJENMEEE!', 2, true);
            this.comment(`¡Una bandada de gansos se lleva a ${N(i)}! Lo perdemos…`, 6);
            break;
          case 'landed': this.land(i, s, p); break;
        }
      });

      /* otros sucesos con hora */
      const sf = ex.selfie;
      if (sf) at('sf', sf.t + 0.6, () => { Sound.clack(1); this.fx[sf.i].flash = this.time; this.say(sf.i, '📸 ¡selfie!', 1.2, true); this.comment(`${N(sf.i)} aprovecha para la selfie.`, 1); });
      for (const lo of ex.lost) at('lost' + lo.i, lo.t, () => {
        const q = this.pos(lo.i);
        this.debris.push({ kind: lo.kind, color: this.lanes[lo.i].color, x: q.x, h: q.h + 1.6, vx: rnd(-3, 3), vh: rnd(4, 8), rot: 0, vr: rnd(-9, 9), life: 3.5 });
        this.fx[lo.i].lost = lo.kind;
        this.say(lo.i, LINES.lost[lo.kind], 1.4, true);
      });
      ex.wind.forEach((w, k) => at('wind' + k, w.t0 + 0.5, () => {
        Sound.noise(0.6, { ftype: 'lowpass', freq: 600, q: 0.5, vol: 0.25 });
        const flying = this.scripts.filter(s => phaseAt(s, t) === 'canopy');
        if (flying.length) this.say(pick(flying).i, pick(LINES.wind), 1.4, true);
        this.comment('Ráfaga de viento. Mal momento para peinarse.', 2);
      }));
      // rebotes del surf
      if (A && A.kind === 'surf' && t > A.tg && t < A.tr) {
        const f = this.fx[A.c];
        f.boingT = (f.boingT ?? 0.45) - dt;
        if (f.boingT <= 0) { f.boingT = 0.45; SFX.boing(); }
      }
      // charla (en el mano a mano, silencio)
      if (!sd || t < sd.t0) this.scripts.forEach((s, i) => {
        const ph = phaseAt(s, t);
        if (ph === 'canopy' && Math.random() < dt * 0.1) this.say(i, pick(s.malf === 'tiny' ? ['¡más despacio!', '¡aaah!', 'esto es muy rápido'] : LINES.calm), 1.8);
        if (ph === 'fail' && s.malf === 'laundry' && Math.random() < dt * 0.35) this.say(i, pick(['¿alguien tiene un paracaídas?', '¡esto no es lo que pedí!', '🧦🧦🧦', '¡mamáaa!', 'un calzoncillo no frena']), 1.4);
        if (ph === 'free' && Math.random() < dt * 0.15) this.say(i, pick(s.free === 'sit' ? LINES.sit : LINES.free), 1.2);
      });
    }

    land(i, s, p) {
      const N = this.lanes[i].name;
      this.fx[i].landed = this.time;
      const sd = this.ex.showdown, inShow = sd && this.t > sd.t0;
      const look = () => { if (!inShow) this.focusOn({ who: [i], dur: 1.7, slow: 0.6, prio: 2 }); };
      switch (s.style) {
        case 'pool':
          Sound.noise(0.6, { freq: 1300, q: 0.4, vol: 0.4 });
          for (let k = 0; k < 40; k++) this.parts.push({ x: p.x + rnd(-1, 1), h: 0.2, vx: rnd(-7, 7), vh: rnd(6, 16), g: 30, life: rnd(0.6, 1.1), r: rnd(0.15, 0.35), color: pick(['#bfe8ff', '#7cc8f5', '#ffffff']) });
          this.say(i, pick(LINES.pool), 1.8, true); look();
          this.comment(`${N} eligió la pileta. Valiente.`, 3);
          break;
        case 'tree':
          Sound.noise(0.6, { freq: 3500, q: 0.5, vol: 0.18 });
          for (let k = 0; k < 18; k++) this.parts.push({ x: p.x + rnd(-2, 2), h: p.h + rnd(2, 5), vx: rnd(-3, 3), vh: rnd(0, 4), g: 6, life: rnd(1, 1.8), r: rnd(0.2, 0.35), color: pick(['#3f9b4b', '#5bbf5a', '#2e7d3c']) });
          this.say(i, pick(LINES.tree), 2, true); look();
          this.comment(`${N} aterrizó en un árbol. Mañana traemos una escalera.`, 3);
          break;
        case 'house':
          Sound.thud(); Sound.clack(1);
          this.say(i, pick(LINES.house), 1.8, true); look();
          this.comment(`${N} cayó en el techo del vecino. Saluden.`, 3);
          break;
        case 'cow':
          Sound.thud();
          Sound.tone(160, 0.9, { type: 'sawtooth', vol: 0.07, slide: 105, when: 0.15 });
          this.later(() => this.say(i, pick(LINES.cow), 1.6, true), 300); look();
          this.comment(`${N} cayó arriba de la vaca. La vaca no está contenta.`, 3);
          break;
        case 'crater':
          Sound.bang(); Sound.thud();
          this.burst(p.x, 0.2, 45, '#8a6a3f', 9);
          this.later(() => this.say(i, pick(['estoy bien 👍', 'mmmf', '¿ya llegamos?', 'pedí reserva y me dieron medias']), 2, true), 700);
          this.comment(`${N} aterrizó de cabeza. Lo bueno: la ropa sucia llegó con él.`, 4);
          break;
        default: {
          Sound.thud();
          this.burst(p.x, 0.2, s.style === 'face' || s.style === 'drag' ? 22 : 10, '#c8b48a', 4);
          const onTarget = s.dist < TARGET_R;
          const pool = LINES[s.style] || (onTarget ? LINES.target : LINES.grass);
          this.later(() => this.say(i, pick(onTarget && !LINES[s.style] ? LINES.target : pool), 1.8, true), s.style === 'face' ? 500 : 150);
          if (s.style === 'face' || s.style === 'drag') look();
          if (onTarget) Sound.cheer(1.4, 0.08);
          this.comment({
            face: `${N}: aterrizaje facial. Puntaje técnico: 2.`,
            drag: `El paracaídas está paseando a ${N}.`,
            roll: `${N} rueda como un profesional. Bueno, casi.`,
            butt: `${N} aterriza de cola. Elegante.`,
          }[s.style] || (onTarget ? `¡${N} cae en la diana!` : `${N} cayó cerca… del pasto.`), inShow ? 7 : 2);
        }
      }
    }

    /* ---------- La medición del juez ---------- */
    startMeasure() {
      this.state = 'measure';
      this.updateUI();
      const w = this.ex.winner, r = this.ex.runner;
      const list = r >= 0 && this.scripts[r].dist < TARGET_R ? [r, w] : [w];
      this.meas = { t: 0, list, k: -1, x0: -TARGET_R - 7, shown: new Set(), all: false, done: false };
      this.focusOn({ who: list, pts: [[-TARGET_R - 1, 0], [TARGET_R + 1, 0]], dur: 99, prio: 11, maxS: 24 });
      this.comment('Vamos a la medición oficial…', 9);
    }
    stepMeasure(rdt) {
      const m = this.meas, T0 = 1.2, STEP = 2.1;
      m.t += rdt;
      const k = Math.floor((m.t - T0) / STEP);
      if (k >= 0 && k < m.list.length && k !== m.k) { m.k = k; SFX.drum(1.2); }
      m.list.forEach((i, kk) => {
        if (m.t < T0 + kk * STEP + 1.3 || m.shown.has(i)) return;
        m.shown.add(i);
        const s = this.scripts[i], N = this.lanes[i].name;
        if (i === this.ex.winner) {
          m.all = true;
          SFX.crash(); Sound.cheer(2.5, 0.15);
          const r = this.el.canvas.getBoundingClientRect();
          Confetti.burst(r.left + this.sx(s.xLand), r.top + this.sy(0) - this.fs, { count: 90, power: 10, angle: Math.PI / 2, spread: 2.2, colors: [this.lanes[i].color, '#fff', '#ffd34d'] });
          this.say(i, pick(['¡SÍÍÍ!', '¡GANÉ!', '¡diez puntos!']), 2.5, true);
          const rr = this.ex.runner;
          this.comment(m.list.length > 1 ? `¡${N}: ${fmt(s.dist)}! Gana por ${fmt(this.scripts[rr].dist - s.dist)}.` : `¡${N}: ${fmt(s.dist)}! ¡En el centro!`, 10);
        } else {
          Sound.pop();
          this.comment(`${N}: ${fmt(s.dist)}…`, 10);
        }
      });
      if (m.all && !m.done && m.t >= T0 + (m.list.length - 1) * STEP + 1.3 + 1.8) {
        m.done = true;
        this.later(() => this.showReveal(), 50);
      }
    }
    isRevealed(i) { return this.state === 'reveal' || (this.meas && (this.meas.all || this.meas.shown.has(i))); }

    sounds(dt) {
      const t = this.t;
      this.engineT = (this.engineT || 0) - dt;
      if (t < this.lastJump + 1.5 && this.engineT <= 0) { this.engineT = 0.28; Sound.tone(72, 0.34, { type: 'sawtooth', vol: 0.025 }); }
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
      const v = -(this.camV || 0) * this.cam.s;
      if (v > 120 && -(this.camV || 0) > 30) {
        const n = Math.min(4, v / 250 * dt * 60);
        for (let k = 0; k < n; k++) if (Math.random() < n / 4) this.streaks.push({ x: Math.random() * this.W, y: this.H + 20, len: rnd(20, 60) });
      }
      for (const st of this.streaks) st.y -= Math.max(300, v * 1.6) * dt;
      this.streaks = this.streaks.filter(st => st.y + st.len > -10);
    }

    /* ---------- Poses ---------- */
    poseOf(i, s, ph, t) {
      const tm = this.time, ex = this.ex, fx = this.fx[i];
      const STAR = { rot: Math.PI / 2 + 0.08 * Math.sin(tm * 3 + i), legs: [[-0.45, -1.2], [-0.2, -1.0]], arms: [[-2.3, -1.6], [-2.0, -1.3]], mouth: 'o', flap: true };
      const HANG = { rot: 0.05 * Math.sin(tm * 2 + i), legs: [[0.12 + 0.08 * Math.sin(tm * 2.3 + i), 0.05], [-0.06 + 0.08 * Math.sin(tm * 2.3 + i + 1), -0.02]], arms: [[2.75, 2.95], [2.45, 2.8]] };
      const KICK = [[0.6 * Math.sin(tm * 13), 0.2], [-0.6 * Math.sin(tm * 13), 0.1]];
      const FLAIL = w => [[2.4 + w, 2.8], [2.4 - w, 2.9]];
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
        if (sf && sf.i === i && t > sf.t && t < sf.t + 1.6) P = { ...STAR, arms: [[1.8, 2.6], STAR.arms[1]], phone: true, mouth: 'grin', flap: false };
        const hf = ex.highfive;
        if (hf && (hf.a === i || hf.b === i)) {
          if (t > hf.tc - 0.5 && t < hf.tc) P = { ...STAR, arms: [[-3.0, -3.0], STAR.arms[1]], mouth: 'grin' };
          if (t >= hf.tc && t < hf.tc + 0.9) P = { ...STAR, rot: STAR.rot + (t - hf.tc) * 9 * (i === hf.a ? 1 : -1) };
        }
        const g = ex.goose;
        if (g && g.i === i && g.type === 'hit' && t >= g.tb && t < g.tb + 1.1) P = { ...STAR, rot: STAR.rot + (t - g.tb) * 11, dizzy: true };
        if (s.attach && t > s.attach.tr) P = { ...STAR, mouth: 'grin' };
        if (fx.lost && P.mouth !== 'grin') P.mouth = 'o';
        return P;
      };
      switch (ph) {
        case 'plane': return null;
        case 'cling': return { rot: -0.5 + 0.12 * Math.sin(tm * 9), legs: [[0.7 * Math.sin(tm * 14), 0.3], [-0.7 * Math.sin(tm * 14), 0.2]], arms: [[3.0, 3.1], [2.8, 3.0]], mouth: 'o' };
        case 'free': return freePose();
        case 'attached':
          if (s.attach.kind === 'hitch') return { rot: 0.1 * Math.sin(tm * 3), legs: KICK, arms: [[3.0, 3.1], [2.85, 3.0]], mouth: 'grin' };
          return { rot: 0.18 * Math.sin(tm * 3.5), legs: [[0.4, -0.6], [-0.3, -0.35]], arms: [[1.7 + 0.4 * Math.sin(tm * 4), 1.9], [-1.7 + 0.4 * Math.sin(tm * 4), -1.9]], mouth: 'grin' };
        case 'fail': {
          const spin = s.malf === 'tangle' ? tm * 7 : 0.3 * Math.sin(tm * 10);
          return { rot: spin, legs: KICK, arms: FLAIL(Math.sin(tm * 15) * 0.7), mouth: 'o' };
        }
        case 'open': {
          const F = s.attach ? { rot: 0 } : freePose(), p = clamp((t - s.tEff) / OPEN, 0, 1);
          return { ...HANG, rot: lerp(((F.rot % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI, 0, smooth(p)), mouth: 'o' };
        }
        case 'carried': return { ...HANG, legs: KICK, mouth: 'o' };
        case 'canopy': {
          const left = s.tland - t, g = ex.goose, tg = ex.tangle;
          if (s.malf === 'tiny') return { ...HANG, legs: KICK, arms: [[2.75, 2.95], [2.45, 2.8]], mouth: 'o', flap: true };
          if (fx.dizzyUntil && t < fx.dizzyUntil) return { ...HANG, dizzy: true, rot: 0.3 * Math.sin(tm * 6) };
          if (tg && (tg.a === i || tg.b === i) && t > tg.t0 && t < tg.t0 + tg.dur) return { ...HANG, legs: KICK, arms: FLAIL(Math.sin(tm * 14) * 0.6), mouth: 'o' };
          const A = ex.attach;
          if (A && A.d === i && t > A.tg && t < A.tr) return { ...HANG, legs: A.kind === 'hitch' ? [[0.02, 0], [-0.02, 0]] : HANG.legs, mouth: 'o' };
          if (left < 0.9 && s.style !== 'tree') return { ...HANG, legs: [[0.6, 0.15], [0.45, 0.1]] };
          return { ...HANG, mouth: g && g.i === i && t > g.tb && t < g.tb + 1.2 ? 'o' : 'smile' };
        }
      }
      // en el piso
      const u = t - s.tland, w = 0.25 * Math.sin(tm * 9);
      const STAND = { rot: 0, legs: [[0.08, 0], [-0.08, 0]], arms: [[0.25, 0.1], [-0.2, -0.05]], snap: true };
      const SIT = { rot: 0, legs: [[1.5, 0], [1.4, 0.05]], arms: [[-0.5, -0.3], [-0.7, -0.4]], snap: true };
      const won = this.meas && this.meas.all && i === ex.winner;
      if (won) return { ...STAND, arms: [[2.6 + w, 2.9 + w], [-2.6 - w, -2.9 - w]], legs: [[0.2 + Math.abs(w), 0], [-0.2, 0]], mouth: 'grin' };
      const dg = ex.dog;
      if (dg && dg.i === i && t > dg.t + 1 && t < dg.t + 3.6) return { ...STAND, arms: [[1.6 + w * 2, 2.2], [-1.0, -1.4]], mouth: 'o', flip: dg.dir < 0 };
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
          const f = u < 1.6 ? Math.sin(tm * 14) * 0.5 : 0;
          return { rot: Math.PI / 2, flip: dir < 0, legs: [[-0.3 + f, -0.6], [-0.1 - f, -0.5]], arms: [[-2.6 + f, -2.9], [-2.3 - f, -2.6]], snap: true, mouth: 'o', dizzy: u > 1.6 };
        }
        case 'tree': return { rot: 0.12 * Math.sin(tm * 2), legs: [[0.15 * Math.sin(tm * 3), 0.05], [-0.1, -0.05]], arms: [[2.75, 2.95], [2.45, 2.8]], mouth: 'smile' };
        case 'crater': return { rot: Math.PI, legs: [[0.5 * Math.sin(tm * 11), 0.3], [-0.5 * Math.sin(tm * 11), 0.2]], arms: [[0.4, 0.2], [-0.4, -0.2]], snap: true, sink: this.fs * 0.42, mouth: 'o' };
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
      const hTop = this.cam.h + H / 2 / k, hBot = this.cam.h - H / 2 / k;
      const col = h => { const q = clamp(h / 700, 0, 1); return `rgb(${Math.round(lerp(150, 52, q))},${Math.round(lerp(208, 110, q))},${Math.round(lerp(255, 214, q))})`; };
      const sky = c.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, col(hTop)); sky.addColorStop(1, col(hBot));
      c.fillStyle = sky; c.fillRect(0, 0, W, H);
      const sun = c.createRadialGradient(W * 0.85, H * 0.14, 0, W * 0.85, H * 0.14, Math.min(W, H) * 0.25);
      sun.addColorStop(0, 'rgba(255,250,215,.95)'); sun.addColorStop(0.15, 'rgba(255,245,200,.6)'); sun.addColorStop(1, 'rgba(255,245,200,0)');
      c.fillStyle = sun; c.fillRect(0, 0, W, H);

      this.drawClouds(c, false);
      this.drawGround(c);

      if (this.state !== 'ready' && this.scripts) {
        this.drawDog(c);
        if (t < this.lastJump + 6) drawPlane(c, this.sx(planeX(t)), this.sy(H0), k, this.time, t >= GREEN ? '#3dff7a' : '#ff3d5f');
        for (const d of this.debris) this.drawDebris(c, d);
        const order = this.scripts.map((s, i) => i).sort((a, b) => this.pos(b).h - this.pos(a).h);
        const labels = [];
        for (const i of order) { const L = this.drawJumper(c, i); if (L) labels.push(L); }
        this.drawTangle(c);
        this.drawFlock(c);
        this.drawGoose(c);
        this.drawBonk(c);
        this.drawReferee(c);
        for (const p of this.parts) {
          c.globalAlpha = clamp(p.life * 2, 0, 1); c.fillStyle = p.color;
          c.beginPath(); c.arc(this.sx(p.x), this.sy(p.h), clamp(p.r * k, 1, 6), 0, Math.PI * 2); c.fill();
        }
        c.globalAlpha = 1;
        this.drawClouds(c, true);
        c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 1.5;
        c.beginPath(); for (const st of this.streaks) { c.moveTo(st.x, st.y); c.lineTo(st.x, st.y + st.len); } c.stroke();
        this.spreadLabels(c, labels);
        for (const L of labels) this.drawLabel(c, L, 'tag');
        for (const L of labels) this.drawLabel(c, L, 'bubble');
        this.drawMeasureNumbers(c);
        this.drawStandings(c);
        if (t > GREEN - 0.2 && t < GREEN + 1.1) this.banner(c, '¡LUZ VERDE!', '#3dff7a', (t - GREEN + 0.2) / 1.3);
        if (this.tscale < 0.8) this.drawSlowmo(c);
      } else {
        this.drawLineup(c);
      }
      this.drawComm(c);
      if (this.flash) { c.fillStyle = `rgba(255,255,255,${this.flash})`; c.fillRect(0, 0, W, H); }
    }

    drawClouds(c, front) {
      const k = this.cam.s;
      for (const cl of this.clouds) {
        if (cl.front !== front) continue;
        const x = this.sx(cl.x), y = this.sy(cl.h), r = cl.r * k;
        if (x + r * 2.5 < 0 || x - r * 2.5 > this.W || y + r < 0 || y - r > this.H) continue;
        c.fillStyle = front ? 'rgba(255,255,255,.7)' : 'rgba(255,255,255,.9)';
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
      const off = this.cam.x * k * 0.35;
      c.fillStyle = '#8fc6a2';
      c.beginPath(); c.moveTo(0, y0);
      for (let x = 0; x <= W + 20; x += 20) c.lineTo(x, y0 - (26 + 18 * Math.sin((x + off) * 0.011) + 10 * Math.sin((x + off) * 0.027)) * Math.min(1.4, k / 4));
      c.lineTo(W, y0); c.closePath(); c.fill();
      c.fillStyle = '#6fb784';
      c.beginPath(); c.moveTo(0, y0);
      for (let x = 0; x <= W + 20; x += 20) c.lineTo(x, y0 - (12 + 9 * Math.sin((x + off * 1.6) * 0.017 + 2)) * Math.min(1.4, k / 4));
      c.lineTo(W, y0); c.closePath(); c.fill();
      const g = c.createLinearGradient(0, y0, 0, H);
      g.addColorStop(0, '#5cc46a'); g.addColorStop(1, '#3a9a50');
      c.fillStyle = g; c.fillRect(0, y0, W, Math.max(0, H - y0));
      const t = this.t;
      for (const key of ['tree', 'tree2']) {
        const sp = SPOTS[key], x = this.sx(sp.x);
        c.fillStyle = '#7a4f2f'; c.fillRect(x - 0.6 * k, this.sy(6), 1.2 * k, 6 * k);
        c.fillStyle = '#2e7d3c';
        c.beginPath(); c.arc(x - 2.2 * k, this.sy(8.5), 3.2 * k, 0, Math.PI * 2); c.arc(x + 2.2 * k, this.sy(8.5), 3.2 * k, 0, Math.PI * 2); c.arc(x, this.sy(11), 4 * k, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,255,255,.12)'; c.beginPath(); c.arc(x - 1 * k, this.sy(12), 2 * k, 0, Math.PI * 2); c.fill();
      }
      { const sp = SPOTS.house, x0 = this.sx(sp.x - 8), x1 = this.sx(sp.x + 8);
        c.fillStyle = '#f2e3c9'; c.fillRect(x0, this.sy(5.5), x1 - x0, 5.5 * k);
        c.fillStyle = '#7a4f2f'; c.fillRect(this.sx(sp.x - 1.2), this.sy(3.2), 2.4 * k, 3.2 * k);
        c.fillStyle = '#7cc8f5'; c.fillRect(this.sx(sp.x - 6), this.sy(4), 3 * k, 2 * k); c.fillRect(this.sx(sp.x + 3), this.sy(4), 3 * k, 2 * k);
        c.fillStyle = '#c8473b'; c.fillRect(this.sx(sp.x + 4), this.sy(10.5), 1.6 * k, 4 * k);
        c.fillStyle = '#e0584a';
        c.beginPath(); c.moveTo(this.sx(sp.x - 9.5), this.sy(5.3)); c.lineTo(this.sx(sp.x), this.sy(9.4)); c.lineTo(this.sx(sp.x + 9.5), this.sy(5.3)); c.closePath(); c.fill(); }
      { const sp = SPOTS.pool, x = this.sx(sp.x), rx = sp.w / 2 * k, ry = Math.max(4, rx * 0.16);
        c.fillStyle = '#e8eef5'; c.beginPath(); c.ellipse(x, y0, rx + 0.8 * k, ry + 0.4 * k, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#3fa7e6'; c.beginPath(); c.ellipse(x, y0, rx, ry, 0, 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 1.2;
        c.beginPath(); c.ellipse(x + Math.sin(this.time) * rx * 0.2, y0, rx * 0.5, ry * 0.4, 0, 0, Math.PI); c.stroke(); }
      { const x = this.sx(0), R = TARGET_R * k, ry = Math.max(5, R * 0.16);
        for (let r = RINGS; r >= 1; r--) {
          c.fillStyle = r === 1 ? '#ffd34d' : r % 2 ? '#ffffff' : '#ff3d5f';
          c.beginPath(); c.ellipse(x, y0, R * r / RINGS, ry * r / RINGS, 0, 0, Math.PI * 2); c.fill();
        }
      }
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
      if (ph === 'plane') { this.geo[i] = null; return null; }
      const fs = this.fs, k = this.cam.s, fx = this.fx[i], ex = this.ex;
      const P = this.poseOf(i, s, ph, t);
      const p = this.pos(i);
      let x = this.sx(p.x) + p.px;
      const base = { color: l.color, skin: l.skin, hair: l.hair, helmet: l.helmet, time: this.time };
      const vx = (xAt(s, ex, t + 0.05) - xAt(s, ex, t - 0.05)) / 0.1;
      let tilt = clamp(vx * 0.025, -0.4, 0.4);
      let G, top = null;
      if (ph === 'cling') {
        x = this.sx(planeX(t) + DOOR - 0.6);
        G = drawGuy(c, x, this.sy(H0 - 1.2), fs, { ...base, ...P });
      } else if (ph === 'landed') {
        const sp = s.spot ? SPOTS[s.spot] : null;
        if (s.style === 'tree') {
          const tx = this.sx(sp.x);
          G = drawGuy(c, x, this.sy(s.groundH) - fs * 0.4, fs, { ...base, ...P });
          c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 0.9;
          c.beginPath(); c.moveTo(G.sh[0], G.sh[1]); c.lineTo(tx + (x - tx) * 0.3, this.sy(13.5)); c.moveTo(G.sh[0], G.sh[1]); c.lineTo(tx - (x - tx) * 0.5, this.sy(12.5)); c.stroke();
          c.fillStyle = l.color; c.globalAlpha = 0.92;
          c.beginPath(); c.ellipse(tx, this.sy(13.6), 4.6 * k, 1.6 * k, (x - tx) > 0 ? 0.2 : -0.2, Math.PI, Math.PI * 2); c.fill();
          c.globalAlpha = 1;
        } else if (s.style === 'cow') {
          const u = t - s.tland, run = u < 3.2 && u > 0;
          const y0 = this.sy(0), ck = Math.max(k, fs / 5);
          drawCow(c, x, y0, ck, this.time, run, u < 1.5 ? -1 : 1);
          G = drawGuy(c, x + 0.3 * ck * (u < 1.5 ? 1 : -1), y0 - 2.9 * ck - (run ? Math.abs(Math.sin(this.time * 16)) * 0.5 * ck : 0), fs, { ...base, ...P, snap: true });
        } else if (s.style === 'crater') {
          const y0 = this.sy(0);
          c.fillStyle = '#4a321c'; c.beginPath(); c.ellipse(x, y0, fs * 0.42, fs * 0.1, 0, 0, Math.PI * 2); c.fill();
          c.save(); c.beginPath(); c.rect(0, 0, this.W, y0 + 1); c.clip();
          G = drawGuy(c, x, y0, fs, { ...base, ...P });
          c.restore();
          c.fillStyle = '#8a6a3f';
          for (const sd of [-1, 1]) { c.beginPath(); c.ellipse(x + sd * fs * 0.42, y0, fs * 0.2, fs * 0.11, 0, Math.PI, Math.PI * 2); c.fill(); }
          [['sock', -0.9], ['undies', 0.85], ['shirt', 1.4]].forEach(([kd, o]) => this.drawDebris(c, { kind: kd, x: s.xLand + o * fs / k, h: 0.25, rot: o, life: 1 }));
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
          const u = t - s.tland, away = Math.sign(s.xLand) || 1;
          if (s.gear === 'chute') {
            if (s.style === 'drag' && u < slideDur(s)) {
              drawCanopy(c, [x + away * fs * 0.4, gy - fs * 0.15], fs, { color: s.malf === 'tangle' ? '#f1eff8' : l.color, tilt: away * 1.35, open: 1 });
            } else {
              const tangle = s.malf === 'tangle';
              drawSlumped(c, x, gy, fs, u, away, this.time + s.i, tangle ? '#f1eff8' : l.color, tangle ? l.color : null, s.malf === 'tiny' ? 0.5 : 1);
            }
          }
          G = drawGuy(c, x, gy, fs, { ...base, ...P });
          if (s.gear === 'umbrella') drawUmbrella(c, G.hands[0], fs, l.color, 0.15);
          if (s.style === 'face' && u > 0.1) {
            c.fillStyle = '#c8b48a'; c.beginPath(); c.ellipse(G.head[0], gy, fs * 0.22, fs * 0.07, 0, 0, Math.PI * 2); c.fill();
          }
        }
        if (P.dizzy || s.style === 'face') this.stars(c, G, fs, 4);
      } else {
        let y = this.sy(p.h) - fs * 0.4;
        // colgado de las piernas de otro / parado sobre su paracaídas (se acomoda en pantalla)
        const a = s.attach;
        if (a) {
          const w = clamp((t - a.tg + 0.3) / 0.3, 0, 1) * clamp(1 - (t - a.tr) / 0.35, 0, 1);
          const dg = this.geo[a.D.i];
          if (w > 0 && dg) {
            let ax = null, ay = null;
            if (a.kind === 'hitch') { ax = dg.feet[0]; ay = dg.feet[1] + fs * 0.62; }
            else if (dg.top) { ax = dg.top[0]; ay = dg.top[1] - fs * 0.42 - Math.abs(Math.sin(this.time * 7)) * fs * 0.35; }
            if (ax != null) { x = lerp(x, ax, w); y = lerp(y, ay, w); }
          }
        }
        const tg = ex.tangle;
        if (tg && (tg.a === i || tg.b === i) && t > tg.t0 && t < tg.t0 + tg.dur) tilt += (i === tg.a ? 1 : -1) * 0.3 * Math.sin((t - tg.t0) * 5) + 0.15 * Math.sin(this.time * 13);
        G = drawGuy(c, x, y, fs, { ...base, ...P });
        if (ph === 'fail' && ['laundry', 'tangle', 'tiny'].includes(s.malf)) this.drawMalf(c, s, G, fs, l);
        if (ph === 'open' || ph === 'canopy' || ph === 'carried') {
          const open = ph === 'open' ? clamp((t - s.tEff) / OPEN, 0, 1) : 1;
          if (s.gear === 'umbrella') top = drawUmbrella(c, G.hands[0], fs, l.color, tilt * 0.6);
          else if (s.malf === 'tiny') top = drawCanopy(c, G.sh, fs, { color: l.color, tilt: tilt + 0.3 * Math.sin(this.time * 7), open: 1 - (1 - open) ** 3, scale: 0.42 });
          else top = drawCanopy(c, G.sh, fs, { color: s.malf === 'tangle' ? '#f1eff8' : l.color, stripe: s.malf === 'tangle' ? l.color : null, tilt, open: 1 - (1 - open) ** 3 });
        }
        if (fx.flash && this.time - fx.flash < 0.25) {
          c.fillStyle = `rgba(255,255,255,${1 - (this.time - fx.flash) / 0.25})`;
          c.beginPath(); c.arc(G.hands[0][0], G.hands[0][1], fs * 0.8, 0, Math.PI * 2); c.fill();
        }
        if (P.dizzy) this.stars(c, G, fs, 6);
      }
      this.geo[i] = { feet: G.feet, head: G.head, top, HR: G.HR, sh: G.sh };
      // etiqueta
      let ly = s.style === 'crater' && ph === 'landed' ? this.sy(0) - fs * 0.95 : G.head[1] - G.HR - 6;
      if (top) ly = Math.min(ly, top[1] - 8);
      else if (ph === 'fail') ly = Math.min(ly, G.sh[1] - fs * 1.75);
      const gs = ex.goose;
      if (top && gs && gs.i === i && gs.type === 'perch' && t > gs.tb - 0.4) ly -= fs * 0.55;
      const fl = ex.flock;
      if (top && fl && fl.i === i && t > fl.tk - 0.5) ly -= fs * 0.7;
      let text = l.name;
      if (ph === 'carried') text += ' · 🪿';
      if (ph === 'landed' && t - s.tland > 0.5) {
        if (s.spot) text += ` · ${SPOTS[s.spot].icon}`;
        else if (s.dist < TARGET_R && !this.isRevealed(i)) text += ' · 🎯 ?';
        else text += ` · ${fmt(s.dist)}`;
        if (this.meas && this.meas.all && i === ex.winner) text = '👑 ' + text;
      }
      if (ph === 'attached' && s.attach.kind === 'hitch') return { x: G.head[0] + fs * 0.95, y: G.head[1] + fs * 0.1, text, color: l.color, fx };
      return { x: G.head[0], y: ly, text, color: l.color, fx };
    }

    stars(c, G, fs, sp) {
      for (let kk = 0; kk < 3; kk++) {
        const a = this.time * sp + kk * 2.1;
        star(c, G.head[0] + Math.cos(a) * fs * 0.22, G.head[1] - fs * 0.18 + Math.sin(a) * fs * 0.07, Math.max(2, fs * 0.06), '#ffd34d');
      }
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

    /** Las líneas de los dos paracaídas enredados. */
    drawTangle(c) {
      const tg = this.ex.tangle, t = this.t;
      if (!tg || t < tg.t0 || t > tg.t0 + tg.dur) return;
      const A = this.geo[tg.a], B = this.geo[tg.b];
      if (!A || !B || !A.top || !B.top) return;
      c.save(); c.lineWidth = 1.6; c.lineCap = 'round';
      [[this.lanes[tg.a].color, 0], [this.lanes[tg.b].color, 2]].forEach(([col, ph]) => {
        c.strokeStyle = col; c.beginPath();
        for (let j = 0; j <= 12; j++) {
          const u = j / 12, x = lerp(A.top[0], B.top[0], u), y = lerp(A.top[1], B.top[1], u) + Math.sin(u * Math.PI) * this.fs * 0.3;
          c.lineTo(x + Math.sin(this.time * 12 + j + ph) * 4, y + Math.cos(this.time * 10 + j + ph) * 4);
        }
        c.stroke();
      });
      c.restore();
    }

    drawFlock(c) {
      const f = this.ex.flock, t = this.t;
      if (!f || t < f.tk - 2.4 || t > f.tk + 8) return;
      const fs = this.fs, k = this.cam.s, geo = this.geo[f.i];
      let ax, ay;
      if (t < f.tk || !geo || !geo.top) {
        const p = this.pos(f.i, f.tk);
        ax = this.sx(p.x) - f.dir * (f.tk - t) * 18 * k;
        ay = this.sy(p.h) - fs * 2.6;
      } else { ax = geo.top[0]; ay = geo.top[1] - fs * 0.2; }
      const V = [[0, 0], [-1, -0.7], [-1, 0.7], [-2, -1.4], [-2, 1.4], [-3, -2.1], [-3, 2.1]];
      const gs = V.map(([u, v]) => [ax + f.dir * (u + 1.5) * fs * 0.42, ay + v * fs * 0.22 - fs * 0.25]);
      if (t >= f.tk && geo && geo.top) {
        c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1;
        c.beginPath(); for (const g of gs) { c.moveTo(g[0], g[1] + fs * 0.12); c.lineTo(geo.top[0], geo.top[1]); } c.stroke();
      }
      gs.forEach((g, n) => drawGoose(c, g[0], g[1], fs * 0.55, f.dir, this.time + n * 0.37, false));
    }

    drawGoose(c) {
      const g = this.ex && this.ex.goose;
      if (!g) return;
      const t = this.t, s = this.scripts[g.i], fs = this.fs;
      const sp = 26;
      let gx, gh, sitting = false;
      const target = this.pos(g.i, g.tb);
      const topU = g.type === 'perch' ? fs * 2.15 / this.cam.s : fs * 0.9 / this.cam.s;
      if (t < g.tb) {
        if (t < g.tb - 3.5) return;
        gx = target.x - g.dir * sp * (g.tb - t); gh = this.pos(g.i, t).h + topU;
      } else if (g.type === 'perch' && t < s.tland - 0.3) {
        const geo = this.geo[g.i];
        if (geo && geo.top) { drawGoose(c, geo.top[0], geo.top[1] - fs * 0.12, fs * 0.85, g.dir, this.time, true); return; }
        const p = this.pos(g.i); gx = p.x; gh = p.h + topU; sitting = true;
      } else {
        const t1 = g.type === 'perch' ? s.tland - 0.3 : g.tb;
        if (t > t1 + 3) return;
        const base = g.type === 'perch' ? this.pos(g.i, t1) : target;
        gx = base.x + g.dir * sp * (t - t1); gh = base.h + topU + 6 * (t - t1);
      }
      drawGoose(c, this.sx(gx), this.sy(gh), fs * 0.85, g.dir, this.time, sitting);
    }

    /** La zapatilla que cae de uno y le pega al de abajo. */
    drawBonk(c) {
      const b = this.ex.bonk, t = this.t;
      if (!b || t < b.t0 || t > b.t1) return;
      const X = this.geo[b.x], Y = this.geo[b.y];
      if (!X || !Y) return;
      const u = (t - b.t0) / (b.t1 - b.t0), fs = this.fs;
      const x = lerp(X.feet[0], Y.head[0], u), y = lerp(X.feet[1], Y.head[1] - Y.HR, u * u);
      c.save(); c.translate(x, y); c.rotate(u * 14);
      c.fillStyle = '#3a2f55'; rrect(c, -fs * 0.16, -fs * 0.07, fs * 0.32, fs * 0.14, fs * 0.05); c.fill();
      c.fillStyle = '#fff'; c.fillRect(-fs * 0.16, fs * 0.03, fs * 0.32, fs * 0.035);
      c.restore();
    }

    drawDog(c) {
      const d = this.ex.dog, t = this.t;
      if (!d || t < d.t || t > d.t + 3.8) return;
      const s = this.scripts[d.i], k = Math.max(this.cam.s, this.fs / 4.5), u = t - d.t;
      let x, dir, run = true, shoe = false;
      if (u < 1) { x = lerp(s.xLand + d.dir * 26, s.xLand + d.dir * 1.4, u); dir = -d.dir; }
      else if (u < 1.4) { x = s.xLand + d.dir * 1.4; dir = -d.dir; run = false; shoe = u > 1.15; }
      else { x = lerp(s.xLand + d.dir * 1.4, s.xLand + d.dir * 40, (u - 1.4) / 2.4); dir = d.dir; shoe = true; }
      drawDog(c, this.sx(x), this.sy(0), k, this.time, dir, run, shoe);
    }

    drawReferee(c) {
      const m = this.meas;
      if (!m) return;
      const T0 = 1.2, STEP = 2.1, fs = this.fs, y0 = this.sy(0);
      const walk = clamp(m.t / T0, 0, 1);
      const rx = lerp(m.x0, -1.2, smooth(walk));
      // cintas
      m.list.forEach((i, kk) => {
        const s = this.scripts[i], q = clamp((m.t - T0 - kk * STEP) / 0.8, 0, 1);
        if (q <= 0) return;
        const xe = lerp(0, s.xLand, smooth(q)), x0 = this.sx(0), x1 = this.sx(xe);
        const done = kk < m.k || m.shown.has(i);
        c.strokeStyle = done && !(i === this.ex.winner) ? 'rgba(255,211,77,.55)' : '#ffd34d';
        const tw = Math.max(3, fs * 0.07), col = c.strokeStyle;
        c.strokeStyle = '#2a1650'; c.lineWidth = tw + 3;
        c.beginPath(); c.moveTo(x0, y0 - 2); c.lineTo(x1, y0 - 2); c.stroke();
        c.strokeStyle = col; c.lineWidth = tw;
        c.beginPath(); c.moveTo(x0, y0 - 2); c.lineTo(x1, y0 - 2); c.stroke();
        c.strokeStyle = '#7a5a00'; c.lineWidth = 1;
        const step = this.cam.s * 0.5;
        if (step > 3) { c.beginPath(); for (let xx = x0; Math.abs(xx - x0) < Math.abs(x1 - x0); xx += Math.sign(x1 - x0 || 1) * step) { c.moveTo(xx, y0 - 4); c.lineTo(xx, y0); } c.stroke(); }
        c.fillStyle = '#ffd34d'; c.beginPath(); c.arc(x1, y0 - 2, Math.max(3, fs * 0.06), 0, Math.PI * 2); c.fill();
      });
      // el juez (camiseta a rayas)
      const walking = walk < 1;
      const ph = this.time * 10;
      const legs = walking ? [[0.5 * Math.sin(ph), 0.1], [-0.5 * Math.sin(ph), 0.1]] : [[0.1, 0], [-0.1, 0]];
      const arms = walking ? [[-0.5 * Math.sin(ph), 0.3], [0.5 * Math.sin(ph), 0.3]] : [[1.4, 1.2], [0.6, 0.3]];
      const G = drawGuy(c, this.sx(rx), y0 + fs * 0.32, fs, { rot: 0, legs, arms, snap: true, color: '#1b1b1b', stripes: true, skin: '#e8b68f', hair: '#4a2c17', helmet: true, helmetColor: '#1b1b1b', time: this.time, pack: false, flip: !walking && this.meas.list.length && this.scripts[this.meas.list[clamp(this.meas.k, 0, this.meas.list.length - 1)]].xLand < 0 });
      c.fillStyle = '#ffd34d'; c.beginPath(); c.arc(this.sx(0), y0 - 4, Math.max(4, fs * 0.09), 0, Math.PI * 2); c.fill();
      this.drawLabel(c, { x: G.hip[0], y: y0 + fs * 0.32 + 18, text: '📏 Juez', color: '#1b1b1b' }, 'tag');
    }

    drawMeasureNumbers(c) {
      const m = this.meas;
      if (!m) return;
      m.list.forEach(i => {
        if (!m.shown.has(i)) return;
        const s = this.scripts[i], g = this.geo[i];
        if (!g) return;
        const win = i === this.ex.winner;
        const age = this.time - (m.at?.[i] ?? (m.at = { ...(m.at || {}), [i]: this.time })[i]);
        const sc = Math.min(1, age * 5) * (1 + 0.25 * Math.max(0, 1 - age * 3));
        const sz = clamp(this.fs * 0.5, 16, 30) * sc;
        c.save();
        c.font = `700 ${sz}px Fredoka, Nunito, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        const text = fmt(s.dist), w = c.measureText(text).width + sz;
        const x = g.head[0], y = g.head[1] - this.fs * 1.3;
        c.fillStyle = win ? '#ffd34d' : '#ffffff'; rrect(c, x - w / 2, y - sz * 0.75, w, sz * 1.5, sz * 0.75); c.fill();
        c.fillStyle = '#2a1650'; c.fillText(text, x, y + 1);
        c.restore();
      });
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
        case 'shoe': c.fillStyle = '#3a2f55'; rrect(c, -fs * 0.3, -fs * 0.12, fs * 0.6, fs * 0.24, fs * 0.1); c.fill(); c.fillStyle = '#fff'; c.fillRect(-fs * 0.3, fs * 0.06, fs * 0.6, fs * 0.06); break;
        case 'phone': c.fillStyle = '#16121f'; rrect(c, -fs * 0.14, -fs * 0.25, fs * 0.28, fs * 0.5, fs * 0.05); c.fill(); c.fillStyle = '#4bb8f0'; c.fillRect(-fs * 0.1, -fs * 0.2, fs * 0.2, fs * 0.38); break;
        case 'glasses': c.strokeStyle = '#16121f'; c.lineWidth = fs * 0.06; c.beginPath(); c.arc(-fs * 0.15, 0, fs * 0.12, 0, Math.PI * 2); c.moveTo(fs * 0.27, 0); c.arc(fs * 0.15, 0, fs * 0.12, 0, Math.PI * 2); c.moveTo(-fs * 0.03, 0); c.lineTo(fs * 0.03, 0); c.stroke(); break;
        case 'feather': c.fillStyle = '#fff'; c.beginPath(); c.ellipse(0, 0, fs * 0.08, fs * 0.25, 0, 0, Math.PI * 2); c.fill(); break;
        case 'tangle': c.lineWidth = fs * 0.12; c.beginPath(); for (let j = 0; j < 10; j++) c.lineTo(Math.sin(j * 1.7) * fs * 0.4, (j - 5) * fs * 0.18); c.stroke(); break;
        case 'tiny': drawCanopy(c, [0, fs * 0.6], fs * 2, { color: col, scale: 0.28, open: 1 }); break;
      }
      c.restore();
    }

    /** Corre hacia arriba las etiquetas que se pisan. */
    spreadLabels(c, labels) {
      const fsz = clamp(this.fs * 0.42, 11, 16), ph = fsz + 6;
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

    drawLabel(c, L, mode) {
      const fsz = clamp(this.fs * 0.42, 11, 16);
      c.font = `800 ${fsz}px Nunito, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      const text = ellipsize(c, L.text, L.max || 150);
      const tw = c.measureText(text).width, ph = fsz + 6, pw = tw + 12;
      const y = clamp(L.y - ph / 2, ph / 2 + 2, this.H - ph / 2 - 2), x = clamp(L.x, pw / 2 + 2, this.W - pw / 2 - 2);
      if (mode !== 'bubble') {
        c.fillStyle = L.color; rrect(c, x - pw / 2, y - ph / 2, pw, ph, ph / 2); c.fill();
        c.fillStyle = '#fff'; c.fillText(text, x, y + 0.5);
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
      const t = this.t;
      const landed = this.scripts.map((s, i) => ({ s, i })).filter(o => isFinite(o.s.tland) && t >= o.s.tland + 0.5);
      const carried = this.scripts.filter(s => s.carried && t >= s.carried.tk);
      if (!landed.length && !carried.length) return;
      const hidden = landed.filter(o => !o.s.spot && o.s.dist < TARGET_R && !this.isRevealed(o.i)).sort((a, b) => a.s.tland - b.s.tland);
      const shown = landed.filter(o => !hidden.includes(o)).sort((a, b) => a.s.dist - b.s.dist);
      const air = this.scripts.length - landed.length - carried.length;
      const rows = [
        ...hidden.map(o => ({ i: o.i, rank: '?', right: '🎯 ?' })),
        ...shown.map((o, k) => ({ i: o.i, rank: hidden.length ? '' : String(k + 1), right: o.s.spot ? SPOTS[o.s.spot].icon : fmt(o.s.dist) })),
        ...carried.map(s => ({ i: s.i, rank: '', right: '🪿' })),
      ];
      const fsz = 12, rh = 18, w = 172, h = 26 + (rows.length + (air > 0 ? 1 : 0)) * rh;
      c.save();
      c.fillStyle = 'rgba(16,8,40,.62)'; rrect(c, 10, 10, w, h, 10); c.fill();
      c.font = '900 10px Nunito, sans-serif'; c.fillStyle = 'rgba(255,255,255,.7)'; c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText('🎯 MÁS CERCA DEL CENTRO', 20, 23);
      rows.forEach((r, k) => {
        const y = 23 + (k + 1) * rh, l = this.lanes[r.i];
        c.font = `800 ${fsz}px Nunito, sans-serif`;
        c.fillStyle = r.rank === '1' ? '#ffd34d' : '#fff'; c.textAlign = 'left';
        c.fillText(r.rank, 20, y);
        c.fillStyle = l.color; c.beginPath(); c.arc(38, y, 4, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#fff'; c.fillText(ellipsize(c, l.name, 72), 47, y);
        c.textAlign = 'right'; c.fillStyle = 'rgba(255,255,255,.8)';
        c.fillText(r.right, w + 2, y);
      });
      if (air > 0) {
        c.font = `700 ${fsz}px Nunito, sans-serif`; c.textAlign = 'left'; c.fillStyle = 'rgba(255,255,255,.6)';
        c.fillText(`🪂 ${air} en el aire…`, 20, 23 + (rows.length + 1) * rh);
      }
      c.restore();
    }

    /** El relator, abajo, con texto que se va escribiendo. */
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
      c.fillStyle = 'rgba(16,8,40,.78)'; rrect(c, x, y, w, h, h / 2); c.fill();
      c.fillStyle = '#ffd34d'; c.fillText('🎙️', x + 12, y + h / 2 + 1);
      c.fillStyle = '#fff'; c.fillText(ellipsize(c, shown, w - 50), x + 12 + fsz * 1.6, y + h / 2 + 1);
      c.restore();
    }

    drawSlowmo(c) {
      const a = clamp((0.8 - this.tscale) * 3, 0, 1);
      c.save(); c.globalAlpha = a;
      // bordes oscuros de cine
      const g = c.createRadialGradient(this.W / 2, this.H / 2, Math.min(this.W, this.H) * 0.35, this.W / 2, this.H / 2, Math.max(this.W, this.H) * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,4,30,.45)');
      c.fillStyle = g; c.fillRect(0, 0, this.W, this.H);
      c.font = '800 12px Nunito, sans-serif'; c.textAlign = 'right'; c.textBaseline = 'top';
      c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText('● CÁMARA LENTA', this.W - 14, 14);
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

  window.Selector.paraSim = { makeJump, altAt, phaseAt, xAt, current: () => inst };
})();
