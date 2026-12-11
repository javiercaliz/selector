/* Minijuego: Carrera de vallas.
   Personitas corren por andariveles con vallas; algunas tropiezan, se caen, se levantan…
   y otras quedan en el camino. Quien cruza primero la meta presenta.
   Justicia: el ganador se sortea ANTES de largar (azar criptográfico, uniforme). Después se
   generan guiones de carrera al azar para todos y se usa uno en el que ese ganador llega primero. */
(() => {
  'use strict';
  const { Store, Sound, Confetti, Games, util } = window.Selector;

  /* ---------- Guion de la carrera (en unidades de distancia, 0 → META) ---------- */
  const META = 2600;
  const VALLAS = Array.from({ length: 18 }, (_, k) => 200 + k * 134);
  const VIEW = 650;            // cuánta pista entra en pantalla: la cámara acompaña a los de adelante
  const SALTO = 56;            // distancia que cubre un salto (28 antes y 28 después de la valla)
  const COUNTDOWN = 2.4;       // segundos de "3, 2, 1"

  const rnd = (a, b) => a + Math.random() * (b - a);

  /** Genera la carrera de una persona como una lista de tramos {type, t0, t1, x0, x1}. */
  function makeScript() {
    const t = rnd(0.08, 0.35);
    return runFrom([{ type: 'ready', t0: 0, t1: t, x0: 0, x1: 0 }], [], t, 0, rnd(100, 122), 0);
  }

  /** Sigue la carrera desde (t, x), empezando por la valla `k0`, y arma el guion completo. */
  function runFrom(segs, knocks, t, x, base, k0) {
    let out = false;
    for (let k = k0; k <= VALLAS.length; k++) {
      const target = k < VALLAS.length ? VALLAS[k] - SALTO / 2 : META;
      const v = base * rnd(0.88, 1.12);
      const d = (target - x) / v;
      segs.push({ type: 'run', t0: t, t1: t + d, x0: x, x1: target });
      t += d; x = target;
      if (k === VALLAS.length) break;

      const r = Math.random();
      if (r < 0.8) {                               // salta limpio
        const d2 = SALTO / v;
        segs.push({ type: 'jump', t0: t, t1: t + d2, x0: x, x1: x + SALTO });
        t += d2; x += SALTO;
      } else if (r < 0.92) {                       // la toca, tropieza y la tira
        const d2 = SALTO / (v * 0.55);
        knocks.push({ k, t: t + d2 * 0.4 });
        segs.push({ type: 'stumble', t0: t, t1: t + d2, x0: x, x1: x + SALTO });
        t += d2; x += SALTO;
      } else {                                     // se cae
        knocks.push({ k, t: t + 0.12 });
        segs.push({ type: 'fall', t0: t, t1: t + 0.38, x0: x, x1: x + 40 });
        t += 0.38; x += 40;
        if (Math.random() < 0.15) {                // …y queda en el camino
          segs.push({ type: 'out', t0: t, t1: Infinity, x0: x, x1: x });
          out = true;
          break;
        }
        const down = rnd(0.7, 2.0);
        segs.push({ type: 'down', t0: t, t1: t + down, x0: x, x1: x });
        t += down;
        segs.push({ type: 'getup', t0: t, t1: t + 0.45, x0: x, x1: x });
        t += 0.45;
      }
    }
    const finish = out ? Infinity : t;
    if (!out) {
      segs.push({ type: 'cooldown', t0: t, t1: t + 0.9, x0: META, x1: META + 45 });
      segs.push({ type: 'celebrate', t0: t + 0.9, t1: Infinity, x0: META + 45, x1: META + 45 });
    }
    return { segs, finish, knocks, out, base };
  }

  /* ---------- Boleadoras ---------- */
  const TWIRL = 0.75;          // segundos revoleándolas sobre la cabeza antes de tirar
  const FLIGHT = 0.6;          // segundos de vuelo hasta las piernas del otro

  const posAt = (sc, t) => { const { seg, p } = segAt(sc, t); return { seg, d: seg.x0 + (seg.x1 - seg.x0) * p }; };

  /** Mete una interrupción (`steps`: [tipo, duración, avance]) en el tramo de carrera que pasa por `th`
      y corre en el tiempo todo lo que viene después. Devuelve la distancia donde le pasó, o null. */
  function interrupt(sc, th, steps) {
    const k = sc.segs.findIndex(s => th >= s.t0 && th < s.t1);
    const seg = sc.segs[k];
    if (!seg || seg.type !== 'run') return null;
    const xh = seg.x0 + (seg.x1 - seg.x0) * ((th - seg.t0) / (seg.t1 - seg.t0));
    const delta = steps.reduce((a, st) => a + st[1], 0);
    const adv = steps.reduce((a, st) => a + st[2], 0);
    if (xh + adv >= seg.x1 - 4) return null;
    const after = sc.segs.slice(k + 1).map(s => ({ ...s, t0: s.t0 + delta, t1: s.t1 + delta }));
    const mid = [];
    let t = th, x = xh;
    for (const [type, dur, dx] of steps) { mid.push({ type, t0: t, t1: t + dur, x0: x, x1: x + dx }); t += dur; x += dx; }
    sc.segs = [
      ...sc.segs.slice(0, k),
      { type: 'run', t0: seg.t0, t1: th, x0: seg.x0, x1: xh },
      ...mid,
      { type: 'run', t0: t, t1: seg.t1 + delta, x0: x, x1: seg.x1 },
      ...after,
    ];
    sc.knocks = sc.knocks.map(q => q.t > th ? { ...q, t: q.t + delta } : q);
    sc.finish += delta;
    return xh;
  }
  const tieUp = (sc, th) => interrupt(sc, th, [['bolafall', 0.4, 14], ['tied', rnd(1.4, 2.6), 0], ['getup', 0.45, 0]]) != null;

  const DOWN_TYPES = ['fall', 'down', 'out', 'getup', 'bolafall', 'tied', 'blast', 'burnt', 'portal'];
  /** Dónde va a estar la cámara en `t` (igual que updateCamera: sigue al primero y nunca vuelve atrás). */
  function camAt(scripts, t) {
    const f = u => Math.min(leadAt(scripts, u) - VIEW * 0.72, META - VIEW);
    const c = scripts._cam || (scripts._cam = [Math.max(0, f(0))]);   // c[i] = cámara hasta i·0.2 s (se borra al cambiar un guion)
    const need = Math.max(0, Math.floor(t / 0.2));
    for (let i = c.length; i <= need; i++) c.push(Math.max(c[i - 1], f(i * 0.2)));
    return Math.max(c[need], f(t));
  }
  const leadAt = (scripts, t) => { let lead = 0; for (const s of scripts) { const q = posAt(s, t); if (!DOWN_TYPES.includes(q.seg.type)) lead = Math.max(lead, q.d); } return lead; };

  /* ---------- Taxi ---------- */
  const HAIL = 1.1;            // segundos con la mano levantada mientras llega el taxi
  const HOP = 0.45;            // segundos para bajarse

  /** El que va muy atrás para un taxi en `th`, viaja hasta `aim(llegada)` y sigue corriendo desde ahí.
      `aim` dice a qué distancia bajarse según el momento en que el taxi llega. */
  function taxiRide(sc, th, aim) {
    const k = sc.segs.findIndex(s => th >= s.t0 && th < s.t1);
    const seg = sc.segs[k];
    if (!seg || (seg.type !== 'run' && seg.type !== 'out')) return null;
    const segs = sc.segs.slice(0, k);
    let t = th, xh;
    if (seg.type === 'run') {
      xh = seg.x0 + (seg.x1 - seg.x0) * ((th - seg.t0) / (seg.t1 - seg.t0));
      segs.push({ ...seg, t1: th, x1: xh });
    } else {                                       // estaba tirado en el camino: se levanta y para un taxi
      xh = seg.x0;
      segs.push({ type: 'down', t0: seg.t0, t1: th, x0: xh, x1: xh });
      segs.push({ type: 'getup', t0: t, t1: t + 0.45, x0: xh, x1: xh });
      t += 0.45;
    }
    const r0 = t + HAIL, speed = rnd(400, 480);
    let xl = aim(r0);                              // el primero sigue avanzando mientras viaja: se ajusta
    for (let it = 0; it < 5; it++) xl = aim(r0 + Math.max(0, xl - xh) / speed);
    const j = VALLAS.findIndex(v => xl > v - SALTO / 2 - 6 && xl < v + SALTO / 2 + 6);
    if (j >= 0) xl = VALLAS[j] - SALTO / 2 - 6;    // que no lo deje arriba de una valla
    if (xl - xh < 134 || xl > META - 120) return null;
    let kn = VALLAS.findIndex(v => v - SALTO / 2 >= xl);
    if (kn === -1) kn = VALLAS.length;
    const ride = (xl - xh) / speed;
    segs.push({ type: 'hail', t0: t, t1: r0, x0: xh, x1: xh });
    segs.push({ type: 'taxi', t0: r0, t1: r0 + ride, x0: xh, x1: xl });
    segs.push({ type: 'hopout', t0: r0 + ride, t1: r0 + ride + HOP, x0: xl, x1: xl });
    const knocks = sc.knocks.filter(q => q.t < th);
    VALLAS.forEach((v, kk) => { if (v > xh && v < xl) knocks.push({ k: kk, t: r0 + ride * (v - xh) / (xl - xh) }); });
    Object.assign(sc, runFrom(segs, knocks, r0 + ride + HOP, xl, sc.base, kn));
    return { th, t: t, r0, r1: r0 + ride, xh, xl };
  }

  /* ---------- Convivencia entre eventos ----------
     Cada evento: [desde, hasta] lo que se ve, y `hit` = cuándo cambia el guion de la víctima. */
  const EV = {
    bolas:   { win: e => [e.tb - TWIRL, e.th + 1.4], hit: e => e.th },
    portals: { win: e => [e.ts - AIM, e.th + 0.9], hit: e => e.th },
    meteors: { win: e => [e.tm - WARN, e.tm + 1.3], hit: e => e.tm },
    pigeons: { win: e => [e.th - LAND, e.t1 + 1.2], hit: e => e.th },
    taxis:   { win: e => [e.t, e.r1 + HOP + 1.6], hit: e => e.th },
  };
  const allEvents = scripts => Object.keys(EV).flatMap(k => (scripts[k] || []).map(e => ({ k, e, w: EV[k].win(e), hit: EV[k].hit(e) })));
  /** ¿Se puede reescribir la carrera de `r` desde `th`? No si está por tirar algo o si algo ya le viene encima. */
  function blocked(scripts, r, th) {
    return allEvents(scripts).some(({ e, w, hit }) =>
      (e.from === r && w[1] > th - 0.3) || (e.to === r && w[0] < th + 0.3 && hit >= th - 0.3));
  }
  /** Saca los eventos que le iban a pasar a `r` después de `th` (su guion se reescribe desde ahí). */
  function dropAfter(scripts, r, th) {
    for (const k of Object.keys(EV)) if (scripts[k]) scripts[k] = scripts[k].filter(e => !(e.to === r && EV[k].hit(e) >= th));
  }
  const busyNear = (scripts, t, gap) => allEvents(scripts).some(({ w }) => t > w[0] - gap && t < w[1] + gap);

  /** Si el último queda 4 vallas detrás del primero, para un taxi. Una vez por carrera. */
  function addTaxi(scripts) {
    if (scripts.length < 2) return [];
    const finishes = scripts.map(s => s.finish).filter(isFinite);
    const end = (finishes.length ? Math.min(...finishes) : 25) - 2;
    for (let th = 3; th < end; th += 0.2) {
      const order = scripts.map((sc, i) => [posAt(sc, th), i]).filter(([q]) => q.d < META).sort((a, b) => a[0].d - b[0].d);
      if (order.length < 2) break;
      const [[last, to]] = order;
      if (order[order.length - 1][0].d - last.d < 4 * 134) continue;
      if (last.seg.type !== 'run' && last.seg.type !== 'out') continue;
      if (blocked(scripts, to, th)) continue;
      // lo deja una valla detrás del que va primero en el momento en que se baja
      const aim = u => Math.max(...scripts.map((sc, i) => i === to ? 0 : Math.min(META, posAt(sc, u).d))) - 134;
      const ev = taxiRide(scripts[to], th, aim);
      if (!ev) continue;
      dropAfter(scripts, to, th);
      return [{ to, ...ev }];
    }
    return [];
  }

  /* ---------- Paloma ---------- */
  const LAND = 0.9;            // segundos que tarda en bajar de la tribuna a la cabeza

  /** Una paloma se le para en la cabeza al que va ganando: corre en zigzag, más lento, tratando de sacársela. */
  function addPigeon(scripts) {
    const n = scripts.length;
    if (n < 2 || Math.random() >= 0.5) return [];   // una de cada dos carreras
    const finishes = scripts.map(s => s.finish).filter(isFinite);
    const end = (finishes.length ? Math.min(...finishes) : 20) - 4.5;
    for (let tries = 0; tries < 80; tries++) {
      const th = rnd(3.5, end);
      if (tries < 50 && busyNear(scripts, th, 0.6)) continue;   // si se puede, que no se pise con otra cosa
      const pos = scripts.map(s => posAt(s, th));
      let to = -1;                                   // el que va adelante
      pos.forEach((q, i) => { if (!DOWN_TYPES.includes(q.seg.type) && q.d < META && (to < 0 || q.d > pos[to].d)) to = i; });
      if (to < 0 || pos[to].seg.type !== 'run' || posAt(scripts[to], th - LAND).seg.type !== 'run' || blocked(scripts, to, th - LAND)) continue;
      const sc = scripts[to], dur = rnd(2.2, 3), xh = pos[to].d;
      let xl = xh + dur * sc.base * 0.5;
      let kn = VALLAS.findIndex(v => v - SALTO / 2 >= xl);
      if (kn === -1) kn = VALLAS.length;
      if (kn > 0 && xl < VALLAS[kn - 1] + SALTO / 2 + 6) xl = VALLAS[kn - 1] + SALTO / 2 + 6;
      if (kn < VALLAS.length && xl > VALLAS[kn] - SALTO / 2 - 6) continue;
      if (xl > META - 150) continue;
      const k = sc.segs.findIndex(s => th >= s.t0 && th < s.t1), seg = sc.segs[k];
      const t1 = th + (xl - xh) / (sc.base * 0.5);
      const segs = [...sc.segs.slice(0, k), { ...seg, t1: th, x1: xh }, { type: 'pigeon', t0: th, t1, x0: xh, x1: xl }];
      const knocks = sc.knocks.filter(q => q.t < th);   // con la paloma encima se lleva puestas las vallas
      VALLAS.forEach((v, kk) => { if (v > xh && v < xl) knocks.push({ k: kk, t: th + (t1 - th) * (v - xh) / (xl - xh) }); });
      Object.assign(sc, runFrom(segs, knocks, t1, xl, sc.base, kn));
      dropAfter(scripts, to, th);
      return [{ to, th, t1 }];
    }
    return [];
  }

  /** Paloma de perfil parada en (x, y) = sus patas; `face` 1 mira a la derecha, -1 a la izquierda. */
  function drawPigeon(c, x, y, z, o) {
    const f = o.face || 1, flap = o.flap || 0;
    c.save();
    c.translate(x, y); c.scale(f, 1);
    c.lineCap = 'round';
    if (!o.flying) {                                   // patitas
      c.strokeStyle = '#e07a8a'; c.lineWidth = Math.max(1, z * 0.08);
      c.beginPath(); c.moveTo(-z * 0.08, -z * 0.25); c.lineTo(-z * 0.1, 0); c.moveTo(z * 0.1, -z * 0.25); c.lineTo(z * 0.12, 0); c.stroke();
    }
    c.fillStyle = '#6f7686';                           // cola
    c.beginPath(); c.moveTo(-z * 0.35, -z * 0.45); c.lineTo(-z * 0.85, -z * 0.35); c.lineTo(-z * 0.8, -z * 0.55); c.closePath(); c.fill();
    c.fillStyle = '#a3a9b8';                           // cuerpo
    c.beginPath(); c.ellipse(0, -z * 0.5, z * 0.5, z * 0.3, -0.15, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#6aa38a';                           // cuello tornasolado
    c.beginPath(); c.ellipse(z * 0.32, -z * 0.68, z * 0.17, z * 0.2, 0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#8a7fb5';
    c.beginPath(); c.ellipse(z * 0.3, -z * 0.58, z * 0.12, z * 0.1, 0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#9097a6';                           // cabeza
    c.beginPath(); c.arc(z * 0.42, -z * 0.88, z * 0.17, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#f0a23a';                           // pico
    c.beginPath(); c.moveTo(z * 0.56, -z * 0.9); c.lineTo(z * 0.72, -z * 0.84); c.lineTo(z * 0.56, -z * 0.8); c.fill();
    c.fillStyle = '#ff7a2e'; c.beginPath(); c.arc(z * 0.46, -z * 0.92, z * 0.05, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#111'; c.beginPath(); c.arc(z * 0.47, -z * 0.92, z * 0.025, 0, Math.PI * 2); c.fill();
    c.save();                                          // ala
    c.translate(-z * 0.05, -z * 0.58); c.rotate(-0.2 - flap * 1.3);
    c.fillStyle = '#7e8596';
    c.beginPath(); c.ellipse(-z * 0.15, 0, z * 0.38, z * 0.15, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#4c5260'; c.fillRect(-z * 0.45, -z * 0.03, z * 0.18, z * 0.06);
    c.restore();
    c.restore();
  }

  /* ---------- Meteorito ---------- */
  const WARN = 1.1;            // segundos de sombra creciendo antes del impacto

  /** Muy de vez en cuando cae un meteorito justo sobre alguien: sale volando y queda chamuscado. */
  function addMeteor(scripts) {
    const n = scripts.length;
    if (!n || Math.random() >= 0.3) return [];
    const finishes = scripts.map(s => s.finish).filter(isFinite);
    const end = (finishes.length ? Math.min(...finishes) : 20) - 3;
    for (let tries = 0; tries < 30; tries++) {
      const to = util.rand(n), tm = rnd(4, end);
      if (busyNear(scripts, tm, 0.4)) continue;
      if (allEvents(scripts).some(({ e }) => e.from === to || e.to === to)) continue;   // no le arruina la jugada a nadie
      const c = posAt(scripts[to], tm), w = posAt(scripts[to], tm - WARN);
      if (c.seg.type !== 'run' || w.seg.type !== 'run') continue;
      if (c.d < camAt(scripts, tm + 0.5) + 50) continue;
      const lie = rnd(1.6, 2.8);
      const x = interrupt(scripts[to], tm, [['blast', 0.85, 46], ['burnt', lie, 0], ['getup', 0.5, 0]]);
      if (x == null) continue;
      return [{ to, tm, x, until: tm + 0.85 + lie + 0.5 }];
    }
    return [];
  }

  /** De vez en cuando alguien saca unas boleadoras y se las tira a otro que va cerca. */
  function addBolas(scripts) {
    const n = scripts.length;
    const events = [];
    if (n < 2) return events;
    const want = Math.random() < 0.75 ? (n >= 6 && Math.random() < 0.4 ? 2 : 1) : 0;
    const finishes = scripts.map(s => s.finish).filter(isFinite);
    const end = (finishes.length ? Math.min(...finishes) : 20) - 3.5;
    for (let tries = 0; tries < 120 && events.length < want; tries++) {
      const from = util.rand(n), to = util.rand(n);
      if (from === to || scripts[to].hitBy != null || events.some(e => e.from === from || e.from === to)) continue;
      const tb = rnd(3, end);                      // momento en que suelta las boleadoras
      const th = tb + FLIGHT;
      if (events.some(e => Math.abs(e.tb - tb) < 2.5)) continue;
      const a = posAt(scripts[from], tb - TWIRL), b = posAt(scripts[from], tb), c = posAt(scripts[to], th);
      if (a.seg.type !== 'run' || b.seg.type !== 'run' || c.seg.type !== 'run') continue;
      if (c.d - b.d < 30 || c.d - b.d > 260) continue;   // siempre hacia adelante, a alguien que va cerca
      if (Math.min(b.d, c.d) < camAt(scripts, th) + 40) continue;   // y que no queden fuera de la cámara
      if (!tieUp(scripts[to], th)) continue;
      scripts._cam = null;
      scripts[to].hitBy = from;
      events.push({ from, to, tb, th });
    }
    return events;
  }

  /* ---------- Arma de portales ---------- */
  const AIM = 0.6;             // segundos apuntando
  const SHOT = 0.45;           // segundos que tarda el disparo en llegar
  const WARP = 0.35;           // segundos "adentro" del portal
  const BACK = 2 * 134;        // retrocede dos vallas

  /** Alguien saca un arma de portales y le dispara a uno que va adelante: entra a un portal naranja
      y sale por uno azul dos vallas más atrás. */
  function addPortal(scripts) {
    const n = scripts.length;
    if (n < 2) return [];                           // en todas las carreras
    const finishes = scripts.map(s => s.finish).filter(isFinite);
    const end = (finishes.length ? Math.min(...finishes) : 20) - 3;
    for (let tries = 0; tries < 300; tries++) {
      const from = util.rand(n), to = util.rand(n);
      if (from === to) continue;
      // al principio lo más prolijo posible; si no aparece, se afloja
      if (tries < 150 && allEvents(scripts).some(({ e }) => [from, to].includes(e.from) || [from, to].includes(e.to))) continue;
      if (allEvents(scripts).some(({ e }) => e.to === to || e.from === from || e.from === to)) continue;
      const ts = rnd(3.5, end), th = ts + SHOT;
      if (tries < 100 && busyNear(scripts, ts, 0.8)) continue;
      const a = posAt(scripts[from], ts - AIM), b = posAt(scripts[from], ts), c = posAt(scripts[to], th);
      if (a.seg.type !== 'run' || b.seg.type !== 'run' || c.seg.type !== 'run') continue;
      if (c.d - b.d < 40 || c.d - b.d > 300) continue;           // hacia adelante, a alguien cerca
      // dónde sale: dos vallas atrás, fuera de la zona de salto
      let xb = c.d - BACK;
      const j = VALLAS.findIndex(v => xb > v - SALTO / 2 - 6 && xb < v + SALTO / 2 + 6);
      if (j >= 0) xb = VALLAS[j] - SALTO / 2 - 6;
      if (xb < 10) continue;
      const cam = camAt(scripts, th + WARP + 0.3);
      if (xb < cam + 30 || b.d < camAt(scripts, ts) + 30) continue;  // que se vean el tirador y la salida
      const sc = scripts[to];
      const k = sc.segs.findIndex(s2 => th >= s2.t0 && th < s2.t1), seg = sc.segs[k];
      const segs = [...sc.segs.slice(0, k), { ...seg, t1: th, x1: c.d }, { type: 'portal', t0: th, t1: th + WARP, x0: c.d, x1: xb }];
      let kn = VALLAS.findIndex(v => v - SALTO / 2 >= xb);
      if (kn === -1) kn = VALLAS.length;
      Object.assign(sc, runFrom(segs, sc.knocks.filter(q => q.t < th), th + WARP, xb, sc.base, kn));
      return [{ from, to, ts, th, xh: c.d, xb }];
    }
    return [];
  }

  /** Portal ovalado parado sobre el piso. `k` 0→1 lo abre. */
  function drawPortal(c, x, ground, s, color, k, time) {
    if (k <= 0) return;
    const rx = s * 0.2 * k, ry = s * 0.52 * k, cy = ground - s * 0.5;
    c.save();
    c.shadowColor = color; c.shadowBlur = s * 0.35;
    const g = c.createRadialGradient(x, cy, 0, x, cy, ry);
    g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.45, color); g.addColorStop(1, 'rgba(0,0,0,.2)');
    c.fillStyle = g;
    c.beginPath(); c.ellipse(x, cy, rx, ry, 0, 0, Math.PI * 2); c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = color; c.lineWidth = Math.max(2, s * 0.06);
    c.beginPath(); c.ellipse(x, cy, rx, ry, 0, 0, Math.PI * 2); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.8)';
    for (let i = 0; i < 6; i++) {
      const a = time * 6 + i * 1.047;
      c.beginPath(); c.arc(x + Math.cos(a) * rx * 1.15, cy + Math.sin(a) * ry * 1.08, Math.max(1, s * 0.025), 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  /** Arma de portales en la mano (x, y), apuntando hacia adelante. */
  function drawPortalGun(c, x, y, s, time) {
    const L = s * 0.26, H = s * 0.1;
    c.save();
    c.translate(x, y);
    c.fillStyle = '#f2f2f5';
    c.beginPath(); c.roundRect ? c.roundRect(-L * 0.25, -H / 2, L, H, H * 0.5) : c.rect(-L * 0.25, -H / 2, L, H); c.fill();
    c.fillStyle = '#2a2a33'; c.fillRect(L * 0.65, -H * 0.35, L * 0.18, H * 0.7);
    c.fillStyle = '#2a2a33'; c.fillRect(-L * 0.05, H * 0.3, H * 0.45, H * 0.8);
    c.shadowColor = '#ff9a1f'; c.shadowBlur = s * 0.2;
    c.fillStyle = `rgba(255,154,31,${0.7 + 0.3 * Math.sin(time * 20)})`;
    c.beginPath(); c.arc(L * 0.88, 0, H * 0.32, 0, Math.PI * 2); c.fill();
    c.restore();
  }

  /** Arma la carrera de todos de modo que `winnerIdx` llegue primero (con final reñido si se puede). */
  function makeRace(n, winnerIdx) {
    let best = null, bestScore = Infinity, accepted = 0;
    for (let tries = 0; tries < 6000 && accepted < 12 && bestScore > 0.04; tries++) {
      const scripts = Array.from({ length: n }, makeScript);
      scripts.bolas = addBolas(scripts);
      scripts.portals = addPortal(scripts); scripts._cam = null;
      if (n >= 2 && !scripts.portals.length) continue;   // portal en todas las carreras
      scripts.meteors = addMeteor(scripts); scripts._cam = null;
      scripts.pigeons = addPigeon(scripts); scripts._cam = null;
      scripts.taxis = addTaxi(scripts);
      if (n >= 2 && !scripts.portals.length) continue;   // (por si otro evento lo tuvo que sacar)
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
      const margin = second - w.finish;                // ideal: ~0.3 s de diferencia
      const score = n === 1 ? 0 : Math.abs(margin - 0.3);
      if (score < bestScore) { best = scripts; bestScore = score; }
    }
    if (!best) {                                       // salvaguarda (prácticamente imposible)
      best = Array.from({ length: n }, makeScript);
      best.bolas = []; best.portals = []; best.meteors = []; best.taxis = []; best.pigeons = [];
      const order = best.map((s, i) => [s.finish, i]).sort((a, b) => a[0] - b[0]);
      [best[winnerIdx], best[order[0][1]]] = [best[order[0][1]], best[winnerIdx]];
    }
    return best;
  }

  function segAt(script, t) {
    const s = script.segs;
    for (let i = 0; i < s.length; i++) if (t < s[i].t1) return { seg: s[i], i, p: Math.max(0, Math.min(1, (t - s[i].t0) / (s[i].t1 - s[i].t0))) };
    const last = s[s.length - 1];
    return { seg: last, i: s.length - 1, p: 1 };
  }

  /* ---------- Personita ---------- */
  const SKINS = ['#f6d3b3', '#e8b68f', '#c98e62', '#a8693f', '#7a4a2a', '#f1c6a4'];
  const HAIRS = ['#2b1a12', '#4a2c17', '#8a5a2b', '#d9a441', '#1b1b1b', '#b5462e', '#6b6b6b'];

  function hash(str) { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

  /** Ángulos de extremidades medidos desde "hacia abajo"; positivo = hacia adelante (derecha). */
  function poseFor(type, phase, time) {
    switch (type) {
      case 'ready':
        return { lean: 0.55, legs: [[0.75, -0.35], [-0.15, -0.9]], arms: [[-0.35, 0.1], [0.3, 0.6]] };
      case 'jump':
        return { lean: 0.35, legs: [[1.45, 1.5], [-0.65, -1.9]], arms: [[1.5, 1.7], [-0.8, -0.3]] };
      case 'celebrate': {
        const w = Math.sin(time * 9) * 0.25;
        return { lean: 0, legs: [[0.12, 0.05], [-0.12, -0.05]], arms: [[2.6 + w, 2.9 + w], [-2.6 - w, -2.9 - w]] };
      }
      case 'pigeon': {                             // corre como puede, manoteando arriba de la cabeza
        const leg = ph => { const a = 0.6 * Math.sin(ph); return [a, a - 0.2 - 0.7 * Math.max(0, -Math.cos(ph))]; };
        const w = Math.sin(time * 16) * 0.45;
        return { lean: 0.05 + Math.sin(time * 5) * 0.12, legs: [leg(phase), leg(phase + Math.PI)], arms: [[2.5 + w, 3.4 + w], [-2.3 + w, -3.1 + w]] };
      }
      case 'hail': {                               // parado, con la mano bien arriba haciendo seña
        const w = Math.sin(time * 12) * 0.25;
        return { lean: 0, legs: [[0.1, 0.05], [-0.1, -0.05]], arms: [[2.85 + w, 3.05 + w], [-0.3, -0.1]] };
      }
      case 'hopout':
        return { lean: 0.05, legs: [[0.25, 0.1], [-0.2, -0.3]], arms: [[0.5, 0.9], [-0.5, -0.2]] };
      case 'blast':                                // brazos y piernas abiertos, volando
        return { lean: 0, legs: [[0.7, 0.9], [-0.7, -0.9]], arms: [[2.2, 2.5], [-2.2, -2.5]] };
      case 'bolafall': case 'tied': {             // piernas atadas, juntitas; los brazos se sacuden
        const w = Math.sin(time * 14) * 0.5;
        return { lean: 0.1, legs: [[0.04, 0.02], [-0.04, -0.02]], arms: [[1.6 + w, 2.2 + w], [0.6 - w, 1.2 - w]] };
      }
      case 'down': case 'out': case 'fall': case 'getup': case 'burnt':
        return { lean: 0, legs: [[0.15, 0.1], [-0.1, -0.35]], arms: [[1.2, 1.6], [-0.5, 0.2]] };
      default: { // run, stumble, cooldown
        const leg = ph => { const a = 0.8 * Math.sin(ph); return [a, a - 0.25 - 0.9 * Math.max(0, -Math.cos(ph))]; };
        const arm = ph => { const a = -0.8 * Math.sin(ph); return [a, a + 1.5]; };
        return { lean: type === 'cooldown' ? 0.08 : 0.2, legs: [leg(phase), leg(phase + Math.PI)], arms: [arm(phase), arm(phase + Math.PI)] };
      }
    }
  }

  function drawRunner(c, x, groundY, s, o) {
    if (o.burnt) o = { ...o, skin: '#3a2a22', hair: '#111111', color: shade(o.color, -0.65) };
    const lw = Math.max(1.6, s * 0.08);
    const P = poseFor(o.type, o.phase, o.time);
    c.save();
    c.globalAlpha = o.alpha ?? 1;

    // sombra
    const lying = !o.air && Math.abs(o.tilt) > 0.3;
    c.fillStyle = 'rgba(0,0,0,.25)';
    c.beginPath();
    c.ellipse(x + (lying ? s * 0.4 * Math.sin(o.tilt) : 0), groundY, s * (lying ? 0.45 : 0.2) * (1 - Math.min(0.5, o.lift / s)), s * 0.05, 0, 0, Math.PI * 2);
    c.fill();

    // posición de las piezas, con la cadera en (0,0)
    const L1 = s * 0.22, L2 = s * 0.22, A1 = s * 0.15, A2 = s * 0.14;
    const end = (ox, oy, a, l) => [ox + Math.sin(a) * l, oy + Math.cos(a) * l];
    const legPts = P.legs.map(([a, b]) => { const k = end(0, 0, a, L1); return [k, end(k[0], k[1], b, L2)]; });
    const lowest = Math.max(...legPts.map(([k, f]) => Math.max(k[1], f[1])));

    if (lying) { c.translate(x, groundY - lw * 1.1); c.rotate(o.tilt); c.translate(0, -lowest); }
    else { c.translate(x, groundY - o.lift - lowest); if (o.tilt) c.rotate(o.tilt); }

    const sh = [Math.sin(P.lean) * s * 0.3, -Math.cos(P.lean) * s * 0.3];
    const head = [sh[0] + Math.sin(P.lean) * s * 0.17, sh[1] - Math.cos(P.lean) * s * 0.17];
    c.lineCap = 'round'; c.lineJoin = 'round';

    const line = (pts, color, w) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) c.lineTo(p[0], p[1]); c.stroke(); };
    if (o.twirl != null) P.arms[0] = [2.75, 2.95];  // brazo arriba revoleando las boleadoras
    if (o.gun) P.arms[0] = [1.5, 1.6];              // brazo estirado apuntando con el arma de portales
    const armPts = P.arms.map(([a, b]) => { const e = end(sh[0], sh[1], a, A1); return [sh, e, end(e[0], e[1], b, A2)]; });

    // pierna y brazo de atrás (más oscuros)
    line([[0, 0], ...legPts[1]], shade(o.skin, -0.25), lw);
    line(armPts[1], shade(o.skin, -0.25), lw * 0.9);
    // torso (remera) y short
    line([[0, 0], sh], o.color, lw * 2.1);
    c.fillStyle = '#2a2140';
    c.beginPath(); c.arc(0, 0, lw * 1.05, 0, Math.PI * 2); c.fill();
    // pierna de adelante
    line([[0, 0], ...legPts[0]], o.skin, lw);
    // cabeza
    const hr = s * 0.11;
    c.fillStyle = o.skin;
    c.beginPath(); c.arc(head[0], head[1], hr, 0, Math.PI * 2); c.fill();
    c.fillStyle = o.hair;
    c.beginPath(); c.arc(head[0] - hr * 0.15, head[1] - hr * 0.15, hr * 0.95, Math.PI * 0.95, Math.PI * 2.05); c.fill();
    c.fillStyle = '#1a1020';
    c.beginPath(); c.arc(head[0] + hr * 0.5, head[1] - hr * 0.05, Math.max(0.8, hr * 0.13), 0, Math.PI * 2); c.fill();
    // boleadoras enroscadas en las piernas
    if (o.tied) {
      c.strokeStyle = '#7a4a22'; c.lineWidth = Math.max(1, lw * 0.45);
      for (const yy of [L1 * 0.9, L1 + L2 * 0.55, L1 + L2 * 0.85]) {
        c.beginPath(); c.ellipse(0, yy, lw * 1.3, lw * 0.55, 0.25, 0, Math.PI * 2); c.stroke();
      }
      const fy = L1 + L2 * 0.85;
      for (let k = 0; k < 3; k++) {
        const bx = lw * (1.6 + k * 1.4), by = fy + lw * (k - 1) * 1.2 + Math.sin(o.time * 10 + k) * lw * 0.3;
        c.beginPath(); c.moveTo(lw * 0.8, fy); c.lineTo(bx, by); c.stroke();
        bolaBall(c, bx, by, Math.max(1.8, s * 0.045));
      }
    }
    // brazo de adelante
    line(armPts[0], o.skin, lw * 0.9);
    // boleadoras girando sobre la cabeza
    if (o.splat) {                                     // recuerdo de la paloma
      c.fillStyle = '#f4f4ee';
      c.beginPath(); c.arc(head[0] - hr * 0.1, head[1] - hr * 0.85, hr * 0.32, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(head[0] + hr * 0.25, head[1] - hr * 0.75, hr * 0.18, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.ellipse(head[0] - hr * 0.35, head[1] - hr * 0.45, hr * 0.1, hr * 0.25, 0.3, 0, Math.PI * 2); c.fill();
    }
    if (o.pigeon) drawPigeon(c, head[0] - hr * 0.1, head[1] - hr * 0.8, s * 0.3, { face: Math.sin(o.time * 1.7) > 0 ? 1 : -1, flap: Math.max(0, Math.sin(o.time * 22)) * (Math.sin(o.time * 3) > 0.2 ? 1 : 0.15) });
    if (o.gun) drawPortalGun(c, armPts[0][2][0], armPts[0][2][1], s, o.time);
    if (o.twirl != null) drawBolas(c, armPts[0][2][0], armPts[0][2][1], s * 0.24, o.twirl, 0.35, Math.max(1.8, s * 0.05), 'hand');
    c.restore();

    // humito de chamuscado
    if (o.burnt) {
      for (let i = 0; i < 4; i++) {
        const k = (o.time * 0.9 + i / 4) % 1;
        c.fillStyle = `rgba(90,90,100,${0.45 * (1 - k)})`;
        c.beginPath(); c.arc(x + s * (0.2 + 0.25 * Math.sin(i * 2.3 + o.time)), groundY - s * (0.25 + k * 0.9) - o.lift, s * (0.07 + k * 0.12), 0, Math.PI * 2); c.fill();
      }
    }
    // estrellitas de mareo
    if (o.type === 'down' || o.type === 'out' || o.type === 'burnt') {
      const hx = x + s * 0.8, hy = groundY - s * 0.2;
      for (let i = 0; i < 3; i++) {
        const a = o.time * 4 + i * 2.1;
        star(c, hx + Math.cos(a) * s * 0.2, hy - s * 0.12 + Math.sin(a) * s * 0.06, Math.max(2, s * 0.06), '#ffd34d');
      }
    }
  }

  /** Taxi amarillo de perfil, mirando a la derecha. */
  function drawTaxi(c, x, ground, s, o) {
    const L = s * 1.55, wr = s * 0.13, bodyH = s * 0.3, cabH = s * 0.24;
    const yb = ground - wr * 0.9;                                   // parte de abajo de la carrocería
    c.save();
    c.fillStyle = 'rgba(0,0,0,.25)';
    c.beginPath(); c.ellipse(x, ground, L * 0.55, s * 0.05, 0, 0, Math.PI * 2); c.fill();
    // cabina
    c.fillStyle = '#f5b800';
    c.beginPath();
    c.moveTo(x - L * 0.32, yb - bodyH); c.lineTo(x - L * 0.22, yb - bodyH - cabH);
    c.lineTo(x + L * 0.12, yb - bodyH - cabH); c.lineTo(x + L * 0.26, yb - bodyH); c.closePath(); c.fill();
    // ventanillas
    c.fillStyle = '#9fd8f5';
    c.beginPath();
    c.moveTo(x - L * 0.27, yb - bodyH - 1); c.lineTo(x - L * 0.2, yb - bodyH - cabH * 0.82); c.lineTo(x - L * 0.06, yb - bodyH - cabH * 0.82); c.lineTo(x - L * 0.06, yb - bodyH - 1); c.closePath(); c.fill();
    c.beginPath();
    c.moveTo(x - L * 0.02, yb - bodyH - 1); c.lineTo(x - L * 0.02, yb - bodyH - cabH * 0.82); c.lineTo(x + L * 0.1, yb - bodyH - cabH * 0.82); c.lineTo(x + L * 0.2, yb - bodyH - 1); c.closePath(); c.fill();
    // cabezas: chofer adelante y pasajero atrás
    const hr = s * 0.065;
    c.fillStyle = '#c98e62'; c.beginPath(); c.arc(x + L * 0.06, yb - bodyH - cabH * 0.42, hr, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#1b1b1b'; c.beginPath(); c.arc(x + L * 0.055, yb - bodyH - cabH * 0.5, hr * 0.95, Math.PI, Math.PI * 2); c.fill();
    if (o.passenger) {
      c.fillStyle = o.skin; c.beginPath(); c.arc(x - L * 0.13, yb - bodyH - cabH * 0.42, hr, 0, Math.PI * 2); c.fill();
      c.fillStyle = o.hair; c.beginPath(); c.arc(x - L * 0.135, yb - bodyH - cabH * 0.5, hr * 0.95, Math.PI, Math.PI * 2); c.fill();
    }
    // carrocería
    c.fillStyle = '#ffc61a';
    c.beginPath(); c.roundRect ? c.roundRect(x - L / 2, yb - bodyH, L, bodyH, bodyH * 0.35) : c.rect(x - L / 2, yb - bodyH, L, bodyH); c.fill();
    // franja a cuadros
    const sq = Math.max(2, bodyH * 0.2), sy = yb - bodyH * 0.62;
    for (let i = 0, xx = x - L * 0.42; xx < x + L * 0.42; xx += sq, i++) {
      c.fillStyle = i % 2 ? '#111' : '#fff'; c.fillRect(xx, sy, sq, sq);
      c.fillStyle = i % 2 ? '#fff' : '#111'; c.fillRect(xx, sy + sq, sq, sq);
    }
    // luces
    c.fillStyle = '#fff6c2'; c.fillRect(x + L / 2 - 3, yb - bodyH * 0.85, 3, bodyH * 0.25);
    c.fillStyle = '#ff3d3d'; c.fillRect(x - L / 2, yb - bodyH * 0.85, 3, bodyH * 0.25);
    // cartelito TAXI
    const sw = L * 0.22, sh = Math.max(6, s * 0.09), syy = yb - bodyH - cabH - sh;
    c.fillStyle = '#222'; c.fillRect(x - L * 0.05 - sw / 2, syy, sw, sh);
    c.fillStyle = '#ffd34d';
    c.font = `800 ${Math.max(6, sh * 0.8)}px Nunito, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('TAXI', x - L * 0.05, syy + sh / 2 + 0.5);
    // ruedas
    for (const wx of [x - L * 0.3, x + L * 0.3]) {
      c.fillStyle = '#1a1a1a'; c.beginPath(); c.arc(wx, ground - wr, wr, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#9a9aa8'; c.beginPath(); c.arc(wx, ground - wr, wr * 0.5, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#555'; c.lineWidth = Math.max(1, wr * 0.18);
      c.beginPath();
      for (let k = 0; k < 2; k++) { const a = o.wheel + k * Math.PI / 2; c.moveTo(wx - Math.cos(a) * wr * 0.5, ground - wr - Math.sin(a) * wr * 0.5); c.lineTo(wx + Math.cos(a) * wr * 0.5, ground - wr + Math.sin(a) * wr * 0.5); }
      c.stroke();
    }
    c.restore();
  }

  function bolaBall(c, x, y, r) {
    c.fillStyle = '#8a5a2b';
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,235,200,.55)';
    c.beginPath(); c.arc(x - r * 0.35, y - r * 0.35, r * 0.4, 0, Math.PI * 2); c.fill();
  }
  /** Tres bolas con sus tientos, girando alrededor de un nudo en (x, y). `flat` aplana la órbita (perspectiva). */
  function drawBolas(c, x, y, R, ang, flat, br, mode) {
    const cy = mode === 'hand' ? y - R * 0.25 : y;
    c.strokeStyle = '#5a3418'; c.lineWidth = Math.max(1, br * 0.45); c.lineCap = 'round';
    const pts = [0, 1, 2].map(k => { const a = ang + k * 2.094 + (k === 2 ? 0.4 : 0); const r = R * (k === 2 ? 0.7 : 1); return [x + Math.cos(a) * r, cy + Math.sin(a) * r * flat]; });
    for (const [px, py] of pts) { c.beginPath(); c.moveTo(x, y); c.lineTo(px, py); c.stroke(); }
    for (const [px, py] of pts) bolaBall(c, px, py, br);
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

  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16);
    const f = v => Math.round(Math.max(0, Math.min(255, v + v * k)));
    return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
  }
  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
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

  /* ---------- Juego ---------- */
  const TPL = `
  <div class="race">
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
        <div class="kicker">🏅 Ganó la carrera y presenta la próxima weekly</div>
        <div class="winner"></div>
        <div class="reveal-actions">
          <button class="btn btn-ghost" type="button" data-act="again">🏁 Otra carrera</button>
          <button class="btn btn-primary" type="button" data-act="done">¡Listo!</button>
        </div>
        <button class="undo" type="button" data-act="undo">No está hoy · deshacer</button>
      </div>
    </div>`;

  class Carrera {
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
      this.lanes = [];          // [{id, name, color, skin, hair}]
      this.scripts = null;
      this.t = 0; this.time = 0; this.cd = 0;
      this.winner = null; this.winnerCrossed = false;
      this.lastSeg = []; this.timers = [];
      this.crowd = [];

      this.setupLanes();
      this.resize();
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

    /* ---------- Andariveles ---------- */
    runnerFor(p) {
      const h = hash(p.id + p.name);
      return { id: p.id, name: p.name, color: p.color, skin: SKINS[h % SKINS.length], hair: HAIRS[(h >>> 8) % HAIRS.length] };
    }
    setupLanes() {
      this.lanes = shuffle(Store.pool().map(p => this.runnerFor(p)));
      this.scripts = null;
    }
    syncLanes() {
      const pool = Store.pool(), ids = new Set(pool.map(p => p.id));
      const lanes = this.lanes.filter(l => ids.has(l.id));
      for (const p of pool) if (!lanes.some(l => l.id === p.id)) lanes.splice(util.rand(lanes.length + 1), 0, this.runnerFor(p));
      this.lanes = lanes.map(l => this.runnerFor(Store.get(l.id)));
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
      this.bolasFx = new Set();
      this.t = 0; this.cd = 0; this.winnerCrossed = false; this.camD = 0;
      this.state = 'countdown';
      this.beeps = 0;
      this.updateUI();
    }

    onWinnerCross() {
      this.winnerCrossed = true;
      Sound.cheer(2.4, 0.16);
      const r = this.el.canvas.getBoundingClientRect();
      Confetti.burst(r.left + this.finishX, r.top + this.trackTop, { count: 90, power: 9, angle: Math.PI / 2, spread: 2.4, colors: [this.winner.color, '#fff', '#ffd34d'] });
      this.later(() => { this.state = 'finished'; this.updateUI(); }, 10);
      this.later(() => this.showReveal(), 1700);
    }

    showReveal() {
      this.state = 'reveal';
      this.updateUI();
      const r = this.reveal, color = this.winner.color;
      r.style.setProperty('--c', color);
      r.querySelector('.winner').textContent = this.winner.name;
      r.classList.add('show', 'opened');
      r.setAttribute('aria-hidden', 'false');
      Store.recordWin(this.winner.id, 'Carrera');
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
        ready: ['🏁  ¡Largar la carrera!', `${pool.length} corredores en la pista · ¡cuidado con las vallas!`],
        countdown: ['En sus marcas…', 'Listos…'],
        racing: ['¡Corriendo!', '¿Quién llega primero?'],
        finished: ['¡Llegó!', ''],
        reveal: ['¡Llegó!', ''],
      }[this.state];
      main.textContent = cfg[0];
      main.disabled = this.state !== 'ready';
      hint.textContent = cfg[1];
      this.el.board.classList.toggle('can-start', this.state === 'ready');
    }

    /* ---------- Medidas ---------- */
    resize() {
      const rect = this.el.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      this.dpr = Math.min(2, window.devicePixelRatio || 1);
      this.el.canvas.width = Math.round(rect.width * this.dpr);
      this.el.canvas.height = Math.round(rect.height * this.dpr);
      this.W = rect.width; this.H = rect.height;
      this.standsH = Math.max(40, Math.min(110, this.H * 0.16));
      this.trackTop = this.standsH + 8;
      this.trackBot = this.H - 14;
      this.labelW = Math.max(78, Math.min(150, this.W * 0.16));
      this.startX = this.labelW + 22;
      this.finishX = this.W - 70;
      // tribuna
      this.crowd = [];
      const rows = 4, rh = (this.standsH - 18) / rows;
      for (let r = 0; r < rows; r++) {
        for (let x = 8 + (r % 2) * 7; x < this.W - 4; x += 14) {
          this.crowd.push({ x: x + Math.random() * 4, y: 14 + r * rh + rh * 0.6, c: util.rand(9), s: SKINS[util.rand(SKINS.length)], ph: Math.random() * 6.28 });
        }
      }
      this.draw();
    }
    xFor(d) { return this.startX + (d - (this.camD || 0)) * this.pxu; }
    get pxu() { return (this.finishX - this.startX) / VIEW; }

    /** La cámara avanza con el primero que siga corriendo (nunca vuelve atrás). */
    updateCamera() {
      if (!this.scripts || this.state === 'ready' || this.state === 'countdown') { this.camD = 0; return; }
      let lead = 0;
      for (const sc of this.scripts) {
        const { seg, p } = segAt(sc, this.t);
        if (DOWN_TYPES.includes(seg.type)) continue;
        lead = Math.max(lead, seg.x0 + (seg.x1 - seg.x0) * p);
      }
      this.camD = Math.max(this.camD || 0, Math.min(lead - VIEW * 0.72, META - VIEW));
    }

    /* ---------- Bucle ---------- */
    frame(t) {
      const dt = Math.max(0, Math.min(0.05, (t - this.last) / 1000));
      this.last = t; this.time += dt;

      if (this.state === 'countdown') {
        this.cd += dt;
        const n = Math.floor(this.cd / 0.8);
        if (n >= this.beeps && this.beeps < 3) { this.beeps++; Sound.tone(660, 0.18, { type: 'square', vol: 0.06 }); }
        if (this.cd >= COUNTDOWN) { this.state = 'racing'; this.t = 0; Sound.bang(); Sound.cheer(9, 0.06); this.updateUI(); }
      } else if (this.state === 'racing' || this.state === 'finished' || this.state === 'reveal') {
        if (this.state !== 'reveal') this.cd += dt;
        this.t += dt;
        this.raceSounds();
        const wi = this.lanes.indexOf(this.winner);
        if (this.state === 'racing' && !this.winnerCrossed && wi >= 0 && this.t >= this.scripts[wi].finish) this.onWinnerCross();
      }
      this.updateCamera();
      this.draw();
    }

    raceSounds() {
      this.scripts.forEach((s, i) => {
        const { seg, i: si } = segAt(s, this.t);
        if (si === this.lastSeg[i]) return;
        this.lastSeg[i] = si;
        if (seg.type === 'fall') { Sound.clack(0.8); this.later(() => Sound.thud(), 250); }
        else if (seg.type === 'stumble') Sound.clack(0.6);
        else if (seg.type === 'jump') Sound.tone(520 + i * 7, 0.06, { type: 'triangle', vol: 0.025, slide: 780 });
      });
      for (const [k, e] of (this.scripts.portals || []).entries()) {
        if (this.t >= e.ts && !this.bolasFx.has('o' + k + 's')) { this.bolasFx.add('o' + k + 's'); Sound.tone(1500, 0.28, { type: 'sawtooth', vol: 0.05, slide: 400 }); }
        if (this.t >= e.th - 0.2 && !this.bolasFx.has('o' + k + 'o')) { this.bolasFx.add('o' + k + 'o'); Sound.tone(160, 0.45, { type: 'sine', vol: 0.14, slide: 620 }); }
        if (this.t >= e.th + WARP && !this.bolasFx.has('o' + k + 'x')) { this.bolasFx.add('o' + k + 'x'); Sound.tone(620, 0.4, { type: 'sine', vol: 0.12, slide: 150 }); Sound.cheer(1.6, 0.09); }
      }
      for (const [k, e] of (this.scripts.pigeons || []).entries()) {
        if (this.t >= e.th - LAND && !this.bolasFx.has('p' + k + 'a')) {
          this.bolasFx.add('p' + k + 'a');
          for (let j = 0; j < 6; j++) Sound.noise(0.05, { freq: 1200, q: 2, vol: 0.08, when: j * 0.12 });
        }
        if (this.t >= e.th && !this.bolasFx.has('p' + k + 'l')) {
          this.bolasFx.add('p' + k + 'l');
          Sound.tone(330, 0.16, { type: 'triangle', vol: 0.1, slide: 250 }); Sound.tone(300, 0.22, { type: 'triangle', vol: 0.1, slide: 220, when: 0.2 });
          Sound.cheer(2, 0.1);
        }
        if (this.t >= e.t1 && !this.bolasFx.has('p' + k + 'f')) {
          this.bolasFx.add('p' + k + 'f');
          for (let j = 0; j < 6; j++) Sound.noise(0.05, { freq: 1200, q: 2, vol: 0.08, when: j * 0.1 });
          Sound.tone(900, 0.08, { type: 'sine', vol: 0.08, slide: 400, when: 0.05 });   // plop
        }
      }
      for (const [k, tx] of (this.scripts.taxis || []).entries()) {
        if (this.t >= tx.t + HAIL * 0.7 && !this.bolasFx.has('x' + k + 'h')) {       // bocinazo al frenar
          this.bolasFx.add('x' + k + 'h');
          Sound.tone(440, 0.12, { type: 'square', vol: 0.06 }); Sound.tone(554, 0.12, { type: 'square', vol: 0.05 });
          Sound.tone(440, 0.2, { type: 'square', vol: 0.06, when: 0.17 }); Sound.tone(554, 0.2, { type: 'square', vol: 0.05, when: 0.17 });
        }
        if (this.t >= tx.r0 && !this.bolasFx.has('x' + k + 'r')) {
          this.bolasFx.add('x' + k + 'r');
          Sound.tone(70, tx.r1 - tx.r0 + 0.3, { type: 'sawtooth', vol: 0.05, slide: 140, attack: 0.1 });
          Sound.noise(tx.r1 - tx.r0 + 0.3, { ftype: 'lowpass', freq: 350, q: 0.6, vol: 0.18 });
        }
        if (this.t >= tx.r1 + 0.1 && !this.bolasFx.has('x' + k + 'd')) { this.bolasFx.add('x' + k + 'd'); Sound.thud(); Sound.cheer(1.4, 0.08); }
      }
      for (const [k, m] of (this.scripts.meteors || []).entries()) {
        if (this.t >= m.tm - WARN && !this.bolasFx.has('m' + k + 'w')) {
          this.bolasFx.add('m' + k + 'w');
          Sound.tone(1800, WARN, { type: 'sine', vol: 0.07, slide: 260, attack: 0.3 });
        }
        if (this.t >= m.tm && !this.bolasFx.has('m' + k + 'h')) {
          this.bolasFx.add('m' + k + 'h');
          Sound.bang(); Sound.thud(); Sound.noise(0.6, { ftype: 'lowpass', freq: 400, q: 0.5, vol: 0.4 });
          Sound.cheer(2.2, 0.14);
          const r = this.el.canvas.getBoundingClientRect(), laneH = (this.trackBot - this.trackTop) / this.lanes.length;
          Confetti.burst(r.left + this.xFor(m.x), r.top + this.trackTop + (m.to + 0.8) * laneH, { count: 40, power: 7, angle: Math.PI / 2, spread: 1.6, colors: ['#ff6b35', '#ffd34d', '#ff3d2e', '#5a4a40'] });
        }
      }
      for (const [k, e] of (this.scripts.bolas || []).entries()) {
        if (this.t >= e.tb - TWIRL && !this.bolasFx.has(k + 'w')) {
          this.bolasFx.add(k + 'w');
          for (let j = 0; j < 4; j++) Sound.noise(0.16, { ftype: 'bandpass', freq: 700 + j * 120, q: 1.2, vol: 0.12, when: j * TWIRL / 4 });
        }
        if (this.t >= e.tb && !this.bolasFx.has(k + 't')) { this.bolasFx.add(k + 't'); Sound.whoosh(); }
        if (this.t >= e.th && !this.bolasFx.has(k + 'h')) {
          this.bolasFx.add(k + 'h');
          Sound.clack(0.9); Sound.clack(0.7); this.later(() => Sound.thud(), 300); Sound.cheer(1.6, 0.1);
        }
      }
    }

    /* ---------- Dibujo ---------- */
    draw() {
      if (!this.W) return;
      const c = this.ctx, W = this.W, H = this.H;
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      const hit = this.scripts && this.state !== 'ready' && this.state !== 'countdown' && (this.scripts.meteors || []).find(m => this.t >= m.tm && this.t < m.tm + 0.5);
      if (hit) { const a = (1 - (this.t - hit.tm) / 0.5) * 7; c.translate((Math.random() - 0.5) * a, (Math.random() - 0.5) * a); }
      const n = Math.max(1, this.lanes.length);
      const laneH = (this.trackBot - this.trackTop) / n;
      const excited = this.state === 'racing' || this.state === 'finished' ? 1 : 0.15;

      // tribuna
      const sg = c.createLinearGradient(0, 0, 0, this.standsH);
      sg.addColorStop(0, '#2a1650'); sg.addColorStop(1, '#3a1d63');
      c.fillStyle = sg; c.fillRect(0, 0, W, this.standsH);
      const shirts = ['#ff4d8d', '#ffb020', '#3d8bff', '#8b5cf6', '#10d9a0', '#ff6b35', '#22c3ee', '#f472b6', '#ffffff'];
      const shift = (this.camD || 0) * this.pxu * 0.6;
      for (const p0 of this.crowd) {
        const p = { ...p0, x: (((p0.x - shift) % W) + W) % W };
        const b = Math.sin(this.time * 11 + p.ph) * 2.2 * excited;
        c.fillStyle = shirts[p.c];
        c.beginPath(); c.arc(p.x, p.y + 6 - b, 5.5, Math.PI, 0); c.fill();
        c.fillStyle = p.s;
        c.beginPath(); c.arc(p.x, p.y - b, 3.6, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = '#1b0e38'; c.fillRect(0, this.standsH - 6, W, 6);
      // pasto
      c.fillStyle = '#2f9a57'; c.fillRect(0, this.standsH, W, 8);
      c.fillStyle = '#2f9a57'; c.fillRect(0, this.trackBot, W, H - this.trackBot);

      // pista
      const tg = c.createLinearGradient(0, this.trackTop, 0, this.trackBot);
      tg.addColorStop(0, '#c4553a'); tg.addColorStop(1, '#a84430');
      c.fillStyle = tg; c.fillRect(0, this.trackTop, W, this.trackBot - this.trackTop);

      // andariveles
      for (let i = 0; i < n; i++) {
        const y0 = this.trackTop + i * laneH;
        const lane = this.lanes[i];
        if (lane) { c.fillStyle = hexA(lane.color, 0.1); c.fillRect(this.startX, y0, W - this.startX, laneH); }
        c.fillStyle = 'rgba(255,255,255,.55)';
        c.fillRect(0, y0, W, 1.5);
      }
      c.fillRect(0, this.trackBot - 1.5, W, 1.5);

      // zona de nombres
      c.fillStyle = 'rgba(20,8,40,.55)';
      c.fillRect(0, this.trackTop, this.labelW, this.trackBot - this.trackTop);
      // marcas cada 200 (dan sensación de avance)
      c.fillStyle = 'rgba(255,255,255,.18)';
      for (let d = Math.ceil((this.camD || 0) / 200) * 200; this.xFor(d) < W; d += 200) {
        const x = this.xFor(d);
        if (x > this.startX + 4) c.fillRect(x - 1, this.trackTop, 2, this.trackBot - this.trackTop);
      }
      // largada
      const sx = this.xFor(0);
      if (sx >= this.startX - 2) { c.fillStyle = 'rgba(255,255,255,.9)'; c.fillRect(sx - 2, this.trackTop, 3, this.trackBot - this.trackTop); }
      // meta a cuadros
      const fx = this.xFor(META);
      const sq = Math.max(4, Math.min(7, laneH / 3));
      if (fx < W + sq * 2) {
        for (let y = this.trackTop, r = 0; y < this.trackBot; y += sq, r++) {
          for (let k = 0; k < 2; k++) {
            c.fillStyle = (r + k) % 2 ? '#111' : '#fff';
            c.fillRect(fx + k * sq - sq, y, sq, Math.min(sq, this.trackBot - y));
          }
        }
        c.font = `700 ${Math.max(11, Math.min(16, this.standsH * 0.2))}px Fredoka, Nunito, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        const bw = 58, bh = Math.max(18, this.standsH * 0.26);
        c.fillStyle = '#ffd34d';
        c.beginPath(); c.roundRect ? c.roundRect(fx - bw / 2, this.standsH - bh - 4, bw, bh, 6) : c.rect(fx - bw / 2, this.standsH - bh - 4, bw, bh); c.fill();
        c.fillStyle = '#3b0820'; c.fillText('META', fx, this.standsH - bh / 2 - 4);
      }

      if (!this.lanes.length) return;
      const s = Math.min(64, laneH * 0.8);
      const t = this.state === 'ready' || this.state === 'countdown' ? 0 : this.t;

      // ranking de llegada
      let ranks = new Map();
      if (this.scripts) {
        this.scripts.map((sc, i) => [sc.finish, i]).filter(([f]) => f <= t).sort((a, b) => a[0] - b[0]).forEach(([, i], k) => ranks.set(i, k + 1));
      }

      for (let i = 0; i < this.lanes.length; i++) {
        const lane = this.lanes[i], y0 = this.trackTop + i * laneH, ground = y0 + laneH * 0.86;
        const sc = this.scripts && this.scripts[i];

        // vallas
        for (let k = 0; k < VALLAS.length; k++) {
          const hx = this.xFor(VALLAS[k]);
          if (hx < this.startX || hx > W + 20) continue;
          const knock = sc && sc.knocks.find(q => q.k === k);
          const kp = knock ? Math.max(0, Math.min(1, (t - knock.t) / 0.25)) : 0;
          this.drawHurdle(c, hx, ground, s, kp);
        }

        // taxi
        for (const tx of (this.scripts && this.scripts.taxis) || []) if (tx.to === i) this.drawTaxiFor(c, tx, t, ground, s, lane);

        // portales
        for (const e of (this.scripts && this.scripts.portals) || []) {
          if (e.to !== i) continue;
          const kOpen = Math.min(1, (t - (e.th - 0.2)) / 0.15), kClose = Math.min(1, (e.th + 0.55 - t) / 0.2);
          drawPortal(c, this.xFor(e.xh) + s * 0.12, ground, s, '#ff9a1f', Math.min(kOpen, kClose), this.time);
          const bOpen = Math.min(1, (t - e.th) / 0.15), bClose = Math.min(1, (e.th + WARP + 0.6 - t) / 0.25);
          drawPortal(c, this.xFor(e.xb), ground, s, '#2fa8ff', Math.min(bOpen, bClose), this.time);
        }

        // cráter del meteorito
        for (const m of (this.scripts && this.scripts.meteors) || []) if (m.to === i && t >= m.tm) this.drawCrater(c, this.xFor(m.x), ground, s, t - m.tm);

        // nombre
        const fs = Math.max(10, Math.min(16, laneH * 0.42));
        c.font = `800 ${fs}px Nunito, sans-serif`;
        c.textAlign = 'left'; c.textBaseline = 'middle';
        const rank = ranks.get(i), outNow = sc && sc.out && segAt(sc, t).seg.type === 'out';
        const tiedNow = sc && t > 0 && ['bolafall', 'tied'].includes(segAt(sc, t).seg.type);
        const burntNow = sc && t > 0 && ['blast', 'burnt'].includes(segAt(sc, t).seg.type);
        const taxiNow = sc && t > 0 && ['hail', 'taxi', 'hopout'].includes(segAt(sc, t).seg.type);
        const pigeonNow = sc && t > 0 && segAt(sc, t).seg.type === 'pigeon';
        const portalNow = sc && t > 0 && (this.scripts.portals || []).some(e => e.to === i && t >= e.th && t < e.th + 1.5);
        const prefix = rank ? (rank === 1 ? '🥇 ' : `${rank}° `) : outNow ? '✖ ' : tiedNow ? '🪢 ' : burntNow ? '☄️ ' : taxiNow ? '🚕 ' : pigeonNow ? '🐦 ' : portalNow ? '🌀 ' : '';
        c.fillStyle = lane.color;
        c.beginPath(); c.arc(10, y0 + laneH / 2, Math.max(3, fs * 0.3), 0, Math.PI * 2); c.fill();
        c.fillStyle = outNow ? 'rgba(255,255,255,.45)' : '#fff';
        c.fillText(ellipsize(c, prefix + lane.name, this.labelW - 24), 20, y0 + laneH / 2 + 1);

        // corredor
        let type = 'ready', d = 0, tilt = 0, lift = 0, phase = 0, alpha = 1;
        if (sc && t > 0) {
          const { seg, p } = segAt(sc, t);
          type = seg.type;
          d = seg.x0 + (seg.x1 - seg.x0) * p;
          phase = d * 0.0785 + i;
          if (type === 'jump') lift = Math.sin(Math.PI * p) * s * 0.42;
          if (type === 'pigeon') phase = d * 0.12 + i;
          if (type === 'stumble') { tilt = Math.sin(p * Math.PI * 3) * 0.25; type = 'run'; }
          if (type === 'fall') tilt = Math.min(1, p * 1.15) * Math.PI / 2;
          if (type === 'down' || type === 'out') tilt = Math.PI / 2;
          if (type === 'getup') tilt = (1 - p) * Math.PI / 2;
          if (type === 'bolafall') tilt = Math.min(1, p * 1.1) * Math.PI / 2;
          if (type === 'hopout') lift = Math.sin(Math.PI * Math.min(1, p * 1.6)) * s * 0.15;
          if (type === 'blast') { lift = Math.sin(Math.PI * p) * s * 1.5; tilt = p * Math.PI * 2.5; }
          if (type === 'burnt') tilt = Math.PI / 2;
          if (type === 'tied') tilt = Math.PI / 2 + Math.sin(this.time * 9) * 0.05;
          if (type === 'out') alpha = 0.7;
          if (type === 'celebrate') lift = Math.abs(Math.sin(this.time * 8)) * s * 0.12;
        }
        const tied = type === 'bolafall' || type === 'tied';
        const pg = sc && t > 0 && (this.scripts.pigeons || []).find(e => e.to === i);
        const pigeon = type === 'pigeon';
        const splat = !!pg && t >= pg.t1;
        const zig = pigeon ? Math.sin(this.time * 7) * laneH * 0.1 : 0;
        const met = sc && t > 0 && (this.scripts.meteors || []).find(e => e.to === i && t >= e.tm && t < e.until);
        const burnt = !!met && ['blast', 'burnt', 'getup'].includes(type);
        const thr = sc && t > 0 && (this.scripts.bolas || []).find(e => e.from === i && t >= e.tb - TWIRL && t < e.tb);
        const gun = !!(sc && t > 0 && (this.scripts.portals || []).find(e => e.from === i && t >= e.ts - AIM && t < e.ts + 0.25));
        const twirl = thr ? (t - thr.tb) * 22 : null;
        const rx = this.xFor(d);
        if (rx < this.startX - 1) {
          // quedó atrás, fuera de cuadro: flechita en su andarivel
          const ay = y0 + laneH / 2;
          c.fillStyle = lane.color; c.globalAlpha = 0.85;
          c.beginPath(); c.moveTo(this.startX + 6, ay); c.lineTo(this.startX + 16, ay - 6); c.lineTo(this.startX + 16, ay + 6); c.fill();
          c.globalAlpha = 1;
        } else if (type !== 'taxi' && type !== 'portal') drawRunner(c, rx, ground + zig, s, { type, phase, tilt: pigeon ? Math.sin(this.time * 7) * 0.12 : tilt, lift, alpha, tied, twirl, gun, burnt, pigeon, splat, air: type === 'blast', time: this.time, color: lane.color, skin: lane.skin, hair: lane.hair });
      }

      this.drawBolasFlight(c, t, laneH, s);
      this.drawMeteor(c, t, laneH, s);
      this.drawPigeonFlight(c, t, laneH, s);
      this.drawPortalShots(c, t, laneH, s);
      this.drawMinimap(c, t);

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
        c.lineWidth = sz * 0.08; c.strokeStyle = 'rgba(30,8,50,.8)';
        c.strokeText(txt, W / 2, (this.trackTop + this.trackBot) / 2);
        c.fillStyle = k >= 3 ? '#ffd34d' : '#fff';
        c.fillText(txt, W / 2, (this.trackTop + this.trackBot) / 2);
        c.restore();
      }
    }

    /** Boleadoras volando de un andarivel a otro, y el cartel cuando atrapan a alguien. */
    drawBolasFlight(c, t, laneH, s) {
      const ev = (this.scripts && this.scripts.bolas) || [];
      if (!ev.length || t <= 0) return;
      const groundOf = i => this.trackTop + i * laneH + laneH * 0.86;
      for (const e of ev) {
        if (t >= e.tb && t < e.th) {
          const p = (t - e.tb) / (e.th - e.tb);
          const ax = this.xFor(posAt(this.scripts[e.from], e.tb).d) + s * 0.1, ay = groundOf(e.from) - s * 0.95;
          const bx = this.xFor(posAt(this.scripts[e.to], e.th).d), by = groundOf(e.to) - s * 0.15;
          const x = ax + (bx - ax) * p, y = ay + (by - ay) * p - Math.sin(Math.PI * p) * Math.max(s * 0.9, laneH * 0.6);
          c.save();
          c.strokeStyle = 'rgba(255,255,255,.25)'; c.lineWidth = 2; c.setLineDash([3, 5]);
          c.beginPath();
          for (let k = 0; k <= 12; k++) {
            const q = p * k / 12, qx = ax + (bx - ax) * q, qy = ay + (by - ay) * q - Math.sin(Math.PI * q) * Math.max(s * 0.9, laneH * 0.6);
            k ? c.lineTo(qx, qy) : c.moveTo(qx, qy);
          }
          c.stroke(); c.restore();
          drawBolas(c, x, y, s * 0.24, t * 20, 0.8, Math.max(2, s * 0.055));
        }
        if (t >= e.th && t < e.th + 1.4) {
          const k = (t - e.th) / 1.4;
          const x = this.xFor(posAt(this.scripts[e.to], t).d) + s * 0.3, y = groundOf(e.to) - s * (0.7 + k * 0.4);
          const fs = Math.max(12, Math.min(22, s * 0.36)) * (k < 0.15 ? 0.6 + k / 0.15 * 0.4 : 1);
          c.save();
          c.globalAlpha = k > 0.75 ? (1 - k) / 0.25 : 1;
          c.font = `700 ${fs}px Fredoka, Nunito, sans-serif`;
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.lineWidth = fs * 0.22; c.strokeStyle = 'rgba(30,8,50,.85)'; c.lineJoin = 'round';
          c.strokeText('¡BOLEADORAS!', x, y);
          c.fillStyle = '#ffd34d'; c.fillText('¡BOLEADORAS!', x, y);
          c.restore();
        }
      }
    }

    /** Sombra que crece, la roca en llamas que baja en diagonal y la explosión. */
    drawMeteor(c, t, laneH, s) {
      for (const m of (this.scripts && this.scripts.meteors) || []) {
        if (t < m.tm - WARN || t > m.tm + 1.3) continue;
        const gx = this.xFor(m.x), gy = this.trackTop + m.to * laneH + laneH * 0.86;
        const R = Math.max(10, s * 0.32);
        if (t < m.tm) {
          const k = 1 - (m.tm - t) / WARN;                         // 0 → 1
          c.save();
          c.fillStyle = `rgba(20,0,10,${0.15 + 0.4 * k})`;
          c.beginPath(); c.ellipse(gx, gy, R * (0.4 + 1.4 * k), R * (0.12 + 0.35 * k), 0, 0, Math.PI * 2); c.fill();
          c.strokeStyle = `rgba(255,60,60,${0.5 + 0.5 * Math.sin(t * 30)})`; c.lineWidth = 2;
          c.beginPath(); c.ellipse(gx, gy, R * 1.9, R * 0.5, 0, 0, Math.PI * 2); c.stroke();
          // la roca: entra desde arriba a la derecha
          const fk = Math.max(0, (k - 0.35) / 0.65), e = fk * fk;
          if (fk > 0) {
            const sx = gx + this.W * 0.45, sy = -R * 2;
            const mx = sx + (gx - sx) * e, my = sy + (gy - R * 0.6 - sy) * e;
            const dx = gx - sx, dy = gy - sy, L = Math.hypot(dx, dy), ux = dx / L, uy = dy / L;
            const tail = R * 6;
            const g = c.createLinearGradient(mx, my, mx - ux * tail, my - uy * tail);
            g.addColorStop(0, 'rgba(255,220,90,.95)'); g.addColorStop(0.4, 'rgba(255,110,40,.6)'); g.addColorStop(1, 'rgba(255,60,30,0)');
            c.fillStyle = g;
            c.beginPath();
            c.moveTo(mx + uy * R, my - ux * R); c.lineTo(mx - ux * tail, my - uy * tail); c.lineTo(mx - uy * R, my + ux * R); c.fill();
            c.fillStyle = '#5a4034';
            c.beginPath(); c.arc(mx, my, R * 0.75, 0, Math.PI * 2); c.fill();
            c.fillStyle = '#ff8a3d';
            c.beginPath(); c.arc(mx + ux * R * 0.25, my + uy * R * 0.25, R * 0.45, 0, Math.PI * 2); c.fill();
          }
          c.restore();
        } else {
          const k = (t - m.tm) / 1.3;
          c.save();
          if (k < 0.25) { c.fillStyle = `rgba(255,250,220,${0.5 * (1 - k / 0.25)})`; c.fillRect(0, 0, this.W, this.H); }
          c.globalAlpha = 1 - k;
          const rr = R * (1 + k * 4);
          const g = c.createRadialGradient(gx, gy - rr * 0.3, 0, gx, gy - rr * 0.3, rr);
          g.addColorStop(0, '#fff3b0'); g.addColorStop(0.35, '#ffb020'); g.addColorStop(0.7, '#ff4d2e'); g.addColorStop(1, 'rgba(120,30,20,0)');
          c.fillStyle = g;
          c.beginPath(); c.arc(gx, gy - rr * 0.3, rr, 0, Math.PI * 2); c.fill();
          c.restore();
          if (k < 0.8) {
            const fs = Math.max(14, Math.min(26, s * 0.42));
            c.save();
            c.globalAlpha = k > 0.6 ? (0.8 - k) / 0.2 : 1;
            c.font = `700 ${fs}px Fredoka, Nunito, sans-serif`;
            c.textAlign = 'center'; c.textBaseline = 'middle';
            c.lineWidth = fs * 0.22; c.strokeStyle = 'rgba(30,8,50,.85)'; c.lineJoin = 'round';
            const ty = Math.max(this.trackTop + fs, gy - s * (1.4 + k * 0.5));
            c.strokeText('¡METEORITO!', gx, ty);
            c.fillStyle = '#ff8a3d'; c.fillText('¡METEORITO!', gx, ty);
            c.restore();
          }
        }
      }
    }

    /** El disparo naranja que va del arma hasta delante del otro. */
    drawPortalShots(c, t, laneH, s) {
      for (const e of (this.scripts && this.scripts.portals) || []) {
        const t0 = e.ts, t1 = e.th - 0.2;
        if (t < t0 || t >= t1) continue;
        const groundOf = i => this.trackTop + i * laneH + laneH * 0.86;
        const ax = this.xFor(posAt(this.scripts[e.from], t).d) + s * 0.4, ay = groundOf(e.from) - s * 0.6;
        const bx = this.xFor(e.xh) + s * 0.12, by = groundOf(e.to) - s * 0.5;
        const p = (t - t0) / (t1 - t0), x = ax + (bx - ax) * p, y = ay + (by - ay) * p;
        const tx = ax + (bx - ax) * Math.max(0, p - 0.25), ty = ay + (by - ay) * Math.max(0, p - 0.25);
        c.save();
        c.shadowColor = '#ff9a1f'; c.shadowBlur = s * 0.3;
        c.strokeStyle = 'rgba(255,170,60,.85)'; c.lineWidth = Math.max(2, s * 0.06); c.lineCap = 'round';
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(x, y); c.stroke();
        c.fillStyle = '#fff3d6';
        c.beginPath(); c.arc(x, y, Math.max(3, s * 0.07), 0, Math.PI * 2); c.fill();
        c.restore();
      }
    }

    /** La paloma bajando de la tribuna hasta la cabeza, y después yéndose. */
    drawPigeonFlight(c, t, laneH, s) {
      for (const e of (this.scripts && this.scripts.pigeons) || []) {
        const arriving = t >= e.th - LAND && t < e.th, leaving = t >= e.t1 && t < e.t1 + 1.2;
        if (!arriving && !leaving) continue;
        const ground = this.trackTop + e.to * laneH + laneH * 0.86;
        const at = arriving ? e.th : e.t1;
        const hx = this.xFor(posAt(this.scripts[e.to], arriving ? t : at).d) + s * 0.08, hy = ground - s * 0.98;
        const p = arriving ? (t - (e.th - LAND)) / LAND : (t - e.t1) / 1.2;
        const fx = arriving ? hx + this.W * 0.3 : hx - this.W * 0.25, fy = this.standsH * 0.4;
        const q = arriving ? 1 - Math.pow(1 - p, 2) : p * p;
        const [x0, y0, x1, y1] = arriving ? [fx, fy, hx, hy] : [hx, hy, fx, fy];
        const x = x0 + (x1 - x0) * q, y = y0 + (y1 - y0) * q - Math.sin(Math.PI * q) * s * 0.4;
        drawPigeon(c, x, y, s * 0.3, { face: arriving ? -1 : -1, flap: (Math.sin(this.time * 30) + 1) / 2, flying: true });
      }
    }

    /** Dónde está el taxi en cada momento: llega desde atrás, lo lleva y después se va. */
    drawTaxiFor(c, tx, t, ground, s, lane) {
      let d, wheel = 0, passenger = false;
      if (t < tx.t || t > tx.r1 + HOP + 1.6) return;
      if (t < tx.r0) {                                             // llega frenando
        const p = Math.min(1, (t - tx.t) / (HAIL * 0.7)), e = 1 - Math.pow(1 - p, 3);
        d = tx.xh - 18 - (1 - e) * 420; wheel = d;
      } else if (t < tx.r1) {                                      // viaje
        d = tx.xh - 18 + (tx.xl - tx.xh) * ((t - tx.r0) / (tx.r1 - tx.r0)); wheel = d; passenger = true;
      } else if (t < tx.r1 + HOP) d = tx.xl - 18;                  // se baja
      else { const q = t - tx.r1 - HOP; d = tx.xl - 18 + q * q * 360; }  // arranca y se va
      wheel = d;
      c.save();
      c.beginPath(); c.rect(this.startX, this.trackTop, this.W - this.startX, this.trackBot - this.trackTop); c.clip();
      drawTaxi(c, this.xFor(d), ground, s, { wheel: wheel * 0.15, passenger, skin: lane.skin, hair: lane.hair });
      c.restore();
    }

    drawCrater(c, x, ground, s, age) {
      const R = Math.max(10, s * 0.32);
      c.save();
      c.fillStyle = '#5c2a1c';
      c.beginPath(); c.ellipse(x, ground, R * 1.5, R * 0.38, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#2a120c';
      c.beginPath(); c.ellipse(x, ground + R * 0.04, R * 1.05, R * 0.24, 0, 0, Math.PI * 2); c.fill();
      const glow = Math.max(0, 1 - age / 6);
      if (glow) { c.fillStyle = `rgba(255,120,40,${0.55 * glow})`; c.beginPath(); c.ellipse(x, ground + R * 0.04, R * 0.6, R * 0.13, 0, 0, Math.PI * 2); c.fill(); }
      for (let i = 0; i < 3; i++) {                                   // humo
        const k = (this.time * 0.6 + i / 3) % 1;
        c.fillStyle = `rgba(80,70,80,${0.35 * (1 - k)})`;
        c.beginPath(); c.arc(x + Math.sin(i * 2 + this.time) * R * 0.4, ground - k * s * 1.1, R * (0.25 + k * 0.5), 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }

    /** Barrita arriba con dónde va cada uno en toda la pista. */
    drawMinimap(c, t) {
      const x0 = this.startX, x1 = this.finishX, y = Math.max(12, this.standsH * 0.2), h = 6;
      c.save();
      c.fillStyle = 'rgba(10,4,30,.6)';
      c.beginPath(); c.roundRect ? c.roundRect(x0 - 10, y - 10, x1 - x0 + 20, 20, 10) : c.rect(x0 - 10, y - 10, x1 - x0 + 20, 20); c.fill();
      c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(x0, y - h / 2, x1 - x0, h);
      c.fillStyle = 'rgba(255,255,255,.16)';
      c.fillRect(x0 + ((this.camD || 0) / META) * (x1 - x0), y - 8, (VIEW / META) * (x1 - x0), 16);
      c.fillStyle = '#ffd34d'; c.fillRect(x1 - 2, y - 8, 4, 16);
      this.lanes.forEach((lane, i) => {
        let d = 0;
        const sc = this.scripts && this.scripts[i];
        if (sc && t > 0) { const { seg, p } = segAt(sc, t); d = Math.min(META, seg.x0 + (seg.x1 - seg.x0) * p); }
        c.fillStyle = lane.color; c.strokeStyle = '#1b0e38'; c.lineWidth = 1.5;
        c.beginPath(); c.arc(x0 + (d / META) * (x1 - x0), y, 5, 0, Math.PI * 2); c.fill(); c.stroke();
      });
      c.restore();
    }

    drawHurdle(c, x, ground, s, knocked) {
      const h = s * 0.4, w = Math.max(3, s * 0.08);
      c.save();
      c.translate(x, ground);
      if (knocked) c.rotate(knocked * 1.35);
      c.strokeStyle = '#e9e4f5'; c.lineWidth = Math.max(1.2, s * 0.035); c.lineCap = 'round';
      c.beginPath(); c.moveTo(-w * 0.4, 0); c.lineTo(-w * 0.4, -h); c.moveTo(w * 0.4, 0); c.lineTo(w * 0.4, -h); c.stroke();
      // barra a rayas
      const bh = Math.max(3, s * 0.09);
      c.fillStyle = '#ffffff'; c.fillRect(-w, -h - bh / 2, w * 2, bh);
      c.fillStyle = '#ff3d5f'; c.fillRect(-w * 0.33, -h - bh / 2, w * 0.66, bh);
      c.restore();
    }
  }

  let inst = null;
  Games.register({
    id: 'carrera',
    title: 'Carrera',
    icon: '<span class="tab-emoji" aria-hidden="true">🏃</span>',
    mount(el) { inst = new Carrera(el); },
    unmount() { if (inst) inst.destroy(); inst = null; },
  });

  window.Selector.raceSim = { makeScript, makeRace };
})();
