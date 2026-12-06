/* Bridge Lab – editor, test animation, results, notebook */
(function () {
  'use strict';
  const E = window.BridgeEngine, LEVELS = window.BRIDGE_LEVELS, TPL = window.BRIDGE_TEMPLATES;
  const G = E.G;
  const $ = id => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d'), stage = $('stage');

  /* ---------------- small utilities ---------------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem('bridgelab.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('bridgelab.' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = {
    kg: v => Math.round(v).toLocaleString('en-US') + ' kg',
    t: v => (v >= 999500 ? '999+' : (v / 1000).toFixed(1)) + ' t',
    kN: v => Math.round(Math.abs(v) / 1000).toLocaleString('en-US') + ' kN',
    usd: v => '$' + Math.round(v).toLocaleString('en-US'),
    m: v => v.toFixed(1) + ' m',
    eff: v => v.toFixed(1),
    pct: v => Math.round(v * 100) + '%'
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // the notebook offers exactly the types described in Theory (all that can be built), plus hybrids
  const TYPES = TPL.TEMPLATES.filter(t => !t.beam).map(t => t.name).concat(['Other / hybrid']);
  const LEGACY_TYPES = { 'Cantilever': 'Cantilever truss' };
  const fixType = t => TYPES.includes(t) ? t : (LEGACY_TYPES[t] || 'Other / hybrid');
  const REQUIRED_TYPES = 4;
  const SIZE_W = [0.10, 0.16, 0.22, 0.28];  // drawn thickness in metres (exaggerated for visibility)
  const DECK_T = 0.32;
  const WHEEL_R = 0.45;

  /* ---------------- state ---------------- */
  const S = {
    li: 0, level: null, design: null, poly: null, labels: null,
    tool: 'build', size: 1, undo: [], redo: [],
    mode: 'edit', drag: null, hover: null, pointer: null, pointerScreen: null,
    live: false, liveView: 'off', liveData: null, loads: 'top', mloads: 'all', exag: 10, speed: 1,
    test: null, result: null, inspectX: 0, time: 0, pulse: null,
    view: { sc: 30, ox: 0, oy: 0, W: 800, H: 500, dpr: 1 },
    pal: null, font: 'Verdana, serif', layers: { bg: null, terrain: null, key: '' }
  };

  /* ---------------- terrain geometry ---------------- */
  function buildPoly(L) {
    const t = L.terrain;
    return t.concat([[t[t.length - 1][0], -400], [t[0][0], -400]]);
  }
  function insideTerrain(x, y) {
    const p = S.poly; let inside = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const xi = p[i][0], yi = p[i][1], xj = p[j][0], yj = p[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function nearestGround(x, y) {
    const t = S.level.terrain; let best = { d: Infinity, cx: 0, cy: 0, nx: 0, ny: 1 };
    for (let i = 0; i < t.length - 1; i++) {
      const ax = t[i][0], ay = t[i][1], bx = t[i + 1][0], by = t[i + 1][1];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const u = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1);
      const cx = ax + u * dx, cy = ay + u * dy, d = Math.hypot(x - cx, y - cy);
      if (d < best.d) { const l = Math.sqrt(l2); best = { d, cx, cy, nx: -dy / l, ny: dx / l }; }
    }
    return best;
  }
  function groundAt(x, y) {
    const n = nearestGround(x, y);
    if (n.d < 0.05) return 'surface';
    return insideTerrain(x, y) ? 'inside' : 'air';
  }
  function zoneAt(x, y) {
    const e = 1e-6;
    return S.level.zones.find(z => x > z.x0 + e && x < z.x1 - e && y > z.y0 + e && y < z.y1 - e) || null;
  }
  function inView(x, y) { const v = S.level.view; return x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1; }

  /* ---------------- design helpers ---------------- */
  function freshDesign(L) { return { joints: L.anchors.map(a => ({ x: a.x, y: a.y, anchor: a.type })), members: [] }; }
  function validDesign(d, L) {
    if (!d || !Array.isArray(d.joints) || !Array.isArray(d.members)) return false;
    if (d.joints.length < L.anchors.length) return false;
    for (let i = 0; i < L.anchors.length; i++) {
      const a = L.anchors[i], j = d.joints[i];
      if (!j || j.x !== a.x || j.y !== a.y || j.anchor !== a.type) return false;
    }
    if (!d.joints.every(j => isFinite(j.x) && isFinite(j.y))) return false;
    return d.members.every(m => Number.isInteger(m.a) && Number.isInteger(m.b) && m.a >= 0 && m.b >= 0 && m.a < d.joints.length && m.b < d.joints.length && m.a !== m.b && m.size >= 0 && m.size <= 3);
  }
  function cleanDesign(d) {
    return {
      joints: d.joints.map(j => j.anchor ? { x: j.x, y: j.y, anchor: j.anchor } : { x: j.x, y: j.y }),
      members: d.members.map(m => ({ a: m.a, b: m.b, size: m.size | 0, road: !!m.road }))
    };
  }
  function jointAt(x, y) { return S.design.joints.findIndex(j => Math.abs(j.x - x) < 1e-6 && Math.abs(j.y - y) < 1e-6); }
  function memberBetween(a, b) { return S.design.members.findIndex(m => (m.a === a && m.b === b) || (m.a === b && m.b === a)); }
  function onSegment(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const u = ((px - ax) * dx + (py - ay) * dy) / l2;
    if (u <= 1e-6 || u >= 1 - 1e-6) return -1;
    const cx = ax + u * dx, cy = ay + u * dy;
    return Math.hypot(px - cx, py - cy) < 1e-6 ? u : -1;
  }
  function ensureJoint(p) {
    let j = jointAt(p.x, p.y);
    if (j >= 0) return j;
    const d = S.design;
    j = d.joints.length; d.joints.push({ x: p.x, y: p.y });
    // a new joint lying on an existing member splits it, so they really connect
    for (let i = d.members.length - 1; i >= 0; i--) {
      const m = d.members[i], A = d.joints[m.a], B = d.joints[m.b];
      if (onSegment(p.x, p.y, A.x, A.y, B.x, B.y) > 0) {
        d.members.splice(i, 1, { a: m.a, b: j, size: m.size, road: m.road }, { a: j, b: m.b, size: m.size, road: m.road });
      }
    }
    return j;
  }
  function removeOrphans() {
    const d = S.design, deg = E.jointDegrees(d);
    const keep = d.joints.map((j, i) => !!j.anchor || deg[i] > 0);
    const map = []; const nj = [];
    d.joints.forEach((j, i) => { if (keep[i]) { map[i] = nj.length; nj.push(j); } });
    d.members.forEach(m => { m.a = map[m.a]; m.b = map[m.b]; });
    d.joints = nj;
  }

  /* ---------------- validation ---------------- */
  const MSG = {
    ground: 'New joints must be in the air. Only the orange anchors are fixed to the ground.',
    view: 'That point is outside the building area.',
    through: 'That member would pass through the ground.',
    roadLong: 'Road pieces can be at most 4 m long. Add a joint in between.',
    steep: 'Too steep for the truck. Keep the road flatter than 1 in 3.',
    roadVertical: 'A road piece cannot go straight up.'
  };
  function pointProblem(p) {
    if (p.j != null && p.j >= 0) return null;
    if (!inView(p.x, p.y)) return MSG.view;
    if (groundAt(p.x, p.y) !== 'air') return MSG.ground;
    const z = zoneAt(p.x, p.y);
    if (z) return 'Keep clear: ' + z.label + '.';
    return null;
  }
  function segmentProblem(a, b) {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(2, Math.ceil(L / 0.05));
    for (let k = 1; k < n; k++) {
      const t = k / n, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
      if (insideTerrain(x, y) && nearestGround(x, y).d > 0.03) return MSG.through;
      const z = zoneAt(x, y);
      if (z) return 'Keep clear: ' + z.label + '.';
    }
    return null;
  }
  // Returns the chain of points the member will be split into, or a reason it is not allowed.
  function planMember(a, b, road) {
    if (Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9) return { ok: false, reason: '' };
    let r = pointProblem(a) || pointProblem(b);
    if (r) return { ok: false, reason: r };
    const dx = b.x - a.x, dy = b.y - a.y;
    if (road) {
      if (Math.abs(dx) < 1e-9) return { ok: false, reason: MSG.roadVertical };
      if (Math.abs(dy) > 0.34 * Math.abs(dx) + 1e-9) return { ok: false, reason: MSG.steep };
    }
    r = segmentProblem(a, b);
    if (r) return { ok: false, reason: r };
    // existing joints on the line become connection points
    const mids = [];
    S.design.joints.forEach((j, i) => {
      const u = onSegment(j.x, j.y, a.x, a.y, b.x, b.y);
      if (u > 0) mids.push({ u, x: j.x, y: j.y, j: i });
    });
    mids.sort((p, q) => p.u - q.u);
    let chain = [a, ...mids, b];
    if (road) {
      const out = [chain[0]];
      for (let i = 1; i < chain.length; i++) {
        const p = chain[i - 1], q = chain[i], len = Math.hypot(q.x - p.x, q.y - p.y);
        if (len > E.DECK.maxLen + 1e-9) {
          const k = Math.ceil(len / E.DECK.maxLen - 1e-9);
          for (let s = 1; s < k; s++) {
            const x = p.x + (q.x - p.x) * s / k, y = p.y + (q.y - p.y) * s / k;
            if (Math.abs(x - Math.round(x)) > 1e-6 || Math.abs(y - Math.round(y)) > 1e-6) return { ok: false, reason: MSG.roadLong };
            const pt = { x: Math.round(x), y: Math.round(y), j: jointAt(Math.round(x), Math.round(y)) };
            const pr = pointProblem(pt);
            if (pr) return { ok: false, reason: pr };
            out.push(pt);
          }
        }
        out.push(q);
      }
      chain = out;
    }
    const maxL = road ? E.DECK.maxLen : E.MAX_LEN;
    for (let i = 1; i < chain.length; i++) {
      const len = Math.hypot(chain[i].x - chain[i - 1].x, chain[i].y - chain[i - 1].y);
      if (len > maxL + 1e-9) return { ok: false, reason: road ? MSG.roadLong : 'Too long: ' + len.toFixed(1) + ' m. The longest timber is ' + E.MAX_LEN + ' m.' };
    }
    return { ok: true, chain, length: Math.hypot(dx, dy) };
  }

  /* ---------------- editing actions ---------------- */
  function pushUndo() {
    S.undo.push(JSON.stringify(S.design));
    if (S.undo.length > 150) S.undo.shift();
    S.redo = [];
  }
  function commitMember(plan, road) {
    pushUndo();
    const ids = plan.chain.map(p => ensureJoint(p));
    let added = 0, replaced = 0;
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1], b = ids[i];
      const k = memberBetween(a, b);
      if (k >= 0) {
        // drawing over an existing member replaces it with the selected timber
        const m = S.design.members[k];
        if (m.size !== S.size || (road && !m.road)) { m.size = S.size; if (road) m.road = true; replaced++; }
      } else {
        S.design.members.push({ a, b, size: S.size, road: !!road });
        added++;
      }
    }
    if (!added && !replaced) { S.undo.pop(); toast('That member is already there with ' + E.SIZES[S.size].label + ' timber.'); return; }
    afterEdit();
    if (replaced) toast('Replaced ' + replaced + ' member' + (replaced > 1 ? 's' : '') + ' with ' + E.SIZES[S.size].label + ' timber.', 'good');
  }
  function deleteMember(i) {
    pushUndo();
    S.design.members.splice(i, 1);
    removeOrphans();
    afterEdit();
  }
  function deleteJoint(j) {
    if (S.design.joints[j].anchor) {
      const ms = S.design.members.filter(m => m.a === j || m.b === j);
      if (!ms.length) { toast('Anchors are part of the ground and cannot be removed.'); return; }
    }
    pushUndo();
    S.design.members = S.design.members.filter(m => m.a !== j && m.b !== j);
    if (!S.design.joints[j].anchor) {
      S.design.joints.splice(j, 1);
      S.design.members.forEach(m => { if (m.a > j) m.a--; if (m.b > j) m.b--; });
    }
    removeOrphans();
    afterEdit();
  }
  function setMemberSize(i) {
    const m = S.design.members[i];
    if (m.size === S.size) { toast('That member is already ' + E.SIZES[S.size].label + '. Pick another timber size first to change it.'); return; }
    pushUndo(); m.size = S.size; afterEdit();
  }
  function makeRoad(i) {
    const d = S.design, m = d.members[i];
    if (m.road) { pushUndo(); m.road = false; afterEdit(); return; }
    const A = d.joints[m.a], B = d.joints[m.b];
    const dx = B.x - A.x, dy = B.y - A.y;
    if (Math.abs(dx) < 1e-9) return toast(MSG.roadVertical);
    if (Math.abs(dy) > 0.34 * Math.abs(dx) + 1e-9) return toast(MSG.steep);
    if (Math.hypot(dx, dy) > E.DECK.maxLen + 1e-9) return toast(MSG.roadLong);
    pushUndo(); m.road = true; afterEdit();
  }
  function moveJoint(j, to) {
    const d = S.design;
    if (jointAt(to.x, to.y) >= 0) return toast('There is already a joint there.');
    const pr = pointProblem({ x: to.x, y: to.y });
    if (pr) return toast(pr);
    const old = { x: d.joints[j].x, y: d.joints[j].y };
    d.joints[j].x = to.x; d.joints[j].y = to.y;
    let problem = null;
    for (const m of d.members) {
      if (m.a !== j && m.b !== j) continue;
      const A = d.joints[m.a], B = d.joints[m.b], L = Math.hypot(B.x - A.x, B.y - A.y);
      if (m.road) {
        const dx = B.x - A.x, dy = B.y - A.y;
        if (Math.abs(dx) < 1e-9) problem = MSG.roadVertical;
        else if (Math.abs(dy) > 0.34 * Math.abs(dx) + 1e-9) problem = MSG.steep;
        else if (L > E.DECK.maxLen + 1e-9) problem = MSG.roadLong;
      } else if (L > E.MAX_LEN + 1e-9) problem = 'A member would be ' + L.toFixed(1) + ' m long. The longest timber is ' + E.MAX_LEN + ' m.';
      if (!problem) problem = segmentProblem(A, B);
      if (problem) break;
    }
    d.joints[j].x = old.x; d.joints[j].y = old.y;
    if (problem) return toast(problem);
    pushUndo();
    d.joints[j].x = to.x; d.joints[j].y = to.y;
    afterEdit();
  }
  function undo() {
    if (S.mode !== 'edit' || !S.undo.length) return;
    S.redo.push(JSON.stringify(S.design));
    S.design = JSON.parse(S.undo.pop());
    afterEdit();
  }
  function redo() {
    if (S.mode !== 'edit' || !S.redo.length) return;
    S.undo.push(JSON.stringify(S.design));
    S.design = JSON.parse(S.redo.pop());
    afterEdit();
  }
  let clearArmed = 0;
  function clearAll() {
    if (S.mode !== 'edit' || !S.design.members.length) return;
    const btn = $('clearBtn');
    if (Date.now() - clearArmed > 3000) {
      clearArmed = Date.now(); btn.textContent = 'Clear all?';
      setTimeout(() => { btn.textContent = 'Clear'; }, 3000);
      return;
    }
    clearArmed = 0; btn.textContent = 'Clear';
    pushUndo(); S.design = freshDesign(S.level); afterEdit();
  }

  function afterEdit(save = true) {
    S.labels = E.makeLabels(S.design);
    if (save) store.set('design.' + S.level.id, cleanDesign(S.design));
    S.result = null;
    $('resultCard').hidden = true;
    computeLive();
    renderStats();
    updateButtons();
  }
  function computeLive() {
    S.liveData = null;
    if (!S.live || !S.design.members.length) return;
    const an = new E.Analysis(S.design, S.level);
    const cap = an.stable ? an.capacity(S.level.truckMass) : null;
    const st = an.stable ? an.state(null, 0) : null;
    S.liveData = { an, cap, st };
  }

  /* ---------------- view ---------------- */
  function fit() {
    const r = stage.getBoundingClientRect();
    const W = Math.max(200, r.width), H = Math.max(200, r.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const v = S.level.view, pad = 8;
    const sc = Math.min((W - 2 * pad) / (v.x1 - v.x0), (H - 2 * pad) / (v.y1 - v.y0));
    S.view = { sc, W, H, dpr, ox: W / 2 - sc * (v.x0 + v.x1) / 2, oy: H / 2 + sc * (v.y0 + v.y1) / 2 };
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    S.layers.key = '';
  }
  const X = x => S.view.ox + x * S.view.sc;
  const Y = y => S.view.oy - y * S.view.sc;
  const toWorld = (px, py) => ({ x: (px - S.view.ox) / S.view.sc, y: (S.view.oy - py) / S.view.sc });

  function isDark() {
    const t = document.documentElement.dataset.theme;
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function readPalette() {
    const cs = getComputedStyle(document.documentElement);
    const v = n => cs.getPropertyValue(n).trim();
    const dark = isDark();
    S.font = getComputedStyle(document.body).fontFamily || 'Verdana, serif';
    S.pal = {
      dark,
      tension: v('--tension') || '#1f63cf', compression: v('--compression') || '#d13c27',
      ink: v('--ink') || '#17212b', card: v('--card') || '#fff',
      sky0: dark ? '#0d1a29' : '#86c4e6', sky1: dark ? '#2a4255' : '#e4f4fb',
      hill0: dark ? '#20343a' : '#b7d6cf', hill1: dark ? '#1a2c28' : '#92bda1',
      earth0: dark ? '#4e3b2a' : '#a07a55', earth1: dark ? '#2e2319' : '#6a4c33',
      grass: dark ? '#3b6a35' : '#5f9d47', rock: dark ? '#3c3f40' : '#8a8d89',
      water0: dark ? '#1c5367' : '#3f9fbb', water1: dark ? '#0d2d3b' : '#1d5b75',
      grid: dark ? 'rgba(230,240,235,.28)' : 'rgba(23,33,43,.26)',
      wood: '#cf9c60', woodEdge: '#7a5230', steel: '#9aa3aa', steelEdge: '#384047'
    };
    S.layers.key = '';
  }

  /* ---------------- cached layers: sky and terrain ---------------- */
  function makeLayer() {
    const c = document.createElement('canvas');
    c.width = cv.width; c.height = cv.height;
    const g = c.getContext('2d'); g.setTransform(S.view.dpr, 0, 0, S.view.dpr, 0, 0);
    return [c, g];
  }
  function seeded(seed) { let s = seed; return () => { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; }; }
  function buildLayers() {
    const key = [S.li, S.view.W, S.view.H, S.view.dpr, S.pal.dark].join('|');
    if (S.layers.key === key) return;
    S.layers.key = key;
    const P = S.pal, L = S.level, W = S.view.W, H = S.view.H, sc = S.view.sc;
    const wx0 = toWorld(0, 0).x, wx1 = toWorld(W, 0).x;
    // sky + hills + trees
    const [bg, b] = makeLayer();
    const sky = b.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, P.sky0); sky.addColorStop(1, P.sky1);
    b.fillStyle = sky; b.fillRect(0, 0, W, H);
    const rnd = seeded(7 + S.li * 13);
    if (P.dark) {
      b.fillStyle = 'rgba(255,255,255,.7)';
      for (let i = 0; i < 70; i++) { b.beginPath(); b.arc(rnd() * W, rnd() * H * 0.45, rnd() * 1.2 + 0.3, 0, 7); b.fill(); }
      b.fillStyle = '#f3efd8'; b.beginPath(); b.arc(W * 0.83, H * 0.13, 16, 0, 7); b.fill();
    } else {
      b.fillStyle = 'rgba(255,248,214,.9)'; b.beginPath(); b.arc(W * 0.85, H * 0.13, 22, 0, 7); b.fill();
      b.fillStyle = 'rgba(255,255,255,.85)';
      for (let i = 0; i < 4; i++) {
        const cx = rnd() * W, cy = H * (0.06 + rnd() * 0.18), s = 18 + rnd() * 22;
        b.beginPath(); b.ellipse(cx, cy, s * 2.2, s * 0.65, 0, 0, 7); b.ellipse(cx + s * 0.8, cy - s * 0.35, s, s * 0.7, 0, 0, 7); b.ellipse(cx - s * 0.7, cy - s * 0.2, s * 0.9, s * 0.6, 0, 0, 7); b.fill();
      }
    }
    const hill = (base, amp, f, ph, col) => {
      b.fillStyle = col; b.beginPath(); b.moveTo(0, H);
      for (let px = 0; px <= W + 8; px += 8) {
        const x = toWorld(px, 0).x;
        const y = base + amp * (Math.sin(x * f + ph) * 0.6 + Math.sin(x * f * 2.3 + ph * 1.7) * 0.4);
        b.lineTo(px, Y(y));
      }
      b.lineTo(W, H); b.closePath(); b.fill();
    };
    const top = L.view.y1;
    hill(Math.min(top - 1.5, 4.5), 1.6, 0.11, S.li, P.hill0);
    hill(Math.min(top - 3, 1.8), 1.2, 0.17, S.li * 2 + 1, P.hill1);
    // trees on the banks, away from the gap
    const treeXs = [];
    for (let x = Math.ceil(wx0); x < -1; x += 2.6 + rnd() * 2) treeXs.push(x);
    for (let x = L.span + 1.5 + rnd() * 2; x < wx1; x += 2.6 + rnd() * 2) treeXs.push(x);
    treeXs.forEach(x => {
      const h = 2.4 + rnd() * 1.8, w = h * 0.42, gx = X(x), gy = Y(0);
      b.fillStyle = P.dark ? '#3a2c20' : '#6b4a2e'; b.fillRect(gx - 0.08 * sc, gy - 0.6 * sc, 0.16 * sc, 0.6 * sc);
      b.fillStyle = P.dark ? '#24452f' : '#3f7d4a';
      for (let k = 0; k < 3; k++) {
        const yb = 0.5 + k * h * 0.22, yt = yb + h * 0.5;
        b.beginPath(); b.moveTo(gx - w * (1 - k * 0.22) * sc, Y(yb)); b.lineTo(gx, Y(yt)); b.lineTo(gx + w * (1 - k * 0.22) * sc, Y(yb)); b.closePath(); b.fill();
      }
    });
    S.layers.bg = bg;

    // terrain
    const [tc, g] = makeLayer();
    const path = () => {
      g.beginPath();
      S.poly.forEach((p, i) => { const px = X(p[0]), py = Y(Math.max(p[1], L.view.y0 - 30)); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.closePath();
    };
    path();
    const eg = g.createLinearGradient(0, Y(0), 0, Y(L.view.y0));
    eg.addColorStop(0, P.earth0); eg.addColorStop(1, P.earth1);
    g.fillStyle = eg; g.fill();
    g.save(); path(); g.clip();
    g.strokeStyle = P.dark ? 'rgba(0,0,0,.25)' : 'rgba(60,35,15,.18)'; g.lineWidth = 1.4;
    for (let y = -0.8; y > L.view.y0 - 4; y -= 1.3) {
      g.beginPath();
      for (let px = 0; px <= W; px += 10) { const x = toWorld(px, 0).x; const yy = y + 0.18 * Math.sin(x * 0.9 + y * 3); px ? g.lineTo(px, Y(yy)) : g.moveTo(px, Y(yy)); }
      g.stroke();
    }
    const rr = seeded(99 + S.li);
    g.fillStyle = P.dark ? 'rgba(255,255,255,.05)' : 'rgba(255,255,255,.12)';
    for (let i = 0; i < 90; i++) { const px = rr() * W, py = Y(0) + rr() * (H - Y(0)); g.beginPath(); g.ellipse(px, py, 3 + rr() * 6, 2 + rr() * 3, 0, 0, 7); g.fill(); }
    g.restore();
    // surface: grass on gentle ground, rock on steep faces
    const t = L.terrain;
    for (let i = 0; i < t.length - 1; i++) {
      const [ax, ay] = t[i], [bx, by] = t[i + 1];
      const steep = Math.abs(by - ay) > 0.6 * Math.abs(bx - ax);
      g.strokeStyle = steep ? P.rock : P.grass; g.lineWidth = steep ? Math.max(3, 0.18 * sc) : Math.max(4, 0.28 * sc); g.lineCap = 'round';
      g.beginPath(); g.moveTo(X(ax), Y(ay)); g.lineTo(X(bx), Y(by)); g.stroke();
    }
    S.layers.terrain = tc;
  }

  /* ---------------- drawing primitives ---------------- */
  function mix(c1, c2, t) {
    const p = c => { c = c.replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join(''); return [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)]; };
    const a = p(c1), b = p(c2);
    return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')';
  }
  function stressColor(util) {
    const P = S.pal, a = Math.abs(util);
    if (a < 0.02) return P.wood;
    return mix(P.wood, util > 0 ? P.tension : P.compression, clamp(0.3 + 0.7 * a, 0, 1));
  }
  function beam(ax, ay, bx, by, size, fill, edge, alpha) {
    const w = Math.max(2, SIZE_W[size] * S.view.sc);
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.lineCap = 'round';
    ctx.strokeStyle = edge; ctx.lineWidth = w + 2;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.strokeStyle = fill; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    if (w >= 5) {
      const l = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / l * w * 0.2, ny = (bx - ax) / l * w * 0.2;
      ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = Math.max(1, w * 0.18);
      ctx.beginPath(); ctx.moveTo(ax + nx, ay + ny); ctx.lineTo(bx + nx, by + ny); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function deck(ax, ay, bx, by, fill, alpha) {
    if (bx < ax) { [ax, bx] = [bx, ax]; [ay, by] = [by, ay]; }
    const sc = S.view.sc, l = Math.hypot(bx - ax, by - ay) || 1;
    const d = Math.max(4, DECK_T * sc), nx = -(by - ay) / l * d, ny = (bx - ax) / l * d;
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.fillStyle = fill; ctx.strokeStyle = S.pal.woodEdge; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(bx + nx, by + ny); ctx.lineTo(ax + nx, ay + ny); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = 'rgba(70,40,20,.35)';
    const n = Math.floor(l / (0.6 * sc));
    for (let k = 1; k < n; k++) { const t = k / n, px = ax + (bx - ax) * t, py = ay + (by - ay) * t; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + nx, py + ny); ctx.stroke(); }
    ctx.strokeStyle = '#3b4045'; ctx.lineWidth = Math.max(2, 0.09 * sc); ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  function jointDot(x, y, ring) {
    const r = Math.max(3.5, 0.16 * S.view.sc);
    ctx.fillStyle = S.pal.steel; ctx.strokeStyle = S.pal.steelEdge; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = S.pal.steelEdge; ctx.beginPath(); ctx.arc(x, y, r * 0.3, 0, 7); ctx.fill();
    if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 7); ctx.stroke(); }
  }
  function anchorNormal(x, y) {
    const t = S.level.terrain; const ns = [];
    for (let i = 0; i < t.length - 1; i++) {
      const [ax, ay] = t[i], [bx, by] = t[i + 1];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, u = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1);
      if (Math.hypot(x - ax - u * dx, y - ay - u * dy) < 0.06) {
        if (Math.abs(dy) <= 0.25 * Math.abs(dx)) return [0, 1];
        const l = Math.sqrt(l2); ns.push([-dy / l, dx / l]);
      }
    }
    if (!ns.length) return [0, 1];
    const nx = ns.reduce((s, n) => s + n[0], 0), ny = ns.reduce((s, n) => s + n[1], 0), l = Math.hypot(nx, ny) || 1;
    return [nx / l, ny / l];
  }
  function drawAnchor(a, used) {
    const sc = S.view.sc, [nx, ny] = anchorNormal(a.x, a.y);
    const px = -ny, py = nx;                // along the surface
    const depth = a.anchor === 'roller' ? 0.5 : 0.7, half = 0.42;
    const P = (u, v) => [X(a.x - nx * u + px * v), Y(a.y - ny * u + py * v)];
    ctx.fillStyle = '#ef7d1a'; ctx.strokeStyle = '#4d2600'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(...P(0, 0)); ctx.lineTo(...P(depth, -half)); ctx.lineTo(...P(depth, half)); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (a.anchor === 'roller') {
      ctx.fillStyle = '#4d2600';
      [-0.22, 0.22].forEach(v => { const [cx, cy] = P(depth + 0.13, v); ctx.beginPath(); ctx.arc(cx, cy, Math.max(2, 0.12 * sc), 0, 7); ctx.fill(); });
    }
    ctx.strokeStyle = '#4d2600'; ctx.lineWidth = 2;
    const e = a.anchor === 'roller' ? depth + 0.27 : depth;
    ctx.beginPath(); ctx.moveTo(...P(e, -half - 0.12)); ctx.lineTo(...P(e, half + 0.12)); ctx.stroke();
    jointDot(X(a.x), Y(a.y), used ? null : 'rgba(239,125,26,.55)');
  }
  function drawTruck(xr, yr, xf, yf, label, alpha) {
    const sc = S.view.sc, ang = Math.atan2(yf - yr, xf - xr);
    ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(X(xr), Y(yr)); ctx.rotate(-ang); ctx.scale(sc, -sc);
    const rect = (x0, y0, x1, y1, f, s) => { ctx.fillStyle = f; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); if (s) { ctx.strokeStyle = s; ctx.lineWidth = 0.05; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); } };
    rect(-1.5, 0.2, 5.35, 0.55, '#2b3136');
    rect(-1.5, 0.55, 3.3, 3.1, '#f7f7f4', '#2b3136');
    rect(-1.5, 0.95, 3.3, 1.25, '#0b6e4f');
    ctx.fillStyle = '#d9483b'; ctx.strokeStyle = '#2b3136'; ctx.lineWidth = 0.05;
    ctx.beginPath(); ctx.moveTo(3.45, 0.55); ctx.lineTo(5.35, 0.55); ctx.lineTo(5.35, 1.7); ctx.lineTo(4.95, 2.55); ctx.lineTo(3.45, 2.55); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#bfe3f2'; ctx.beginPath(); ctx.moveTo(4.15, 1.6); ctx.lineTo(5.2, 1.6); ctx.lineTo(4.88, 2.3); ctx.lineTo(4.15, 2.3); ctx.closePath(); ctx.fill();
    rect(5.2, 0.8, 5.4, 1.0, '#ffd75e');
    [0, 4].forEach(x => {
      ctx.fillStyle = '#1d2226'; ctx.beginPath(); ctx.arc(x, 0, WHEEL_R, 0, 7); ctx.fill();
      ctx.fillStyle = '#9aa3aa'; ctx.beginPath(); ctx.arc(x, 0, WHEEL_R * 0.45, 0, 7); ctx.fill();
    });
    ctx.restore();
    // label drawn in screen pixels so small fonts stay sharp
    const c = Math.cos(ang), s = Math.sin(ang);
    const lx = xr + 0.9 * c - 2.05 * s, ly = yr + 0.9 * s + 2.05 * c;
    ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(X(lx), Y(ly)); ctx.rotate(-ang);
    ctx.fillStyle = '#17212b'; ctx.font = '800 ' + Math.max(10, Math.round(0.95 * sc)) + 'px ' + S.font;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }
  let placed = [];
  // labels are stored as corner lists, so tilted member tags are tested by their true shape
  const rectPts = r => r.pts || [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
  function polysOverlap(A, B) {
    for (const P of [A, B]) {
      for (let i = 0; i < P.length; i++) {
        const [x1, y1] = P[i], [x2, y2] = P[(i + 1) % P.length];
        const nx = y2 - y1, ny = x1 - x2;
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (const [x, y] of A) { const d = x * nx + y * ny; if (d < a0) a0 = d; if (d > a1) a1 = d; }
        for (const [x, y] of B) { const d = x * nx + y * ny; if (d < b0) b0 = d; if (d > b1) b1 = d; }
        if (a1 <= b0 || b1 <= a0) return false;   // a gap on this axis: no overlap
      }
    }
    return true;
  }
  function overlaps(r) { const P = rectPts(r); return placed.some(q => polysOverlap(P, rectPts(q))); }
  // tries a few spots around (ax, ay); skips the label if all are taken
  function pillNear(ax, ay, text, border, bold) {
    ctx.font = (bold ? '700 ' : '600 ') + '13px ' + S.font;
    const w = ctx.measureText(text).width + 12, h = 20;
    const spots = [[9, -13], [-w - 9, -13], [9, 15], [-w - 9, 15], [-w / 2, -30], [-w / 2, 30], [-w / 2, 0]];
    for (const [dx, dy] of spots) {
      const r = { x: ax + dx, y: ay + dy - h / 2, w, h };
      if (!overlaps(r)) { placed.push(r); pill(r.x, ay + dy, text, border, bold); return true; }
    }
    return false;
  }
  function pill(x, y, text, border, bold) {
    ctx.font = (bold ? '700 ' : '600 ') + '13px ' + S.font;
    const w = ctx.measureText(text).width + 12, h = 20;
    ctx.fillStyle = S.pal.card; ctx.strokeStyle = border; ctx.lineWidth = 2;
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y - h / 2, w, h, 6); else ctx.rect(x, y - h / 2, w, h);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = S.pal.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 6, y + 1);
    return w;
  }
  function utilColor(u) { return u >= 1 ? '#c62d1f' : u >= 0.8 ? '#e0701b' : u >= 0.5 ? '#d4a20b' : '#5b8c6e'; }

  /* ---------------- positions while testing ---------------- */
  function displayPos(j) {
    const t = S.test, J = S.design.joints;
    if ((S.mode === 'test' || (S.mode === 'inspect' && S.result && S.result.unstable)) && t && t.sim) { const p = t.sim.P[j]; return [p.x, p.y]; }
    if (S.mode === 'inspect' && t && t.inspectState) {
      const u = t.inspectState.u; return [J[j].x + u[2 * j] * S.exag, J[j].y + u[2 * j + 1] * S.exag];
    }
    return [J[j].x, J[j].y];
  }
  // y of the road surface under x, following the displayed road
  function roadSurface(x, an) {
    const J = S.design.joints;
    if (an && an.road && an.road.ok) {
      const path = an.road.path;
      for (let s = 0; s < path.length - 1; s++) {
        const a = path[s], b = path[s + 1];
        if (x >= J[a].x - 1e-9 && x <= J[b].x + 1e-9) {
          const [ax, ay] = displayPos(a), [bx, by] = displayPos(b);
          const u = clamp((x - J[a].x) / (J[b].x - J[a].x), 0, 1);
          return [ax + (bx - ax) * u, ay + (by - ay) * u];
        }
      }
    }
    // on the banks
    let best = null;
    const t = S.level.terrain;
    for (let i = 0; i < t.length - 1; i++) {
      const [ax, ay] = t[i], [bx, by] = t[i + 1];
      if (x >= Math.min(ax, bx) && x <= Math.max(ax, bx) && Math.abs(bx - ax) > 1e-9) {
        const y = ay + (by - ay) * (x - ax) / (bx - ax);
        if (best == null || y > best) best = y;
      }
    }
    return [x, best == null ? 0 : best];
  }

  /* ---------------- testing ---------------- */
  function startTest() {
    if (S.mode === 'test') return;
    const d = S.design, L = S.level;
    hideTip();
    if (!d.members.length) return toast('Build a bridge first. Start with the Road tool.');
    const an = new E.Analysis(d, L);
    if (!an.road.ok) {
      const lab = E.makeLabels(d).joint[an.road.at];
      S.pulse = { joint: an.road.at, until: S.time + 2.5 };
      return toast(an.road.reason === 'fork'
        ? 'The road splits at ' + lab + '. A truck can only follow one road.'
        : 'The road does not reach the right bank yet. Use the Road tool to join it up' + (an.road.path.length > 1 ? ' from ' + lab : '') + '.');
    }
    const cap = an.stable ? an.capacity(L.truckMass) : null;
    const J = d.joints;
    const t = {
      an0: an, an, cap, labels: E.makeLabels(d), removed: new Set(), breaks: [],
      xStart: J[L.roadStart].x - 1.5, xEnd: J[L.roadEnd].x + E.TRUCK.wheelbase + 2.5,
      v: 4.5, phase: 'drive', cooldown: 0, ctime: 0, st: an.stable ? an.state(J[L.roadStart].x - 1.5, L.truckMass) : null,
      acc: 0, splashes: [], firstFail: null, inspectState: null
    };
    t.x = t.xStart;
    t.sim = buildSim(t);
    S.test = t;
    S.mode = 'test';
    S.result = null;
    $('resultCard').hidden = true;
    if (!an.stable) {
      t.firstFail = { type: 'unstable', joints: an.unstableJoints.slice() };
      startCollapse(t);
    }
    updateButtons();
  }
  function buildSim(t) {
    const J = S.design.joints;
    const P = J.map((j, i) => ({ x: j.x, y: j.y, px: j.x, py: j.y, fixed: !!j.anchor, kin: true, float: true, joint: i }));
    t.st && J.forEach((j, i) => { P[i].x = P[i].px = j.x + t.st.u[2 * i] * S.exag; P[i].y = P[i].py = j.y + t.st.u[2 * i + 1] * S.exag; });
    return { P, sticks: [], frags: [], wheels: null, collapsed: false };
  }
  function syncKinematic(t) {
    const J = S.design.joints, P = t.sim.P;
    for (let j = 0; j < J.length; j++) {
      const p = P[j];
      if (p.fixed) continue;
      if (t.an.deg[j] > 0 && t.st) {
        const nx = J[j].x + t.st.u[2 * j] * S.exag, ny = J[j].y + t.st.u[2 * j + 1] * S.exag;
        p.px = p.x; p.py = p.y; p.x = nx; p.y = ny; p.kin = true;
      } else if (p.kin) { p.kin = false; }
    }
  }
  function overloaded(st, an) {
    let worst = -1, w = 1 + 1e-9;
    for (let i = 0; i < st.util.length; i++) if (an.active[i] && Math.abs(st.util[i]) > w) { w = Math.abs(st.util[i]); worst = i; }
    return worst;
  }
  function breakMember(t, i, st) {
    const d = S.design, m = d.members[i], caps = t.an.caps[i];
    const cause = st.N[i] >= 0 ? caps.causeT : caps.causeC;
    const info = { member: i, x: t.x, cause, N: st.N[i] };
    t.breaks.push(info);
    if (!t.firstFail) t.firstFail = Object.assign({ type: 'break' }, info);
    // two broken halves dangle from the joints
    const P = t.sim.P, A = P[m.a], B = P[m.b];
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    [[m.a, 0.46], [m.b, 0.54]].forEach(([j, f]) => {
      const q = { x: A.x + (B.x - A.x) * f, y: A.y + (B.y - A.y) * f, float: true };
      const kick = (Math.random() - 0.5) * 0.03;
      q.px = q.x + kick; q.py = q.y - 0.01;
      P.push(q);
      t.sim.frags.push({ p: j, q: P.length - 1, L: Math.hypot(q.x - P[j].x, q.y - P[j].y), size: m.size, road: m.road, member: i });
    });
    void mx; void my;
    t.removed.add(i);
    t.an = new E.Analysis(d, S.level, t.removed);
    t.cooldown = 0.35;
    if (!t.an.stable || !t.an.road.ok) startCollapse(t);
    else t.st = t.an.state(t.x, S.level.truckMass);
  }
  function startCollapse(t) {
    t.phase = 'collapse'; t.ctime = 0;
    const d = S.design, P = t.sim.P, rnd = seeded(31);
    d.joints.forEach((j, i) => {
      const p = P[i];
      if (j.anchor === 'roller') { p.fixed = false; p.y += 0.06; p.py = p.y; }
      if (p.fixed) return;
      p.kin = false;
      p.px = p.x + (rnd() - 0.5) * 0.004; p.py = p.y + (rnd() - 0.5) * 0.002;
    });
    t.sim.sticks = [];
    d.members.forEach((m, i) => {
      if (!t.an.active[i]) return;
      t.sim.sticks.push({ p: m.a, q: m.b, L: Math.hypot(P[m.b].x - P[m.a].x, P[m.b].y - P[m.a].y), member: i, road: m.road });
    });
    // the truck becomes two wheels joined by its chassis
    const xr = t.x - E.TRUCK.wheelbase, xf = t.x;
    const [rx, ry] = roadSurface(xr, t.an0), [fx, fy] = roadSurface(xf, t.an0);
    const h = 1 / 120, onBridge = t.x > S.design.joints[S.level.roadStart].x - 0.3;
    const vv = onBridge ? t.v * h : 0;
    t.sim.wheels = [
      { x: rx, y: ry + WHEEL_R, px: rx - vv, py: ry + WHEEL_R, float: false, r: WHEEL_R },
      { x: fx, y: fy + WHEEL_R, px: fx - vv, py: fy + WHEEL_R, float: false, r: WHEEL_R }
    ];
    t.sim.wb = Math.hypot(fx - rx, fy - ry) || E.TRUCK.wheelbase;
    t.sim.collapsed = true;
  }
  function collideGround(p, r) {
    if (p.y > 0.6 + r) return false;
    const n = nearestGround(p.x, p.y), inside = insideTerrain(p.x, p.y);
    if (!inside && n.d >= r) return false;
    let nx = n.nx, ny = n.ny;
    if (n.d > 1e-9) { nx = (p.x - n.cx) / n.d; ny = (p.y - n.cy) / n.d; if (inside) { nx = -nx; ny = -ny; } }
    const vx = p.x - p.px, vy = p.y - p.py;
    p.x = n.cx + nx * r; p.y = n.cy + ny * r;
    p.px = p.x - vx * 0.55; p.py = p.y - vy * 0.2;
    return true;
  }
  function integrate(p, h, W) {
    let vx = p.x - p.px, vy = p.y - p.py;
    p.px = p.x; p.py = p.y;
    let ay = -G;
    if (p.y < W) {
      const depth = Math.min(1, (W - p.y) / 0.4);
      ay += (p.float ? 2.1 : 0.55) * G * depth;
      vx *= 0.94; vy *= 0.9;
    }
    p.x += vx; p.y += vy + ay * h * h;
  }
  function satisfy(a, b, L) {
    const wa = (a.fixed || a.kin) ? 0 : 1, wb = (b.fixed || b.kin) ? 0 : 1;
    if (wa + wb === 0) return;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-9;
    const k = (d - L) / d / (wa + wb);
    a.x += dx * k * wa; a.y += dy * k * wa; b.x -= dx * k * wb; b.y -= dy * k * wb;
  }
  function splash(t, x, y, n) {
    for (let i = 0; i < n; i++) t.splashes.push({ x, y, vx: (Math.random() - 0.5) * 5, vy: 2 + Math.random() * 4, life: 0.8 + Math.random() * 0.5 });
  }
  function stepSim(t, h) {
    const sim = t.sim, P = sim.P, W = S.level.water;
    for (const p of P) {
      if (p.fixed || p.kin) continue;
      const wasAbove = p.y > W;
      integrate(p, h, W);
      if (wasAbove && p.y <= W && (p.py - p.y) > 0.02) splash(t, p.x, W, 3);
    }
    const wh = sim.wheels;
    if (wh) wh.forEach(w => {
      const wasAbove = w.y > W;
      integrate(w, h, W);
      if (wasAbove && w.y <= W) splash(t, w.x, W, 14);
    });
    for (let it = 0; it < 14; it++) {
      for (const s of sim.sticks) satisfy(P[s.p], P[s.q], s.L);
      for (const f of sim.frags) satisfy(P[f.p], P[f.q], f.L);
      if (wh) satisfy(wh[0], wh[1], sim.wb);
    }
    for (const p of P) if (!p.fixed && !p.kin) collideGround(p, 0.06);
    if (wh) {
      const roadX0 = S.design.joints[S.level.roadStart].x;
      const target = (wh[1].x < roadX0 - 0.2) ? 0 : t.v * Math.max(0, 1 - t.ctime / 1.4);
      wh.forEach(w => {
        let sup = collideGround(w, w.r);
        for (const s of sim.sticks) {
          if (!s.road) continue;
          let A = P[s.p], B = P[s.q];
          if (B.x < A.x) { const tmp = A; A = B; B = tmp; }
          const dx = B.x - A.x, dy = B.y - A.y, l = Math.hypot(dx, dy) || 1e-9;
          const nx = -dy / l, ny = dx / l;
          const u = ((w.x - A.x) * dx + (w.y - A.y) * dy) / (l * l);
          const sd = (w.x - A.x) * nx + (w.y - A.y) * ny;
          if (u >= -0.02 && u <= 1.02 && sd < w.r && sd > -0.7) {
            w.x += nx * (w.r - sd); w.y += ny * (w.r - sd);
            const vy = w.y - w.py; if (vy < 0) w.py = w.y - vy * 0.2;
            sup = true;
          }
        }
        if (sup) { const vx = w.x - w.px; w.px = w.x - (vx + (target * h - vx) * 0.08); }
      });
    }
    for (let i = t.splashes.length - 1; i >= 0; i--) {
      const s = t.splashes[i];
      s.vy -= G * h; s.x += s.vx * h; s.y += s.vy * h; s.life -= h;
      if (s.life <= 0 || s.y < W - 0.5) t.splashes.splice(i, 1);
    }
  }
  function updateTest(dt) {
    const t = S.test, M = S.level.truckMass;
    if (!t) return;
    const h = 1 / 120;
    if (t.phase === 'drive') {
      if (t.cooldown > 0) t.cooldown -= dt;
      else if (t.an.stable && t.an.road.ok) {
        const xPrev = t.x, xNew = Math.min(t.xEnd, t.x + t.v * dt);
        let stopAt = null;
        if (!t.an._crit) t.an._crit = t.an.criticalPositions();
        for (const p of t.an._crit) {
          if (p > xPrev + 1e-9 && p <= xNew + 1e-9 && overloaded(t.an.state(p, M), t.an) >= 0) { stopAt = p; break; }
        }
        t.x = stopAt != null ? stopAt : xNew;
        const st = t.an.state(t.x, M);
        const over = overloaded(st, t.an);
        if (over >= 0) breakMember(t, over, st);
        else t.st = st;
        if (t.phase === 'drive' && t.x >= t.xEnd - 1e-9) { syncKinematic(t); finishTest(true); return; }
      }
      if (t.phase === 'drive') syncKinematic(t);
    } else if (t.phase === 'collapse') {
      t.ctime += dt;
      if (t.ctime > 4.6) { finishTest(false); return; }
    }
    t.acc += dt;
    let n = 0;
    while (t.acc >= h && n < 10) { stepSim(t, h); t.acc -= h; n++; }
    if (n === 10) t.acc = 0;
    updateSliderFromTest();
  }
  function finishTest(passed) {
    const t = S.test, L = S.level, tot = E.totals(S.design);
    t.phase = 'done';
    const cap = t.cap;
    const res = {
      passed: passed && !t.breaks.length,
      unstable: !t.an0.stable,
      maxLoad: cap ? cap.maxLoad : 0,
      mass: tot.mass, cost: tot.cost, members: tot.members, joints: tot.joints,
      govern: cap ? cap.govern : null,
      firstFail: t.firstFail, labels: t.labels,
      budget: L.budget, truckMass: L.truckMass
    };
    res.eff = res.maxLoad / tot.mass;
    res.budgetOk = tot.cost <= L.budget + 1e-6;
    res.stars = [res.passed, res.passed && res.budgetOk, res.passed && res.eff >= L.effTarget];
    if (cap) {
      let bj = -1, bv = 0;
      cap.jointEnv.forEach((v, j) => { if (v > bv) { bv = v; bj = j; } });
      res.busiest = { joint: bj, load: bv };
    }
    S.result = res;
    const prog = store.get('progress', {});
    const p = prog[L.id] || { stars: [false, false, false], bestEff: 0 };
    p.stars = p.stars.map((s, i) => s || res.stars[i]);
    if (res.passed) p.bestEff = Math.max(p.bestEff || 0, res.eff);
    prog[L.id] = p; store.set('progress', prog);
    // inspect view
    S.mode = 'inspect';
    let x = t.x;
    if (res.govern && res.govern.pos != null) x = res.govern.pos;
    if (t.firstFail && t.firstFail.x != null) x = t.firstFail.x;
    if (res.passed && res.govern && res.govern.pos != null) x = res.govern.pos;
    setInspect(clamp(x, t.xStart, t.xEnd));
    renderResult(); renderBrief(); renderInvestigation(); updateButtons();
  }
  function setInspect(x) {
    const t = S.test; if (!t) return;
    S.inspectX = x;
    t.inspectState = t.an0.stable ? t.an0.state(x, S.level.truckMass) : null;
    const sl = $('posSlider');
    sl.value = Math.round((x - t.xStart) / (t.xEnd - t.xStart) * 1000);
    $('posLabel').textContent = (x).toFixed(1) + ' m';
  }
  function updateSliderFromTest() {
    const t = S.test; if (!t || S.mode !== 'test') return;
    $('posSlider').value = Math.round((t.x - t.xStart) / (t.xEnd - t.xStart) * 1000);
    $('posLabel').textContent = t.x.toFixed(1) + ' m';
  }
  function exitTest() {
    S.mode = 'edit'; S.test = null; hideTip();
    updateButtons();
  }

  /* ---------------- main draw ---------------- */
  function draw() {
    const v = S.view, P = S.pal, L = S.level, sc = v.sc;
    buildLayers();
    ctx.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
    ctx.drawImage(S.layers.bg, 0, 0, v.W, v.H);
    // water body with gentle waves
    const wy = Y(L.water);
    const wg = ctx.createLinearGradient(0, wy, 0, v.H);
    wg.addColorStop(0, P.water0); wg.addColorStop(1, P.water1);
    ctx.fillStyle = wg; ctx.fillRect(0, wy, v.W, v.H - wy);
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      const yy = wy + 4 + k * 0.5 * sc;
      for (let px = 0; px <= v.W; px += 6) { const y = yy + Math.sin(px * 0.05 + S.time * (1.4 + k * 0.3) + k * 2) * 1.6; px ? ctx.lineTo(px, y) : ctx.moveTo(px, y); }
      ctx.stroke();
    }
    drawZones();
    if (S.mode === 'edit') drawGrid();
    drawBridge();
    // submerged tint, then the ground in front
    ctx.fillStyle = P.dark ? 'rgba(13,45,59,.45)' : 'rgba(29,91,117,.35)';
    ctx.fillRect(0, wy, v.W, v.H - wy);
    ctx.drawImage(S.layers.terrain, 0, 0, v.W, v.H);
    // anchors
    const deg = E.jointDegrees(S.design);
    S.design.joints.forEach((j, i) => { if (j.anchor) drawAnchor(Object.assign({}, j, displayAnchor(i)), deg[i] > 0); });
    drawRuler();
    drawOverlays();
  }
  function displayAnchor(i) {
    const [x, y] = displayPos(i); const j = S.design.joints[i];
    return { x: j.x, y: j.y, dx: x, dy: y };
  }
  function drawZones() {
    const L = S.level, v = S.view;
    L.zones.forEach(z => {
      const x0 = X(z.x0), x1 = X(z.x1), y0 = Y(z.y1), y1 = Y(z.y0);
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
      ctx.fillStyle = 'rgba(214,60,40,.10)'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = 'rgba(214,60,40,.32)'; ctx.lineWidth = 2;
      for (let s = -v.H; s < v.W + v.H; s += 14) { ctx.beginPath(); ctx.moveTo(s, y0 - 2); ctx.lineTo(s + (y1 - y0) + 4, y1 + 2); ctx.stroke(); }
      ctx.restore();
      ctx.setLineDash([7, 5]); ctx.strokeStyle = 'rgba(200,45,30,.85)'; ctx.lineWidth = 1.5;
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0); ctx.setLineDash([]);
      const top = Math.max(y0, 6), bot = Math.min(y1, v.H - 6);
      if (bot - top > 24) {
        ctx.font = '700 13px ' + S.font;
        const tw = ctx.measureText(z.label).width;
        const maxW = x1 - x0 - 12;
        if (maxW > 60) {
          const lines = tw > maxW ? splitLabel(z.label, maxW) : [z.label];
          const ty = (top + bot) / 2 - (lines.length - 1) * 9;
          lines.forEach((ln, k) => {
            const w = ctx.measureText(ln).width + 12;
            const cx = (x0 + x1) / 2 - w / 2, cy = ty + k * 18;
            ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(cx, cy - 10, w, 19);
            ctx.fillStyle = '#9b2416'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
            ctx.fillText(ln, cx + 6, cy);
          });
        }
      }
    });
  }
  function splitLabel(text, maxW) {
    const words = text.split(' '), lines = []; let cur = '';
    words.forEach(w => { const tryL = cur ? cur + ' ' + w : w; if (ctx.measureText(tryL).width > maxW && cur) { lines.push(cur); cur = w; } else cur = tryL; });
    if (cur) lines.push(cur);
    return lines;
  }
  function drawGrid() {
    const v = S.level.view, P = S.pal;
    ctx.fillStyle = P.grid;
    const r = S.view.sc > 26 ? 1.6 : 1.2;
    for (let x = Math.ceil(v.x0); x <= v.x1; x++) {
      for (let y = Math.ceil(v.y0); y <= v.y1; y++) {
        ctx.beginPath(); ctx.arc(X(x), Y(y), (x % 5 === 0 && y % 5 === 0) ? r + 0.8 : r, 0, 7); ctx.fill();
      }
    }
  }
  // signed force (N, + pulled) and use of its limit, for whatever the picture is showing
  function memberLoad(i) {
    const t = S.test;
    if (S.mode === 'test' && t && t.st && t.an.active[i] && t.phase !== 'collapse') return { N: t.st.N[i], u: t.st.util[i] };
    if (S.mode === 'inspect' && t && t.inspectState) return { N: t.inspectState.N[i], u: t.inspectState.util[i] };
    if (S.mode === 'edit' && S.live && S.liveData && S.liveData.cap) {
      const c = S.liveData.cap, caps = S.liveData.an.caps[i];
      const uT = c.envT[i] / caps.Teff, uC = c.envC[i] / caps.Ceff;
      return uT >= uC ? { N: c.envT[i], u: uT } : { N: -c.envC[i], u: -uC };
    }
    if (S.mode === 'edit' && S.live && S.liveData && S.liveData.st) return { N: S.liveData.st.N[i], u: S.liveData.st.util[i] };
    return null;
  }
  // thicker line = bigger force, on one fixed scale so the same force always looks the same
  function forceWidth(N) { return 1.5 + 10.5 * Math.sqrt(Math.min(Math.abs(N), 600e3) / E.JOINT.cap); }
  const liveMembers = () => S.live && (S.liveView === 'members' || S.liveView === 'both');
  const liveJoints = () => S.live && (S.liveView === 'joints' || S.liveView === 'both');
  // compact label lying along the member, centred on it; the shortest text that fits is used
  function memberTag(x1, y1, x2, y2, options, fill) {
    let ang = Math.atan2(y2 - y1, x2 - x1);
    if (ang > Math.PI / 2 + 1e-6) ang -= Math.PI;
    if (ang <= -Math.PI / 2 + 1e-6) ang += Math.PI;
    const room = Math.hypot(x2 - x1, y2 - y1) - 2 * (Math.max(3.5, 0.16 * S.view.sc) + 3);
    ctx.font = '700 11px ' + S.font;
    const txt = options.find(o => ctx.measureText(o).width + 10 <= room);
    if (!txt) return;
    const w = ctx.measureText(txt).width + 10, h = 15;
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    const c = Math.abs(Math.cos(ang)), sn = Math.abs(Math.sin(ang));
    // rotated label's footprint, shrunk a little so neighbours along a chord can sit close
    const bw = w * c + h * sn, bh = w * sn + h * c;
    // the tag's real corners, inset a little so tags that only touch at a corner both stay
    const ca = Math.cos(ang), sa = Math.sin(ang), hw = w / 2 - 2, hh = h / 2 - 3;
    const r = { pts: [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([u, v]) => [cx + u * ca - v * sa, cy + u * sa + v * ca]) };
    void bw; void bh;
    if (overlaps(r)) return;
    placed.push(r);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(ang);
    ctx.fillStyle = fill; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, 7.5); else ctx.rect(-w / 2, -h / 2, w, h);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(txt, 0, 0.5);
    ctx.restore();
  }
  function memberUtil(i) {
    const t = S.test;
    if (S.mode === 'test' && t && t.st && t.an.active[i]) return t.st.util[i];
    if (S.mode === 'inspect' && t && t.inspectState) return t.inspectState.util[i];
    if (S.mode === 'edit' && S.liveData && S.liveData.cap) {
      const c = S.liveData.cap, caps = S.liveData.an.caps[i];
      const uT = c.envT[i] / caps.Teff, uC = c.envC[i] / caps.Ceff;
      return uT >= uC ? uT : -uC;
    }
    if (S.mode === 'edit' && S.liveData && S.liveData.st) return S.liveData.st.util[i];
    return 0;
  }
  function drawBridge() {
    const d = S.design, P = S.pal, t = S.test;
    const colored = S.mode !== 'edit' || (liveMembers() && S.liveData && S.liveData.an.stable);
    const flash = 0.5 + 0.5 * Math.sin(S.time * 10);
    const hoverM = S.hover && S.hover.type === 'member' ? S.hover.i : -1;
    const drawM = (onlyRoad) => d.members.forEach((m, i) => {
      if (!!m.road !== onlyRoad) return;
      if ((S.mode === 'test') && t && t.removed.has(i)) return;
      const [ax, ay] = displayPos(m.a), [bx, by] = displayPos(m.b);
      if (m.road) deck(X(ax), Y(ay), X(bx), Y(by), '#b98a55');
      else beam(X(ax), Y(ay), X(bx), Y(by), m.size, P.wood, P.woodEdge);
      if (i === hoverM && S.mode === 'edit' && S.tool !== 'move') {
        ctx.strokeStyle = S.tool === 'delete' ? 'rgba(198,45,31,.95)' : 'rgba(255,199,44,.9)'; ctx.lineWidth = Math.max(2, SIZE_W[m.size] * S.view.sc) + 7; ctx.globalAlpha = 0.5;
        ctx.beginPath(); ctx.moveTo(X(ax), Y(ay)); ctx.lineTo(X(bx), Y(by)); ctx.stroke(); ctx.globalAlpha = 1;
      }
    });
    drawM(true);
    drawTruckLayer();
    drawM(false);
    if (colored) d.members.forEach((m, i) => {
      if (S.mode === 'test' && t && t.removed.has(i)) return;
      const ld = memberLoad(i);
      if (!ld || Math.abs(ld.N) < 500) return;
      const [ax, ay] = displayPos(m.a), [bx, by] = displayPos(m.b);
      let x1 = X(ax), y1 = Y(ay), x2 = X(bx), y2 = Y(by);
      // stop short of the joint plates so the joints stay readable
      const l = Math.hypot(x2 - x1, y2 - y1) || 1, trim = Math.min(l * 0.3, Math.max(3.5, 0.16 * S.view.sc) + 2);
      const ux = (x2 - x1) / l, uy = (y2 - y1) / l;
      x1 += ux * trim; y1 += uy * trim; x2 -= ux * trim; y2 -= uy * trim;
      const w = forceWidth(ld.N), au = Math.abs(ld.u);
      ctx.lineCap = 'round';
      if (au >= 0.8) {
        // near its limit: hazard-yellow edge; past it: flashing
        ctx.strokeStyle = au > 1 + 1e-9 ? 'rgba(255,255,255,' + (0.4 + 0.6 * flash) + ')' : '#ffc72c';
        ctx.lineWidth = w + 6;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      ctx.strokeStyle = ld.N > 0 ? P.tension : P.compression;
      ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    });
    // broken halves
    if (S.mode === 'test' && t) {
      t.sim.frags.forEach(f => {
        const a = t.sim.P[f.p], b = t.sim.P[f.q];
        if (f.road) deck(X(a.x), Y(a.y), X(b.x), Y(b.y), '#b98a55');
        else beam(X(a.x), Y(a.y), X(b.x), Y(b.y), f.size, '#e2b07a', P.woodEdge);
      });
    }
    // joints
    const deg = E.jointDegrees(d);
    d.joints.forEach((j, i) => {
      if (j.anchor || !deg[i]) return;
      const [x, y] = displayPos(i);
      jointDot(X(x), Y(y), null);
    });
    if (S.mode === 'edit' && actionable(S.hover) && S.hover.type === 'joint') {
      const [x, y] = displayPos(S.hover.j);
      ctx.strokeStyle = S.tool === 'delete' ? 'rgba(198,45,31,.95)' : 'rgba(19,128,79,.95)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(x), Y(y), Math.max(3.5, 0.16 * S.view.sc) + 5, 0, 7); ctx.stroke();
    }
    // unstable joints
    let unstable = null;
    if (S.mode === 'test' && t && t.firstFail && t.firstFail.type === 'unstable') unstable = t.firstFail.joints;
    if (S.mode === 'inspect' && S.result && S.result.unstable) unstable = t.an0.unstableJoints;
    if (S.mode === 'edit' && S.live && S.liveData && !S.liveData.an.stable) unstable = S.liveData.an.unstableJoints;
    if (unstable) unstable.forEach(j => {
      const [x, y] = displayPos(j);
      ctx.strokeStyle = 'rgba(198,45,31,' + (0.5 + 0.5 * flash) + ')'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(x), Y(y), 12 + 4 * flash, 0, 7); ctx.stroke();
    });
    if (S.pulse && S.time < S.pulse.until && S.pulse.joint != null && S.design.joints[S.pulse.joint]) {
      const j = S.design.joints[S.pulse.joint];
      ctx.strokeStyle = 'rgba(255,199,44,' + (0.5 + 0.5 * flash) + ')'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(X(j.x), Y(j.y), 14 + 5 * flash, 0, 7); ctx.stroke();
    }
  }
  function drawTruckLayer() {
    const t = S.test, L = S.level;
    const label = (L.truckMass / 1000) + ' t';
    if (S.mode === 'test' && t) {
      if (t.sim.wheels) {
        const [r, f] = t.sim.wheels;
        drawTruck(r.x, r.y, f.x, f.y, label);
      } else {
        const [rx, ry] = roadSurface(t.x - E.TRUCK.wheelbase, t.an0), [fx, fy] = roadSurface(t.x, t.an0);
        drawTruck(rx, ry + WHEEL_R, fx, fy + WHEEL_R, label);
      }
      ctx.fillStyle = 'rgba(225,244,255,.95)';
      t.splashes.forEach(s => { ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), Math.max(1.5, 0.08 * S.view.sc), 0, 7); ctx.fill(); });
    } else if (S.mode === 'inspect' && t && t.an0.stable) {
      const x = S.inspectX;
      const [rx, ry] = roadSurface(x - E.TRUCK.wheelbase, t.an0), [fx, fy] = roadSurface(x, t.an0);
      drawTruck(rx, ry + WHEEL_R, fx, fy + WHEEL_R, label);
    } else if (S.mode === 'inspect' && t && t.sim.wheels) {
      const [r, f] = t.sim.wheels;
      drawTruck(r.x, r.y, f.x, f.y, label);
    } else if (S.mode === 'edit') {
      const J = S.design.joints, x0 = J[L.roadStart].x;
      drawTruck(x0 - 1.4 - E.TRUCK.wheelbase, WHEEL_R, x0 - 1.4, WHEEL_R, label, 0.95);
    }
  }
  function drawRuler() {
    const L = S.level, J = S.design.joints, a = J[L.roadStart].x, b = J[L.roadEnd].x;
    const y = Y(L.view.y0) - 16;
    ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.fillStyle = 'rgba(255,255,255,.95)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(X(a), y); ctx.lineTo(X(b), y); ctx.stroke();
    for (let x = a; x <= b + 1e-9; x++) {
      const big = (x - a) % 4 === 0;
      ctx.beginPath(); ctx.moveTo(X(x), y - (big ? 6 : 3)); ctx.lineTo(X(x), y + (big ? 6 : 3)); ctx.stroke();
    }
    ctx.font = '600 13px ' + S.font; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    const txt = (b - a) + ' m span';
    const tw = ctx.measureText(txt).width + 10;
    ctx.fillStyle = 'rgba(23,33,43,.6)'; ctx.fillRect(X((a + b) / 2) - tw / 2, y - 26, tw, 18);
    ctx.fillStyle = '#fff'; ctx.fillText(txt, X((a + b) / 2), y - 10);
  }
  function drawOverlays() {
    const t = S.test, d = S.design;
    placed = [];
    // rubber band while drawing
    if (S.mode === 'edit' && S.drag && S.drag.type === 'line' && S.drag.moved) {
      const a = S.drag.a, b = S.drag.b, pl = S.drag.plan;
      const ok = pl && pl.ok;
      if (ok) {
        const road = S.tool === 'road';
        for (let i = 1; i < pl.chain.length; i++) {
          const p = pl.chain[i - 1], q = pl.chain[i];
          if (road) deck(X(p.x), Y(p.y), X(q.x), Y(q.y), '#b98a55', 0.6);
          else beam(X(p.x), Y(p.y), X(q.x), Y(q.y), S.size, S.pal.wood, S.pal.woodEdge, 0.6);
        }
        pl.chain.forEach(p => { if (p.j == null || p.j < 0) jointDot(X(p.x), Y(p.y)); });
      }
      ctx.setLineDash([6, 5]); ctx.lineWidth = 2; ctx.strokeStyle = ok ? '#13804f' : '#c62d1f';
      ctx.beginPath(); ctx.moveTo(X(a.x), Y(a.y)); ctx.lineTo(X(b.x), Y(b.y)); ctx.stroke(); ctx.setLineDash([]);
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const label = len.toFixed(1) + ' m';
      pill(X((a.x + b.x) / 2) + 8, Y((a.y + b.y) / 2) - 14, label, ok ? '#13804f' : '#c62d1f', true);
    }
    if (S.mode === 'edit' && S.drag && S.drag.type === 'move' && S.drag.to) {
      const j = S.drag.j, to = S.drag.to;
      d.members.forEach(m => {
        if (m.a !== j && m.b !== j) return;
        const o = d.joints[m.a === j ? m.b : m.a];
        ctx.setLineDash([6, 5]); ctx.strokeStyle = '#13804f'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(X(o.x), Y(o.y)); ctx.lineTo(X(to.x), Y(to.y)); ctx.stroke(); ctx.setLineDash([]);
      });
      jointDot(X(to.x), Y(to.y), '#13804f');
    }
    // snap marker
    if (S.mode === 'edit' && S.pointer && !S.drag && (S.tool === 'build' || S.tool === 'road')) {
      const s = snap(S.pointer);
      const ok = !pointProblem(s);
      ctx.strokeStyle = ok ? 'rgba(19,128,79,.9)' : 'rgba(198,45,31,.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(s.x), Y(s.y), 7, 0, 7); ctx.stroke();
    }
    // weakest point marker after the test
    if (S.mode === 'inspect' && S.result && S.result.govern && S.result.govern.member >= 0) {
      const g = S.result.govern, m = d.members[g.member];
      const [ax, ay] = displayPos(m.a), [bx, by] = displayPos(m.b);
      let cx = (ax + bx) / 2, cy = (ay + by) / 2;
      if (g.cause === 'joint' && g.joint != null) [cx, cy] = displayPos(g.joint);
      const fl = 0.5 + 0.5 * Math.sin(S.time * 5);
      ctx.strokeStyle = 'rgba(255,199,44,' + (0.6 + 0.4 * fl) + ')'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(X(cx), Y(cy), 16 + 4 * fl, 0, 7); ctx.stroke();
      const txt = 'Weakest: ' + (g.cause === 'joint' ? S.result.labels.joint[g.joint] : S.result.labels.member[g.member]);
      pillNear(X(cx), Y(cy) + 10, txt, '#e0a800', true);
    }
    // member loads, written along each member
    const memberMode = S.mode === 'edit' ? (liveMembers() && S.liveData && S.liveData.an.stable ? 'all' : 'off') : S.mloads;
    if (memberMode !== 'off' && !(S.mode === 'test' && t && t.phase !== 'drive')) {
      const labs = S.mode === 'edit' ? S.labels : t.labels;
      const peak = S.mode === 'edit' && S.liveData.cap ? 'peak ' : '';
      const list = [];
      d.members.forEach((m, i) => {
        if (S.mode === 'test' && t.removed.has(i)) return;
        const ld = memberLoad(i);
        if (ld) list.push({ i, ld });
      });
      list.sort((p, q) => Math.abs(q.ld.u) - Math.abs(p.ld.u));
      (memberMode === 'all' ? list : list.slice(0, 6)).forEach(o => {
        if (Math.abs(o.ld.N) < 500) {
          // a member carrying (almost) nothing still gets a tag, so students can spot zero-force members
          const m = d.members[o.i], [ax, ay] = displayPos(m.a), [bx, by] = displayPos(m.b);
          memberTag(X(ax), Y(ay), X(bx), Y(by), [labs.member[o.i] + ' · 0 kN', '0 kN', '0'], '#6b7570');
          return;
        }
        const m = d.members[o.i], [ax, ay] = displayPos(m.a), [bx, by] = displayPos(m.b);
        const kN = fmt.kN(o.ld.N), pc = fmt.pct(Math.abs(o.ld.u));
        memberTag(X(ax), Y(ay), X(bx), Y(by),
          [labs.member[o.i] + ' · ' + peak + kN + ' · ' + pc, labs.member[o.i] + ' · ' + kN + ' · ' + pc, kN + ' · ' + pc, kN],
          o.ld.N > 0 ? '#c4321f' : '#1d5cc4');
      });
    }
    // joint loads
    let jv = null, jan = null, jlab = null, jmode = 'off', jpeak = '';
    if ((S.mode === 'test' || S.mode === 'inspect') && t && S.loads !== 'off') {
      const st = S.mode === 'test' ? t.st : t.inspectState;
      jan = S.mode === 'test' ? t.an : t.an0;
      if (st && jan.stable && !(S.mode === 'test' && t.phase === 'collapse')) { jv = st.jointLoad; jlab = t.labels; jmode = S.loads; }
    } else if (S.mode === 'edit' && liveJoints() && S.liveData && S.liveData.an.stable) {
      jan = S.liveData.an; jlab = S.labels; jmode = 'all';
      if (S.liveData.cap) { jv = S.liveData.cap.jointEnv; jpeak = 'peak '; } else jv = S.liveData.st.jointLoad;
    }
    if (jv) {
      const list = [];
      d.joints.forEach((j, i) => { if (jan.deg[i] > 0) list.push({ i, v: jv[i] }); });
      list.sort((p, q) => q.v - p.v);
      (jmode === 'all' ? list : list.slice(0, 6)).forEach(o => {
        const [x, y] = displayPos(o.i);
        const u = o.v / E.JOINT.cap;
        if (S.mode === 'edit') { ctx.strokeStyle = utilColor(u); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(X(x), Y(y), Math.max(3.5, 0.16 * S.view.sc) + 4, 0, 7); ctx.stroke(); }
        pillNear(X(x), Y(y), jlab.joint[o.i] + ' · ' + jpeak + fmt.kN(o.v) + ' · ' + fmt.pct(u), utilColor(u));
      });
    }
  }

  /* ---------------- pointer input ---------------- */
  function snap(p) {
    const d = S.design; let best = -1, bd = 0.45;
    d.joints.forEach((j, i) => { const dd = Math.hypot(j.x - p.x, j.y - p.y); if (dd < bd) { bd = dd; best = i; } });
    if (best >= 0) return { x: d.joints[best].x, y: d.joints[best].y, j: best };
    const x = Math.round(p.x), y = Math.round(p.y);
    return { x, y, j: jointAt(x, y) };
  }
  function hitTest(sx, sy) {
    const d = S.design;
    let bj = -1, bd = 12;
    d.joints.forEach((j, i) => {
      const [x, y] = displayPos(i);
      const dd = Math.hypot(X(x) - sx, Y(y) - sy);
      if (dd < bd) { bd = dd; bj = i; }
    });
    const deg = E.jointDegrees(d);
    if (bj >= 0 && (deg[bj] > 0 || d.joints[bj].anchor)) return { type: 'joint', j: bj };
    let bm = -1, bmd = Infinity;
    d.members.forEach((m, i) => {
      if (S.mode === 'test' && S.test && S.test.removed.has(i)) return;
      const [ax, ay] = displayPos(m.a), [bx, by] = displayPos(m.b);
      const x1 = X(ax), y1 = Y(ay), x2 = X(bx), y2 = Y(by);
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
      const u = clamp(((sx - x1) * dx + (sy - y1) * dy) / l2, 0, 1);
      const dd = Math.hypot(sx - x1 - u * dx, sy - y1 - u * dy);
      const tol = Math.max(7, (m.road ? DECK_T : SIZE_W[m.size]) * S.view.sc / 2 + 4);
      if (dd < tol && dd < bmd) { bmd = dd; bm = i; }
    });
    if (bm >= 0) return { type: 'member', i: bm };
    return null;
  }
  function evPos(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  cv.addEventListener('pointerdown', e => {
    if (e.button === 2) return;
    const [sx, sy] = evPos(e);
    const p = toWorld(sx, sy);
    S.pointer = p; S.pointerScreen = [sx, sy];
    if (S.mode !== 'edit') { S.hover = hitTest(sx, sy); showTip(sx, sy); return; }
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    const hit = hitTest(sx, sy);
    if (S.tool === 'build' || S.tool === 'road') {
      const s = snap(p);
      S.drag = { type: 'line', a: s, b: s, moved: false, hit, plan: null };
    } else if (S.tool === 'move') {
      if (hit && hit.type === 'joint') {
        if (S.design.joints[hit.j].anchor) toast('Anchors are fixed to the ground and cannot move.');
        else S.drag = { type: 'move', j: hit.j, to: null };
      }
    } else if (S.tool === 'delete') {
      if (hit && hit.type === 'member') deleteMember(hit.i);
      else if (hit && hit.type === 'joint') deleteJoint(hit.j);
    }
    hideTip();
  });
  cv.addEventListener('pointermove', e => {
    const [sx, sy] = evPos(e);
    const p = toWorld(sx, sy);
    S.pointer = p; S.pointerScreen = [sx, sy];
    const dr = S.drag;
    if (dr && dr.type === 'line') {
      const s = snap(p);
      if (s.x !== dr.b.x || s.y !== dr.b.y) {
        dr.b = s;
        dr.moved = !(s.x === dr.a.x && s.y === dr.a.y);
        dr.plan = dr.moved ? planMember(dr.a, dr.b, S.tool === 'road') : null;
      }
      hideTip();
      return;
    }
    if (dr && dr.type === 'move') {
      const s = snap(p);
      dr.to = (s.j === dr.j) ? null : { x: s.x, y: s.y };
      return;
    }
    if (e.pointerType === 'mouse') {
      S.hover = hitTest(sx, sy);
      showTip(sx, sy);
      updateCursor();
    }
  });
  function endDrag() {
    const dr = S.drag; S.drag = null;
    if (!dr) return;
    if (dr.type === 'line') {
      if (dr.moved) {
        const plan = dr.plan || planMember(dr.a, dr.b, S.tool === 'road');
        if (plan.ok) commitMember(plan, S.tool === 'road');
        else if (plan.reason) toast(plan.reason);
      } else if (dr.hit && dr.hit.type === 'member') {
        if (S.tool === 'build') setMemberSize(dr.hit.i);
        else makeRoad(dr.hit.i);
      }
    } else if (dr.type === 'move' && dr.to) {
      moveJoint(dr.j, dr.to);
    }
  }
  cv.addEventListener('pointerup', () => { endDrag(); updateCursor(); });
  cv.addEventListener('pointercancel', () => { S.drag = null; });
  cv.addEventListener('pointerleave', e => { if (!S.drag) { S.pointer = null; S.hover = null; hideTip(); } void e; });
  cv.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (S.mode !== 'edit') return;
    const [sx, sy] = evPos(e);
    const hit = hitTest(sx, sy);
    if (hit && hit.type === 'member') deleteMember(hit.i);
    else if (hit && hit.type === 'joint') deleteJoint(hit.j);
  });

  /* ---------------- tooltip ---------------- */
  const tip = $('tip');
  function hideTip() { tip.hidden = true; }
  function showTip(sx, sy) {
    const h = S.hover;
    if (!h) return hideTip();
    let html = '';
    const d = S.design, lab = (S.mode === 'edit' ? S.labels : S.test.labels);
    if (h.type === 'member') {
      const m = d.members[h.i], p = E.memberProps(d, m), c = E.effectiveCaps(p);
      html += '<b>' + esc(lab.member[h.i]) + '</b> · ' + (m.road ? 'road deck on ' : '') + esc(E.SIZES[m.size].label) + ' timber · <span class="num">' + fmt.m(p.L) + '</span>';
      let st = null, an = null;
      if (S.mode === 'test' && S.test.st) { st = S.test.st; an = S.test.an; }
      if (S.mode === 'inspect' && S.test.inspectState) { st = S.test.inspectState; an = S.test.an0; }
      if (st && an.active[h.i]) {
        const N = st.N[h.i];
        const cap = N >= 0 ? c.Teff : c.Ceff;
        html += row('Force now', fmt.kN(N) + (N >= 0 ? ' pulled' : ' pushed'));
        html += row('Limit', fmt.kN(cap) + ' (' + causeWord(N >= 0 ? c.causeT : c.causeC) + ')');
        html += row('Used', fmt.pct(Math.abs(N) / cap));
      } else {
        html += row('Mass', fmt.kg(p.mass)) + row('Cost', fmt.usd(p.cost));
        html += row('Pull limit', fmt.kN(c.Teff) + ' (' + causeWord(c.causeT) + ')');
        html += row('Push limit', fmt.kN(c.Ceff) + ' (' + causeWord(c.causeC) + ')');
        if (S.mode === 'edit' && S.liveData && S.liveData.cap) {
          const cp = S.liveData.cap;
          html += row('With the truck', 'up to ' + fmt.pct(cp.envU[h.i]) + ' of limit');
        }
        if (S.mode === 'edit') html += '<div class="muted" style="margin-top:4px">' + (S.tool === 'build' ? 'Tap to change it to ' + esc(E.SIZES[S.size].label) + '.' : S.tool === 'road' ? 'Tap to switch road deck on or off.' : '') + '</div>';
      }
    } else {
      const j = h.j, jt = d.joints[j];
      html += '<b>' + esc(lab.joint[j] || 'Anchor') + '</b>' + (jt.anchor ? ' · ' + (jt.anchor === 'roller' ? 'roller anchor (slides sideways)' : 'pin anchor') : ' · steel joint plate');
      html += row('Position', '(' + jt.x + ', ' + jt.y + ') m');
      let st = null, an = null;
      if (S.mode === 'test' && S.test.st) { st = S.test.st; an = S.test.an; }
      if (S.mode === 'inspect' && S.test.inspectState) { st = S.test.inspectState; an = S.test.an0; }
      if (st && an.deg[j] > 0) {
        html += row('Joint load', fmt.kN(st.jointLoad[j]) + ' of ' + fmt.kN(E.JOINT.cap));
        const r = st.reactions.find(rr => rr.joint === j);
        if (r) html += row('Ground pushes back', fmt.kN(Math.hypot(r.rx, r.ry)));
      } else html += row('Connection limit', fmt.kN(E.JOINT.cap));
    }
    tip.innerHTML = html;
    tip.hidden = false;
    const r = stage.getBoundingClientRect();
    const w = tip.offsetWidth, hh = tip.offsetHeight;
    let x = sx + 16, y = sy + 16;
    if (x + w > r.width - 6) x = sx - w - 12;
    if (y + hh > r.height - 6) y = sy - hh - 12;
    tip.style.left = Math.max(6, x) + 'px'; tip.style.top = Math.max(6, y) + 'px';
  }
  const row = (k, v) => '<div class="row"><span class="muted">' + esc(k) + '</span><span class="num">' + esc(v) + '</span></div>';
  function causeWord(c) { return { tension: 'snaps', crush: 'crushes', buckle: 'buckles', joint: 'joint plate' }[c] || c; }

  /* ---------------- toast ---------------- */
  let toastTimer = 0;
  function toast(msg, kind) {
    if (!msg) return;
    $('toastText').textContent = msg;
    $('toast').classList.toggle('good', kind === 'good');
    $('toastIcon').textContent = kind === 'good' ? '✓' : '!';
    const el = $('toast'); el.hidden = false; el.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.style.opacity = '0'; setTimeout(() => { el.hidden = true; }, 260); }, 3600);
  }

  /* ---------------- panel rendering ---------------- */
  function starsHtml(arr) { return '<span class="stars" aria-label="' + arr.filter(Boolean).length + ' of 3 stars">' + arr.map(s => s ? '★' : '<span class="off">★</span>').join('') + '</span>'; }
  function renderBrief() {
    const L = S.level, prog = store.get('progress', {})[L.id];
    $('levelSign').textContent = 'Site ' + (S.li + 1) + ' · ' + L.name;
    const progAll = store.get('progress', {});
    $('siteStrip').innerHTML = LEVELS.map((lv, i) => {
      const pr = progAll[lv.id], done = pr && pr.stars && pr.stars[0];
      return '<button data-site="' + i + '" aria-current="' + (i === S.li) + '" title="Site ' + (i + 1) + ': ' + esc(lv.name) + (done ? ' – crossed' : '') + '">' + (i + 1) + (done ? '<span class="ok" aria-hidden="true">★</span>' : '') + '</button>';
    }).join('');
    $('siteStrip').querySelectorAll('button').forEach(b => b.onclick = () => { if (+b.dataset.site !== S.li) loadLevel(+b.dataset.site); });
    let html = '<h2>' + esc(L.name) + '</h2><p>' + esc(L.brief) + '</p>';
    if (L.id === 'creek') html += '<ol class="small" style="margin:0 0 8px;padding-left:20px"><li>Choose <b>Road</b>, then drag from the left anchor to the right anchor.</li><li>Choose <b>Build</b> and add members above the road to make triangles.</li><li>Press the yellow <b>Test</b> button.</li></ol>';
    html += '<div class="facts"><div class="fact"><small>Span</small><b>' + L.span + ' m</b></div><div class="fact"><small>Truck</small><b>' + (L.truckMass / 1000) + ' t</b></div><div class="fact"><small>Budget</small><b>' + fmt.usd(L.budget) + '</b></div></div>';
    L.zones.forEach(z => { html += '<div class="rule"><span class="diamond"></span><span>' + esc(z.label) + '</span></div>'; });
    html += '<div class="small muted" style="margin:8px 0 4px">Bridge types to try here</div><div class="chips">' + L.suggest.map(s => '<span class="chip">' + esc(s) + '</span>').join('') + '</div>';
    html += '<details class="hint"><summary>Hint</summary><p style="margin:6px 0 0">' + esc(L.hint) + '</p></details>';
    html += '<div class="stat" style="margin-top:8px;border:0"><span>Your stars here</span><span>' + starsHtml(prog ? prog.stars : [false, false, false]) + '</span></div>';
    html += '<div class="small muted">★ cross safely · ★ within budget · ★ efficiency ' + L.effTarget + ' or more' + (prog && prog.bestEff ? ' · your best: <b class="num">' + fmt.eff(prog.bestEff) + '</b>' : '') + '</div>';
    $('briefCard').innerHTML = html;
  }
  function renderStats() {
    const L = S.level, tot = E.totals(S.design);
    const over = tot.cost > L.budget;
    let html = '<h3>Your bridge</h3>';
    html += '<div class="stat"><span>Mass</span><b class="num">' + fmt.kg(tot.mass) + '</b></div>';
    html += '<div class="stat" style="border:0;padding-bottom:0"><span>Cost</span><b class="num" style="color:' + (over ? 'var(--bad)' : 'inherit') + '">' + fmt.usd(tot.cost) + ' of ' + fmt.usd(L.budget) + '</b></div>';
    html += '<div class="bar' + (over ? ' over' : '') + '"><i style="width:' + clamp(tot.cost / L.budget * 100, 0, 100) + '%"></i></div>';
    html += '<div class="stat"><span>Members · joints</span><b class="num">' + tot.members + ' · ' + tot.joints + '</b></div>';
    html += '<div class="stat"><span>Timber used</span><b class="num">' + fmt.m(tot.timber) + '</b></div>';
    if (S.live) {
      const ld = S.liveData;
      if (!ld) html += '<div class="why">Live forces: build something to see the forces.</div>';
      else if (!ld.an.stable) html += '<div class="why"><b style="color:var(--bad)">Will fold.</b> The joints with red rings can move without stretching any member. Add diagonals to make triangles.</div>';
      else if (!ld.an.road.ok) html += '<div class="why">Colours show the forces from the bridge’s own weight. Finish the road to see the truck’s effect.</div>';
      else {
        const ml = ld.cap.maxLoad;
        html += '<div class="stat"><span>Max truck load (live)</span><b class="num" style="color:' + (ml >= L.truckMass ? 'var(--ok)' : 'var(--bad)') + '">' + fmt.t(ml) + '</b></div>';
        html += '<div class="stat"><span>Efficiency (live)</span><b class="num">' + fmt.eff(ml / tot.mass) + '</b></div>';
      }
    }
    $('statsCard').innerHTML = html;
    $('testLabel').textContent = 'Test with ' + (L.truckMass / 1000) + ' t truck';
  }
  function failureText(res) {
    const d = S.design, lab = res.labels;
    if (res.unstable) {
      const js = (res.firstFail && res.firstFail.joints || []).map(j => lab.joint[j]).filter(Boolean);
      return '<b>The bridge folded before the truck arrived.</b> It is a mechanism: ' + (js.length ? 'joint' + (js.length > 1 ? 's ' : ' ') + esc(js.join(', ')) + (js.length > 1 ? ' can' : ' can') : 'some joints can') + ' move without stretching or squashing any member. Add diagonals so every panel is made of triangles.';
    }
    const f = res.firstFail;
    if (!f || f.type !== 'break') return '';
    const m = d.members[f.member];
    const who = esc(lab.member[f.member]) + ' (' + esc(lab.joint[m.a]) + '–' + esc(lab.joint[m.b]) + ', ' + esc(E.SIZES[m.size].label) + ')';
    const at = 'when the front axle was at ' + f.x.toFixed(1) + ' m';
    const N = fmt.kN(f.N);
    switch (f.cause) {
      case 'buckle': return '<b>' + who + ' buckled</b> ' + at + '. It was pushed with ' + N + ' and bent sideways. Use thicker timber, or make it shorter with an extra joint.';
      case 'crush': return '<b>' + who + ' was crushed</b> ' + at + ', under ' + N + '. Use thicker timber.';
      case 'tension': return '<b>' + who + ' snapped</b> ' + at + '. It was pulled with ' + N + '. Use thicker timber, or share the pull between more members.';
      case 'joint': return '<b>A joint plate on ' + who + ' failed</b> ' + at + '. The connection carried ' + N + ', more than the 450 kN a joint can take. Thicker timber will not help – spread the force with a deeper bridge or more members.';
    }
    return '';
  }
  function weakestText(res) {
    const g = res.govern; if (!g || g.member < 0) return '';
    const d = S.design, lab = res.labels, m = d.members[g.member];
    const name = g.cause === 'joint' ? 'Joint ' + lab.joint[g.joint] + ' (end of ' + lab.member[g.member] + ')' : lab.member[g.member] + ' (' + lab.joint[m.a] + '–' + lab.joint[m.b] + ', ' + E.SIZES[m.size].label + ')';
    const how = { buckle: 'buckles', crush: 'is crushed', tension: 'snaps', joint: 'fails' }[g.cause];
    const where = g.pos == null ? 'under the bridge’s own weight' : 'with a ' + fmt.t(g.W) + ' truck, front axle at ' + g.pos.toFixed(1) + ' m';
    return '<b>' + esc(name) + '</b> ' + how + ' first, ' + esc(where) + '.';
  }
  function renderResult() {
    const res = S.result, L = S.level;
    if (!res) { $('resultCard').hidden = true; return; }
    let html = '<div class="verdict ' + (res.passed ? 'pass' : 'fail') + '">' + (res.passed ? '✓ The truck made it' : '✕ The bridge failed') + '</div>';
    html += '<div>' + starsHtml(res.stars) + '</div>';
    if (!res.passed) html += '<div class="why">' + failureText(res) + '</div>';
    html += '<div class="stat"><span>Max truck load</span><b class="num">' + fmt.t(res.maxLoad) + '</b></div>';
    html += '<div class="stat"><span>Bridge mass</span><b class="num">' + fmt.kg(res.mass) + '</b></div>';
    html += '<div class="stat"><span>Efficiency <span class="small">(load ÷ mass)</span></span><b class="num">' + fmt.eff(res.eff) + '</b></div>';
    html += '<div class="stat"><span>Cost</span><b class="num" style="color:' + (res.budgetOk ? 'inherit' : 'var(--bad)') + '">' + fmt.usd(res.cost) + (res.budgetOk ? '' : ' – over budget') + '</b></div>';
    if (res.busiest && res.busiest.joint >= 0) html += '<div class="stat"><span>Busiest joint</span><b class="num">' + esc(res.labels.joint[res.busiest.joint]) + ' · ' + fmt.kN(res.busiest.load) + '</b></div>';
    if (!res.unstable && res.govern && res.govern.member >= 0) html += '<div class="why"><span class="muted">Weakest point:</span> ' + weakestText(res) + '</div>';
    if (res.passed && res.eff < L.effTarget) html += '<p class="small muted" style="margin:6px 0 0">To earn the efficiency star, reach ' + L.effTarget + '. Look for members that stay pale – they could be thinner.</p>';
    html += '<div class="btnrow"><button class="btn primary" id="saveTrialBtn">Save to notebook</button>' +
      (res.unstable ? '' : '<button class="btn" id="graphBtn2">Force graph</button>') +
      (res.passed && S.li < LEVELS.length - 1 ? '<button class="btn" id="nextSiteBtn">Next site →</button>' : '') + '</div>';
    html += '<p class="small muted" style="margin:8px 0 0">Drag the truck slider below the picture to see the forces at every position.</p>';
    const card = $('resultCard');
    card.innerHTML = html; card.hidden = false;
    $('saveTrialBtn').onclick = openSave;
    if ($('graphBtn2')) $('graphBtn2').onclick = openGraph;
    if ($('nextSiteBtn')) $('nextSiteBtn').onclick = () => loadLevel(S.li + 1);
    // bring the numbers into view
    card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
    const panel = $('panel');
    if (panel.scrollHeight > panel.clientHeight + 4 && getComputedStyle(panel).overflowY === 'auto') panel.scrollTop = 0;
    else card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function renderInvestigation() {
    const nb = getNotebook();
    const tested = new Set(nb.trials.map(t => t.type).filter(t => t && t !== 'Other / hybrid'));
    let html = '<h3>Your investigation</h3>';
    html += '<p class="small" style="margin:0 0 8px">Which bridge type carries the most load for its mass? Save trials of <b>' + REQUIRED_TYPES + ' different types</b> to your notebook.</p>';
    html += '<div class="stat" style="border:0"><span>Types tested</span><b class="num">' + Math.min(tested.size, 99) + ' of ' + REQUIRED_TYPES + '</b></div>';
    html += '<div class="bar"><i style="width:' + clamp(tested.size / REQUIRED_TYPES * 100, 0, 100) + '%"></i></div>';
    html += '<div class="chips">' + (tested.size ? Array.from(tested).map(t => '<span class="chip done">' + esc(t) + '</span>').join('') : '<span class="small muted">None yet – test a bridge, then press Save to notebook.</span>') + '</div>';
    html += '<div class="btnrow"><button class="btn" id="openNb2">Open notebook</button></div>';
    $('invCard').innerHTML = html;
    $('openNb2').onclick = openNotebook;
    $('nbCount').textContent = nb.trials.length;
  }
  function updateButtons() {
    document.querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tool === S.tool)));
    document.querySelectorAll('#sizes button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.size === S.size)));
    const editing = S.mode === 'edit';
    document.querySelectorAll('#toolbar button, #toolbar input, #toolbar select').forEach(b => { b.disabled = !editing; });
    if (editing) { $('undoBtn').disabled = !S.undo.length; $('redoBtn').disabled = !S.redo.length; }
    $('testbar').hidden = editing;
    $('legend').hidden = editing && !(liveMembers() && S.liveData && S.liveData.an.stable);
    $('testBtn').disabled = S.mode === 'test';
    $('posSlider').disabled = S.mode !== 'inspect' || !(S.test && S.test.an0.stable);
    $('replayBtn').disabled = S.mode === 'test';
    $('testBtn').disabled = S.mode === 'test';
    $('graphBtn').disabled = S.mode !== 'inspect' || !(S.test && S.test.an0.stable);
    updateCursor();
  }
  const DELETE_CURSOR = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#c62d1f" stroke="#fff" stroke-width="2"/><path d="M8 8l8 8M16 8l-8 8" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>') + '") 12 12, pointer';
  // what the current tool would act on under the pointer
  function actionable(h) {
    if (!h || S.mode !== 'edit') return false;
    const d = S.design;
    if (S.tool === 'delete') return h.type === 'member' || (h.type === 'joint' && (!d.joints[h.j].anchor || E.jointDegrees(d)[h.j] > 0));
    if (S.tool === 'move') return h.type === 'joint' && !d.joints[h.j].anchor;
    return false;
  }
  function updateCursor() {
    let c = 'default';
    if (S.mode === 'edit') {
      if (S.tool === 'build' || S.tool === 'road') c = 'crosshair';
      else if (S.drag && S.drag.type === 'move') c = 'grabbing';
      else if (actionable(S.hover)) c = S.tool === 'delete' ? DELETE_CURSOR : 'grab';
    }
    if (cv.style.cursor !== c) cv.style.cursor = c;
  }

  /* ---------------- levels dialog & thumbnails ---------------- */
  function drawThumb(canvas, L, design) {
    const r = canvas.getBoundingClientRect();
    const W = Math.max(60, r.width || 260), H = Math.max(40, r.height || 120);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr; canvas.height = H * dpr;
    const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const v = L.view, sc = Math.min(W / (v.x1 - v.x0), H / (v.y1 - v.y0));
    const ox = W / 2 - sc * (v.x0 + v.x1) / 2, oy = H / 2 + sc * (v.y0 + v.y1) / 2;
    const x = a => ox + a * sc, y = b => oy - b * sc;
    const P = S.pal;
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, P.sky0); sky.addColorStop(1, P.sky1);
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = P.water0; g.fillRect(0, y(L.water), W, H);
    L.zones.forEach(z => { g.fillStyle = 'rgba(214,60,40,.18)'; g.fillRect(x(z.x0), y(z.y1), (z.x1 - z.x0) * sc, (z.y1 - z.y0) * sc); });
    g.fillStyle = P.earth0; g.beginPath();
    const poly = buildPoly(L); poly.forEach((p, i) => i ? g.lineTo(x(p[0]), y(Math.max(p[1], v.y0 - 5))) : g.moveTo(x(p[0]), y(p[1]))); g.closePath(); g.fill();
    if (design) design.members.forEach(m => {
      const A = design.joints[m.a], B = design.joints[m.b];
      g.strokeStyle = m.road ? '#3b4045' : '#a8733f'; g.lineWidth = m.road ? 2.5 : 1 + m.size * 0.6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x(A.x), y(A.y)); g.lineTo(x(B.x), y(B.y)); g.stroke();
    });
    g.fillStyle = '#ef7d1a';
    L.anchors.forEach(a => { g.beginPath(); g.arc(x(a.x), y(a.y), 2.5, 0, 7); g.fill(); });
  }
  function openLevels() {
    const prog = store.get('progress', {});
    $('levelList').innerHTML = LEVELS.map((L, i) => {
      const p = prog[L.id];
      return '<button class="lvl' + (i === S.li ? ' current' : '') + '" data-li="' + i + '"><canvas></canvas><b>Site ' + (i + 1) + ' · ' + esc(L.name) + '</b>' +
        '<span class="small muted">' + L.span + ' m span · ' + (L.truckMass / 1000) + ' t truck · ' + fmt.usd(L.budget) + '</span>' +
        '<span class="small">' + esc(L.suggest.join(', ')) + '</span>' + starsHtml(p ? p.stars : [false, false, false]) + '</button>';
    }).join('');
    $('dlgLevels').showModal();
    $('levelList').querySelectorAll('.lvl').forEach(b => {
      const L = LEVELS[+b.dataset.li];
      const saved = store.get('design.' + L.id);
      drawThumb(b.querySelector('canvas'), L, validDesign(saved, L) ? saved : null);
      b.onclick = () => { $('dlgLevels').close(); loadLevel(+b.dataset.li); };
    });
  }

  /* ---------------- bridge types guide ---------------- */
  const GROUPS = [
    ['Beam', 'Beam bridges', 'The simplest bridge: one stiff piece resting on two supports.'],
    ['Truss', 'Truss bridges', 'Frames of straight members joined in triangles. Most of what you build in this game is a truss.'],
    ['Arch', 'Arch bridges', 'A curved line of members carries the load to the supports in compression.'],
    ['Cable', 'Cable-supported bridges', 'Long members in tension hang the road from tall towers.']
  ];
  function showTab(which) {
    const how = which === 'how';
    $('panTypes').hidden = how; $('panHow').hidden = !how;
    [['tabTypes', !how], ['tabHow', how]].forEach(([id, on]) => { $(id).setAttribute('aria-selected', String(on)); $(id).setAttribute('aria-pressed', String(on)); });
    $('dlgGuide').scrollTop = 0;
    if (!how) drawTypeCards();
  }
  function drawTypeCards() { $('typeList').querySelectorAll('canvas').forEach(c => drawTemplate(c, TPL.TEMPLATES[+c.dataset.t])); }
  function openGuide() {
    const list = $('typeList');
    if (!list.dataset.built) {
      list.innerHTML = GROUPS.map(([g, title, intro]) => {
        const items = TPL.TEMPLATES.map((t, i) => [t, i]).filter(([t]) => t.group === g);
        return '<section class="tgroup"><h3>' + esc(title) + '</h3><p>' + esc(intro) + '</p><div class="types">' +
          items.map(([t, i]) => '<div class="type"><canvas data-t="' + i + '"></canvas><h3>' + esc(t.name) + '</h3><p>' + esc(t.text) + '</p></div>').join('') + '</div></section>';
      }).join('');
      list.dataset.built = '1';
      // push limits from the game's own formulas
      const Ls = [1, 2, 4, 6, 8];
      $('buckleTable').innerHTML = '<thead><tr><th>Timber</th>' + Ls.map(L => '<th style="text-align:right">' + L + ' m</th>').join('') + '<th style="text-align:right">Pull limit</th></tr></thead><tbody>' +
        E.SIZES.map(sz => '<tr><td>' + esc(sz.label) + '</td>' + Ls.map(L => {
          const P = Math.min(sz.Ccrush, Math.PI * Math.PI * E.WOOD.E * sz.I / (L * L));
          return '<td class="n">' + Math.round(P / 1000) + '</td>';
        }).join('') + '<td class="n">' + Math.round(sz.T / 1000) + '</td></tr>').join('') + '</tbody>';
      $('tabTypes').onclick = () => showTab('types');
      $('tabHow').onclick = () => showTab('how');
      $('toHow').onclick = e => { e.preventDefault(); showTab('how'); };
    }
    $('dlgGuide').showModal();
    showTab('types');
  }
  function drawBeamCard(g, W, H) {
    const P = S.pal, x0 = W * 0.08, x1 = W * 0.92, yt = H * 0.42, bh = Math.max(12, H * 0.16), sag = H * 0.1;
    g.fillStyle = P.dark ? '#3a2e22' : '#d9c7ae';
    g.fillRect(0, yt + bh + sag * 0 + 14, x0 + 6, H); g.fillRect(x1 - 6, yt + bh + 14, W, H);
    const band = (off, col) => {
      g.fillStyle = col; g.beginPath();
      g.moveTo(x0, yt + off); g.quadraticCurveTo(W / 2, yt + off + 2 * sag, x1, yt + off);
      g.lineTo(x1, yt + off + bh / 2); g.quadraticCurveTo(W / 2, yt + off + bh / 2 + 2 * sag, x0, yt + off + bh / 2); g.closePath(); g.fill();
    };
    band(0, P.compression); band(bh / 2, P.tension);
    g.fillStyle = '#ef7d1a'; g.strokeStyle = '#4d2600';
    [x0 + 6, x1 - 6].forEach(px => { g.beginPath(); g.moveTo(px, yt + bh); g.lineTo(px - 8, yt + bh + 14); g.lineTo(px + 8, yt + bh + 14); g.closePath(); g.fill(); g.stroke(); });
    g.strokeStyle = P.ink; g.fillStyle = P.ink; g.lineWidth = 3;
    g.beginPath(); g.moveTo(W / 2, 8); g.lineTo(W / 2, yt + sag - 6); g.stroke();
    g.beginPath(); g.moveTo(W / 2 - 6, yt + sag - 12); g.lineTo(W / 2 + 6, yt + sag - 12); g.lineTo(W / 2, yt + sag - 2); g.closePath(); g.fill();
    g.font = '600 13px ' + S.font; g.textAlign = 'left';
    g.fillText('top squeezed', W / 2 + 10, yt - 2); g.fillText('bottom stretched', W / 2 + 10, yt + bh + 2 * sag + 16);
  }
  function drawTemplate(canvas, t) {
    const r = canvas.getBoundingClientRect();
    const W = Math.max(100, r.width || 260), H = Math.max(60, r.height || 130);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr; canvas.height = H * dpr;
    const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (t.beam) return drawBeamCard(g, W, H);
    const res = TPL.analyseTemplate(t, E), d = res.d, span = t.span || 12;
    const xs = d.joints.map(j => j.x), ys = d.joints.map(j => j.y);
    const x0 = Math.min(...xs) - 0.8, x1 = Math.max(...xs) + 0.8, y0 = Math.min(...ys) - 1.1, y1 = Math.max(...ys) + 0.8;
    const sc = Math.min(W / (x1 - x0), H / (y1 - y0));
    const ox = W / 2 - sc * (x0 + x1) / 2, oy = H / 2 + sc * (y0 + y1) / 2;
    const x = a => ox + a * sc, y = b => oy - b * sc;
    const maxN = res.N ? Math.max(...Array.from(res.N).map(Math.abs)) : 1;
    // ground
    g.fillStyle = S.pal.dark ? '#3a2e22' : '#d9c7ae';
    g.fillRect(0, y(0) + 3, x(0) - 2, H); g.fillRect(x(span) + 2, y(0) + 3, W, H);
    if (t.anchors.some(a => a[1] < 0)) { g.fillRect(0, y(0), x(0) + 1, H); g.fillRect(x(span) - 1, y(0), W, H); }
    (t.piers || []).forEach(px => g.fillRect(x(px) - 0.45 * sc, y(0) + 3, 0.9 * sc, H));
    d.members.forEach((m, i) => {
      const A = d.joints[m.a], B = d.joints[m.b];
      const N = res.N ? res.N[i] : 0, a = Math.abs(N) / maxN;
      g.strokeStyle = a < 0.03 ? '#b08a62' : (N > 0 ? S.pal.tension : S.pal.compression);
      g.globalAlpha = a < 0.03 ? 0.7 : 0.35 + 0.65 * a;
      g.lineWidth = m.road ? 4 : 2 + 4 * a; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x(A.x), y(A.y)); g.lineTo(x(B.x), y(B.y)); g.stroke();
      g.globalAlpha = 1;
    });
    d.joints.forEach(j => {
      g.fillStyle = j.anchor ? '#ef7d1a' : S.pal.steel; g.strokeStyle = S.pal.steelEdge; g.lineWidth = 1;
      g.beginPath(); g.arc(x(j.x), y(j.y), j.anchor ? 4 : 2.6, 0, 7); g.fill(); g.stroke();
    });
  }

  /* ---------------- notebook ---------------- */
  function getNotebook() {
    const nb = store.get('notebook', null);
    const base = { name: '', cls: '', claim: '', evidence: '', reason: '', trials: [] };
    if (!nb || typeof nb !== 'object') return base;
    const trials = Array.isArray(nb.trials) ? nb.trials : [];
    trials.forEach(t => { if (t && t.type) t.type = fixType(t.type); });
    return Object.assign(base, nb, { trials });
  }
  function setNotebook(nb) { store.set('notebook', nb); renderInvestigation(); }
  function guessType() {
    // a gentle first guess, students choose
    const d = S.design, L = S.level;
    const above = d.joints.some(j => !j.anchor && j.y > 0.5 && j.x > 0 && j.x < L.span);
    const below = d.joints.some(j => !j.anchor && j.y < -0.5 && j.x > 0 && j.x < L.span);
    const tower = d.joints.some(j => !j.anchor && j.y > 4 && (j.x <= 0 || j.x >= L.span));
    if (tower) return 'Cable-stayed';
    if (below && !above) return 'Deck truss';
    if (L.span <= 8) return 'King post';
    return above ? 'Pratt truss' : 'Other / hybrid';
  }
  function openSave() {
    const res = S.result; if (!res) return;
    $('saveType').innerHTML = TYPES.map(t => '<option>' + esc(t) + '</option>').join('');
    $('saveType').value = guessType();
    $('saveNotes').value = '';
    $('saveSummary').innerHTML = esc(S.level.name) + ': max load <b class="num">' + fmt.t(res.maxLoad) + '</b>, mass <b class="num">' + fmt.kg(res.mass) + '</b>, efficiency <b class="num">' + fmt.eff(res.eff) + '</b>. Which type of bridge did you build?';
    $('dlgSave').showModal();
  }
  $('saveForm').addEventListener('submit', e => {
    e.preventDefault();
    const res = S.result; if (!res) { $('dlgSave').close(); return; }
    const nb = getNotebook();
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const g = res.govern;
    let weak = '';
    if (res.unstable) weak = 'Mechanism – folded';
    else if (g && g.member >= 0) {
      const m = S.design.members[g.member];
      weak = (g.cause === 'joint' ? 'Joint ' + res.labels.joint[g.joint] : res.labels.member[g.member] + ' ' + E.SIZES[m.size].label) + ' – ' + ({ buckle: 'buckled', crush: 'crushed', tension: 'snapped', joint: 'joint failed' }[g.cause]);
    }
    nb.trials.push({
      id: now.getTime() + '-' + Math.floor(Math.random() * 1e6),
      date: now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes()),
      level: S.level.id, levelName: S.level.name, type: $('saveType').value, notes: $('saveNotes').value.trim(),
      passed: res.passed, designLoad: res.truckMass, maxLoad: Math.round(res.maxLoad), mass: Math.round(res.mass), eff: +res.eff.toFixed(2),
      cost: Math.round(res.cost), budget: res.budget, members: res.members, joints: res.joints, weakest: weak,
      design: cleanDesign(S.design)
    });
    setNotebook(nb);
    $('dlgSave').close();
    toast('Saved as trial ' + nb.trials.length + ' in your lab notebook.', 'good');
  });
  function openNotebook() {
    const nb = getNotebook();
    $('nbName').value = nb.name; $('nbClass').value = nb.cls;
    $('nbClaim').value = nb.claim; $('nbEvidence').value = nb.evidence; $('nbReason').value = nb.reason;
    $('nbMsg').textContent = '';
    renderNotebookTable();
    $('dlgNotebook').showModal();
    $('nbTable').querySelectorAll('canvas').forEach(c => {
      const tr = nb.trials[+c.dataset.k]; const L = LEVELS.find(l => l.id === tr.level);
      if (L && validDesign(tr.design, L)) drawThumb(c, L, tr.design);
    });
  }
  function renderNotebookTable() {
    const nb = getNotebook();
    const tested = new Set(nb.trials.map(t => t.type));
    $('nbTypes').innerHTML = TYPES.filter(t => t !== 'Other / hybrid').map(t => '<span class="chip' + (tested.has(t) ? ' done' : '') + '">' + (tested.has(t) ? '✓ ' : '') + esc(t) + '</span>').join('');
    if (!nb.trials.length) { $('nbTable').innerHTML = '<tr><td class="muted">No trials yet. Test a bridge, then press “Save to notebook”.</td></tr>'; return; }
    let html = '<thead><tr><th>#</th><th>Design</th><th>Site</th><th>Type</th><th style="text-align:right">Max load</th><th style="text-align:right">Mass</th><th style="text-align:right">Efficiency</th><th style="text-align:right">Cost</th><th>Result</th><th>Weakest point</th><th>Notes</th><th></th></tr></thead><tbody>';
    nb.trials.forEach((t, k) => {
      html += '<tr><td class="n">' + (k + 1) + '</td><td><canvas data-k="' + k + '"></canvas></td><td>' + esc(t.levelName) + '<div class="small muted">' + esc(t.date) + '</div></td><td>' + esc(t.type) + '</td>' +
        '<td class="n">' + fmt.t(t.maxLoad) + '</td><td class="n">' + fmt.kg(t.mass) + '</td><td class="n"><b>' + fmt.eff(+t.eff) + '</b></td><td class="n">' + fmt.usd(t.cost) + '</td>' +
        '<td>' + (t.passed ? '<span style="color:var(--ok)">✓ Passed</span>' : '<span style="color:var(--bad)">✕ Failed</span>') + '</td><td class="small">' + esc(t.weakest) + '</td><td class="small" style="min-width:140px">' + esc(t.notes) + '</td>' +
        '<td><div style="display:flex;gap:6px"><button class="btn" data-open="' + k + '">Open</button><button class="btn danger" data-del="' + k + '">Delete</button></div></td></tr>';
    });
    html += '</tbody>';
    $('nbTable').innerHTML = html;
    $('nbTable').querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
      const t = getNotebook().trials[+b.dataset.open];
      const li = LEVELS.findIndex(l => l.id === t.level);
      if (li < 0 || !validDesign(t.design, LEVELS[li])) { $('nbMsg').textContent = 'That design could not be opened.'; return; }
      $('dlgNotebook').close();
      if (li !== S.li) loadLevel(li);
      exitTest();
      pushUndo();
      S.design = JSON.parse(JSON.stringify(t.design));
      afterEdit();
      toast('Opened trial ' + (+b.dataset.open + 1) + '. Undo brings back your previous design.', 'good');
    });
    $('nbTable').querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Sure?'; setTimeout(() => { b.dataset.armed = ''; b.textContent = 'Delete'; }, 3000); return; }
      const nb2 = getNotebook(); nb2.trials.splice(+b.dataset.del, 1); setNotebook(nb2);
      renderNotebookTable();
      $('nbTable').querySelectorAll('canvas').forEach(c => {
        const tr = nb2.trials[+c.dataset.k]; const L = LEVELS.find(l => l.id === tr.level);
        if (L && validDesign(tr.design, L)) drawThumb(c, L, tr.design);
      });
    });
  }
  ['nbName', 'nbClass', 'nbClaim', 'nbEvidence', 'nbReason'].forEach(id => {
    $(id).addEventListener('input', () => {
      const nb = getNotebook();
      const key = { nbName: 'name', nbClass: 'cls', nbClaim: 'claim', nbEvidence: 'evidence', nbReason: 'reason' }[id];
      nb[key] = $(id).value; store.set('notebook', nb);
    });
  });
  function tableRows() {
    const nb = getNotebook();
    const head = ['Student', 'Class', 'Trial', 'Date', 'Site', 'Bridge type', 'Passed design load', 'Design load (kg)', 'Max load (kg)', 'Bridge mass (kg)', 'Efficiency', 'Cost ($)', 'Budget ($)', 'Members', 'Joints', 'Weakest point', 'Notes'];
    const rows = nb.trials.map((t, k) => [nb.name, nb.cls, k + 1, t.date, t.levelName, t.type, t.passed ? 'yes' : 'no', t.designLoad, t.maxLoad, t.mass, t.eff, t.cost, t.budget, t.members, t.joints, t.weakest, t.notes]);
    return [head, ...rows];
  }
  function download(name, text, type) {
    try {
      const blob = new Blob([text], { type });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      $('nbMsg').textContent = 'Downloaded ' + name + '. If nothing appeared, use “Copy data for a spreadsheet” instead.';
    } catch (e) { $('nbMsg').textContent = 'This browser blocked the download. Use “Copy data for a spreadsheet” instead.'; }
  }
  function fileStem() {
    const nb = getNotebook();
    const n = (nb.name || 'bridge-lab').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'bridge-lab';
    return n + '-notebook';
  }
  $('csvBtn').onclick = () => {
    const csv = tableRows().map(r => r.map(v => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n');
    download(fileStem() + '.csv', '﻿' + csv, 'text/csv');
  };
  $('copyBtn').onclick = async () => {
    const tsv = tableRows().map(r => r.map(v => String(v == null ? '' : v).replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
    try { await navigator.clipboard.writeText(tsv); $('nbMsg').textContent = 'Copied ' + (getNotebook().trials.length) + ' trials. Paste into Google Sheets or Excel.'; }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = tsv; document.body.appendChild(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (er) { ok = false; }
      ta.remove();
      $('nbMsg').textContent = ok ? 'Copied. Paste into Google Sheets or Excel.' : 'Copying is blocked here. Try “Download data (CSV)”.';
    }
  };
  $('saveNbBtn').onclick = () => download(fileStem() + '.json', JSON.stringify(Object.assign({ app: 'Bridge Lab', version: 1 }, getNotebook()), null, 1), 'application/json');
  $('loadNbFile').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const data = JSON.parse(rd.result);
        if (!data || !Array.isArray(data.trials)) throw new Error('not a notebook');
        const nb = getNotebook();
        const have = new Set(nb.trials.map(t => t.id));
        let added = 0;
        data.trials.forEach(t => {
          if (!t || typeof t !== 'object' || have.has(t.id)) return;
          const clean = {
            id: String(t.id || Date.now() + Math.random()), date: String(t.date || ''), level: String(t.level || ''), levelName: String(t.levelName || ''),
            type: fixType(t.type), notes: String(t.notes || ''), passed: !!t.passed,
            designLoad: +t.designLoad || 0, maxLoad: +t.maxLoad || 0, mass: +t.mass || 0, eff: +t.eff || 0, cost: +t.cost || 0, budget: +t.budget || 0,
            members: +t.members || 0, joints: +t.joints || 0, weakest: String(t.weakest || ''), design: t.design
          };
          nb.trials.push(clean); added++;
        });
        ['name', 'cls', 'claim', 'evidence', 'reason'].forEach(k => { if (!nb[k] && typeof data[k] === 'string') nb[k] = data[k]; });
        setNotebook(nb);
        openNotebook();
        $('nbMsg').textContent = 'Added ' + added + ' trial' + (added === 1 ? '' : 's') + ' from ' + f.name + '.';
      } catch (err) { $('nbMsg').textContent = 'That file is not a Bridge Lab notebook.'; }
      e.target.value = '';
    };
    rd.readAsText(f);
  });

  /* ---------------- force graph: load against truck position ---------------- */
  const SLOTS = 5;
  function graphData() {
    const t = S.test;
    if (!t || !t.an0.stable) return null;
    if (t.graph) return t.graph;
    const an = t.an0, M = S.level.truckMass;
    const set = new Set();
    for (let x = t.xStart; x <= t.xEnd + 1e-9; x += 0.1) set.add(Math.round(x * 1000) / 1000);
    an.criticalPositions().forEach(x => { if (x >= t.xStart - 1e-9 && x <= t.xEnd + 1e-9) set.add(x); });
    const xs = Array.from(set).sort((a, b) => a - b);
    const N = [], JL = [];
    xs.forEach(x => { const st = an.state(x, M); N.push(Float64Array.from(st.N)); JL.push(Float64Array.from(st.jointLoad)); });
    // every joint and member as a possible line, with its peak
    const series = [];
    S.design.joints.forEach((j, i) => {
      if (!an.deg[i]) return;
      let pk = 0, at = xs[0];
      xs.forEach((x, k) => { if (JL[k][i] > pk) { pk = JL[k][i]; at = x; } });
      series.push({ key: 'j' + i, kind: 'joint', idx: i, label: t.labels.joint[i], vals: xs.map((x, k) => JL[k][i]), peak: pk, at, used: pk / E.JOINT.cap, limitText: fmt.kN(E.JOINT.cap) });
    });
    S.design.members.forEach((m, i) => {
      const c = an.caps[i];
      let pk = 0, at = xs[0], used = 0;
      xs.forEach((x, k) => {
        const v = N[k][i], u = v >= 0 ? v / c.Teff : -v / c.Ceff;
        if (Math.abs(v) > Math.abs(pk)) { pk = v; at = x; }
        if (u > used) used = u;
      });
      series.push({ key: 'm' + i, kind: 'member', idx: i, label: t.labels.member[i], vals: xs.map((x, k) => N[k][i]), peak: pk, at, used, Teff: c.Teff, Ceff: c.Ceff,
        limitText: fmt.kN(c.Teff) + ' pull / ' + fmt.kN(c.Ceff) + ' push' });
    });
    // the same lines as a share of each part's own limit (members: + pulled, - pushed)
    series.forEach(sr => {
      sr.pct = sr.vals.map(v => sr.kind === 'joint' ? v / E.JOINT.cap * 100 : (v >= 0 ? v / sr.Teff : v / sr.Ceff) * 100);
      let k0 = 0; sr.pct.forEach((v, k) => { if (Math.abs(v) > Math.abs(sr.pct[k0])) k0 = k; });
      sr.pkP = sr.pct[k0]; sr.atP = xs[k0];
    });
    const num = s => parseInt(s.label.slice(1), 10) || 0;
    series.sort((a, b) => num(a) - num(b));
    t.graph = { xs, series, unit: 'kn', mode: 'joint', sel: { joint: [], member: [] }, slot: {} };
    pickBusiest(t.graph, 'joint'); pickBusiest(t.graph, 'member');
    return t.graph;
  }
  function pickBusiest(g, mode) {
    const list = g.series.filter(s => s.kind === mode).sort((a, b) => b.used - a.used);
    let keys = list.slice(0, 4).map(s => s.key);
    const gv = S.result && S.result.govern;
    if (mode === 'member' && gv && gv.member >= 0 && !keys.includes('m' + gv.member)) keys = ['m' + gv.member].concat(keys.slice(0, 3));
    g.sel[mode] = [];
    keys.forEach(k => selectSeries(g, mode, k));
  }
  // colour follows the joint or member: it keeps its slot while it stays switched on
  function selectSeries(g, mode, key) {
    const used = new Set(g.sel[mode].map(k => g.slot[k]));
    let slot = 0; while (used.has(slot)) slot++;
    g.slot[key] = slot; g.sel[mode].push(key);
  }
  function niceTicks(lo, hi, n) {
    const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => span / s <= n) || 10 * mag;
    const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }
  function openGraph() {
    const g = graphData();
    if (!g) return toast('The force graph needs a bridge that stands up. This one folds.');
    $('dlgGraph').showModal();
    renderGraphUI();
  }
  function renderGraphUI() {
    const g = S.test && S.test.graph; if (!g) return;
    const M = S.level.truckMass;
    document.querySelectorAll('#graphMode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.gm === g.mode)));
    document.querySelectorAll('#graphUnit button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.gu === g.unit)));
    $('graphLead').innerHTML = g.mode === 'joint'
      ? 'Each line is the load on one joint (the largest force through its connection) as the ' + (M / 1000) + ' t truck drives across. The top of a line is that joint’s <b>critical position</b>.'
      : 'Each line is the force in one member as the ' + (M / 1000) + ' t truck drives across. Above zero it is <b style="color:var(--tension)">pulled (tension)</b>, below zero it is <b style="color:var(--compression)">pushed (compression)</b>.';
    const sel = g.sel[g.mode];
    $('graphPick').innerHTML = g.series.filter(s => s.kind === g.mode).map(s => {
      const on = sel.includes(s.key);
      return '<button data-k="' + s.key + '" aria-pressed="' + on + '"><i style="' + (on ? 'background:var(--s' + (g.slot[s.key] + 1) + ')' : '') + '"></i>' + esc(s.label) + '</button>';
    }).join('');
    $('graphPick').querySelectorAll('button').forEach(b => b.onclick = () => {
      const k = b.dataset.k, list = g.sel[g.mode];
      if (list.includes(k)) list.splice(list.indexOf(k), 1);
      else if (list.length >= SLOTS) { $('graphNote').textContent = 'Up to ' + SLOTS + ' lines at a time. Switch one off first.'; return; }
      else selectSeries(g, g.mode, k);
      renderGraphUI();
    });
    // peaks table
    const rows = g.series.filter(s => sel.includes(s.key));
    const swatch = s => '<td><span style="display:inline-block;width:16px;height:4px;border-radius:2px;background:var(--s' + (g.slot[s.key] + 1) + ')"></span></td>';
    const dir = v => v >= 0 ? 'pulled' : 'pushed';
    const head = g.unit === 'pct'
      ? '<th style="text-align:right">Closest to breaking</th><th style="text-align:right">Truck front axle at</th><th style="text-align:right">Force there</th><th style="text-align:right">Limit</th>'
      : '<th style="text-align:right">Biggest force</th><th style="text-align:right">Truck front axle at</th><th style="text-align:right">Limit</th><th style="text-align:right">Highest % of limit</th>';
    $('graphTable').innerHTML = rows.length ? '<thead><tr><th></th><th>' + (g.mode === 'joint' ? 'Joint' : 'Member') + '</th>' + head + '</tr></thead><tbody>' +
      rows.map(s => {
        const red = v => '<td class="n" style="color:' + (v >= 1 ? 'var(--bad)' : 'inherit') + '">';
        if (g.unit === 'pct') {
          const k = g.xs.indexOf(s.atP), F = s.vals[k];
          return '<tr>' + swatch(s) + '<td><b>' + esc(s.label) + '</b></td>' + red(Math.abs(s.pkP) / 100) + Math.round(Math.abs(s.pkP)) + '%' + (s.kind === 'member' ? ' ' + dir(s.pkP) : '') + '</td><td class="n">' + s.atP.toFixed(1) + ' m</td><td class="n">' + fmt.kN(F) + '</td><td class="n small">' + esc(s.limitText) + '</td></tr>';
        }
        return '<tr>' + swatch(s) + '<td><b>' + esc(s.label) + '</b></td><td class="n">' + fmt.kN(s.peak) + (s.kind === 'member' ? ' ' + dir(s.peak) : '') + '</td><td class="n">' + s.at.toFixed(1) + ' m</td><td class="n small">' + esc(s.limitText) + '</td>' + red(s.used) + fmt.pct(s.used) + '</td></tr>';
      }).join('') + '</tbody>'
      : '<tr><td class="muted">Pick one or more lines above.</td></tr>';
    $('graphNote').textContent = (g.unit === 'pct' ? '100% means the part breaks. Each member is compared with its own pull or push limit, so a thin or long member can reach 100% with a small force. ' : 'Switch to “% of limit” to see how close each part is to breaking. ') + 'Click the graph to park the truck there in the main picture. Dashed lines mark the bank edges.';
    drawGraph();
  }
  function drawGraph(hoverX) {
    const g = S.test && S.test.graph, svg = $('graphSvg'); if (!g || !$('dlgGraph').open) return;
    const W = svg.clientWidth, H = svg.clientHeight; if (!W || !H) return;
    const narrow = W < 520;
    const m = { l: 58, r: narrow ? 16 : 70, t: 18, b: 42 };
    const rows = g.series.filter(s => g.sel[g.mode].includes(s.key));
    const xs = g.xs, x0 = xs[0], x1 = xs[xs.length - 1];
    const pct = g.unit === 'pct';
    const val = (s, k) => pct ? s.pct[k] : s.vals[k] / 1000;
    let lo = 0, hi = 1;
    rows.forEach(s => s.vals.forEach((v, k) => { const y = val(s, k); if (y > hi) hi = y; if (y < lo) lo = y; }));
    // limit lines, shown when they fit near the data
    const limits = [];
    if (pct) {
      // 100% is where it breaks: always on the chart
      limits.push({ v: 100, text: g.mode === 'joint' ? 'joint limit 100%' : 'pull limit 100%' });
      if (g.mode === 'member' && lo < 0) limits.push({ v: -100, text: 'push limit 100%' });
    } else {
      if (g.mode === 'joint' && E.JOINT.cap / 1000 <= hi * 1.35) limits.push({ v: E.JOINT.cap / 1000, text: 'joint limit ' + fmt.kN(E.JOINT.cap) });
      if (g.mode === 'member' && rows.length === 1) {
        const s = rows[0];
        if (s.Teff / 1000 <= Math.max(hi, 1) * 1.35) limits.push({ v: s.Teff / 1000, text: 'pull limit' });
        if (-s.Ceff / 1000 >= Math.min(lo, -1) * 1.35) limits.push({ v: -s.Ceff / 1000, text: 'push limit' });
      }
    }
    limits.forEach(L => { hi = Math.max(hi, L.v); lo = Math.min(lo, L.v); });
    const pad = (hi - lo) * 0.08; hi += pad; if (lo < 0) lo -= pad;
    const X = x => m.l + (x - x0) / (x1 - x0) * (W - m.l - m.r);
    const Yv = v => m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
    let o = '';
    const yt = niceTicks(lo, hi, narrow ? 4 : 6);
    yt.forEach(v => { o += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + Yv(v) + '" y2="' + Yv(v) + '" stroke="var(--grid)" stroke-width="1"/><text x="' + (m.l - 8) + '" y="' + (Yv(v) + 4) + '" text-anchor="end">' + v + '</text>'; });
    if (lo < 0) o += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + Yv(0) + '" y2="' + Yv(0) + '" stroke="var(--axis)" stroke-width="1.5"/>';
    const xt = niceTicks(x0, x1, narrow ? 5 : 10);
    xt.forEach(v => { o += '<line x1="' + X(v) + '" x2="' + X(v) + '" y1="' + (H - m.b) + '" y2="' + (H - m.b + 5) + '" stroke="var(--axis)"/><text x="' + X(v) + '" y="' + (H - m.b + 19) + '" text-anchor="middle">' + v + '</text>'; });
    o += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + (H - m.b) + '" y2="' + (H - m.b) + '" stroke="var(--axis)"/>';
    o += '<text x="' + ((m.l + W - m.r) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">Truck front axle position (m from the left bank)</text>';
    o += '<text transform="translate(14 ' + ((m.t + H - m.b) / 2) + ') rotate(-90)" text-anchor="middle">' + (pct ? 'Share of its limit used (%)' : 'Force (kN)') + '</text>';
    // bank edges
    const J = S.design.joints, a = J[S.level.roadStart].x, b = J[S.level.roadEnd].x;
    [a, b].forEach(v => { o += '<line x1="' + X(v) + '" x2="' + X(v) + '" y1="' + m.t + '" y2="' + (H - m.b) + '" stroke="var(--axis)" stroke-dasharray="4 4"/>'; });
    limits.forEach(L => { o += '<line x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + Yv(L.v) + '" y2="' + Yv(L.v) + '" stroke="var(--bad)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="' + (m.l + 6) + '" y="' + (Yv(L.v) - 5) + '" style="fill:var(--bad)">' + L.text + '</text>'; });
    // current truck position
    o += '<line x1="' + X(S.inspectX) + '" x2="' + X(S.inspectX) + '" y1="' + m.t + '" y2="' + (H - m.b) + '" stroke="var(--ink)" stroke-opacity=".35" stroke-width="2"/>';
    // lines, peak dots
    const ends = [];
    rows.forEach(s => {
      const col = 'var(--s' + (g.slot[s.key] + 1) + ')';
      const d = s.vals.map((v, k) => (k ? 'L' : 'M') + X(xs[k]).toFixed(1) + ' ' + Yv(val(s, k)).toFixed(1)).join('');
      o += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2" stroke-linejoin="round"/>';
      o += '<circle cx="' + X(pct ? s.atP : s.at) + '" cy="' + Yv(pct ? s.pkP : s.peak / 1000) + '" r="5" fill="' + col + '" stroke="var(--card)" stroke-width="2"/>';
      ends.push({ y: Yv(val(s, s.vals.length - 1)), label: s.label });
    });
    // direct labels at the right end, spread so they never overlap
    if (!narrow && rows.length <= 4) {
      ends.sort((p, q) => p.y - q.y);
      for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;
      ends.forEach(e => { o += '<text class="lab" x="' + (W - m.r + 8) + '" y="' + (e.y + 4) + '">' + esc(e.label) + '</text>'; });
    }
    // crosshair
    const tip = $('graphTip');
    if (hoverX != null && rows.length) {
      let k = 0, bd = Infinity; xs.forEach((x, i) => { const dd = Math.abs(x - hoverX); if (dd < bd) { bd = dd; k = i; } });
      o += '<line x1="' + X(xs[k]) + '" x2="' + X(xs[k]) + '" y1="' + m.t + '" y2="' + (H - m.b) + '" stroke="var(--ink)" stroke-width="1"/>';
      rows.forEach(s => { o += '<circle cx="' + X(xs[k]) + '" cy="' + Yv(val(s, k)) + '" r="4.5" fill="var(--s' + (g.slot[s.key] + 1) + ')" stroke="var(--card)" stroke-width="2"/>'; });
      tip.innerHTML = '<b>Front axle at ' + xs[k].toFixed(1) + ' m</b>' + rows.slice().sort((p, q) => Math.abs(val(q, k)) - Math.abs(val(p, k))).map(s =>
        '<div class="row"><span><span style="display:inline-block;width:12px;height:4px;border-radius:2px;margin-right:6px;vertical-align:middle;background:var(--s' + (g.slot[s.key] + 1) + ')"></span>' + esc(s.label) + '</span><span class="num">' + fmt.kN(s.vals[k]) + (s.kind === 'member' ? (s.vals[k] >= 0 ? ' pulled' : ' pushed') : '') + ' · ' + Math.round(Math.abs(s.pct[k])) + '%</span></div>').join('');
      tip.hidden = false;
      const tw = tip.offsetWidth, px = X(xs[k]);
      tip.style.left = (px + 14 + tw > W ? px - tw - 14 : px + 14) + 'px';
      tip.style.top = (m.t + 4) + 'px';
    } else tip.hidden = true;
    svg.innerHTML = o;
    svg._map = { x0, x1, l: m.l, r: m.r, W };
  }
  {
    const svg = $('graphSvg');
    const toX = e => { const r = svg.getBoundingClientRect(), mp = svg._map; if (!mp) return null; const px = e.clientX - r.left; return mp.x0 + (px - mp.l) / (mp.W - mp.l - mp.r) * (mp.x1 - mp.x0); };
    svg.addEventListener('pointermove', e => { const x = toX(e); if (x != null) drawGraph(clamp(x, svg._map.x0, svg._map.x1)); });
    svg.addEventListener('pointerleave', () => drawGraph());
    svg.addEventListener('click', e => { const x = toX(e); if (x == null || S.mode !== 'inspect') return; setInspect(clamp(x, svg._map.x0, svg._map.x1)); drawGraph(x); });
    new ResizeObserver(() => drawGraph()).observe($('graphFig'));
    document.querySelectorAll('#graphMode button').forEach(b => b.onclick = () => { const g = S.test && S.test.graph; if (!g) return; g.mode = b.dataset.gm; renderGraphUI(); });
    document.querySelectorAll('#graphUnit button').forEach(b => b.onclick = () => { const g = S.test && S.test.graph; if (!g) return; g.unit = b.dataset.gu; renderGraphUI(); });
    $('graphBusy').onclick = () => { const g = S.test && S.test.graph; if (!g) return; pickBusiest(g, g.mode); renderGraphUI(); };
    $('graphCopy').onclick = async () => {
      const g = S.test && S.test.graph; if (!g) return;
      const rows = g.series.filter(s => g.sel[g.mode].includes(s.key));
      const head = ['Front axle position (m)'].concat(rows.flatMap(s => [s.label + (g.mode === 'joint' ? ' load (kN)' : ' force (kN, + pulled, - pushed)'), s.label + ' share of limit (%)']));
      const lines = [head.join('\t')].concat(g.xs.map((x, k) => [x.toFixed(2)].concat(rows.flatMap(s => [(s.vals[k] / 1000).toFixed(1), s.pct[k].toFixed(1)])).join('\t')));
      try { await navigator.clipboard.writeText(lines.join('\n')); $('graphNote').textContent = 'Copied ' + g.xs.length + ' rows. Paste into Google Sheets or Excel to make your own graph.'; }
      catch (err) { $('graphNote').textContent = 'Copying is blocked in this browser.'; }
    };
    $('graphBtn').onclick = openGraph;
  }

  /* ---------------- level loading ---------------- */
  function loadLevel(i, design) {
    S.li = clamp(i, 0, LEVELS.length - 1);
    S.level = LEVELS[S.li];
    S.poly = buildPoly(S.level);
    const saved = store.get('design.' + S.level.id);
    S.design = design && validDesign(design, S.level) ? design : (validDesign(saved, S.level) ? saved : freshDesign(S.level));
    S.undo = []; S.redo = [];
    S.mode = 'edit'; S.test = null; S.result = null;
    store.set('level', S.level.id);
    fit();
    renderBrief();
    afterEdit(false);
    renderInvestigation();
  }

  /* ---------------- wiring ---------------- */
  $('sizes').innerHTML = E.SIZES.map(s => '<button data-size="' + s.id + '" title="' + s.label + ' square timber – pulls up to ' + fmt.kN(Math.min(s.T, E.JOINT.cap)) + ', ' + fmt.kg(s.massPerM) + ' per metre, ' + fmt.usd(s.costPerM) + ' per metre"><span class="sw" style="height:' + (3 + s.id * 3) + 'px"></span>' + s.label + '</button>').join('');
  document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { S.tool = b.dataset.tool; updateButtons(); });
  document.querySelectorAll('#sizes button').forEach(b => b.onclick = () => { S.size = +b.dataset.size; if (S.tool !== 'build') S.tool = 'build'; updateButtons(); });
  $('undoBtn').onclick = undo; $('redoBtn').onclick = redo; $('clearBtn').onclick = clearAll;
  $('liveSel').onchange = e => { S.liveView = e.target.value; S.live = S.liveView !== 'off'; store.set('liveView', S.liveView); computeLive(); renderStats(); updateButtons(); };
  $('testBtn').onclick = startTest;
  $('replayBtn').onclick = () => { S.mode = 'edit'; startTest(); };
  $('editBtn').onclick = () => { exitTest(); renderStats(); };
  $('posSlider').addEventListener('input', e => {
    const t = S.test; if (!t || S.mode !== 'inspect') return;
    setInspect(t.xStart + (t.xEnd - t.xStart) * (+e.target.value) / 1000);
  });
  document.querySelectorAll('#speedSeg button').forEach(b => b.onclick = () => {
    S.speed = +b.dataset.speed;
    document.querySelectorAll('#speedSeg button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });
  $('loadsSel').onchange = e => { S.loads = e.target.value; };
  $('mloadsSel').onchange = e => { S.mloads = e.target.value; };
  $('exagSel').onchange = e => {
    S.exag = +e.target.value;
    if (S.mode === 'inspect') setInspect(S.inspectX);
  };
  $('levelBtn').onclick = openLevels;
  $('guideBtn').onclick = openGuide;
  $('notebookBtn').onclick = openNotebook;
  $('helpBtn').onclick = () => $('dlgHelp').showModal();
  document.querySelectorAll('dialog').forEach(dl => {
    dl.querySelectorAll('[data-close]').forEach(b => b.onclick = () => dl.close());
    dl.addEventListener('click', e => { if (e.target === dl) dl.close(); });
  });
  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]')) return;
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (k === ' ') { e.preventDefault(); if (S.mode === 'edit') startTest(); return; }
    if (k === 'escape') { if (S.mode !== 'edit') { exitTest(); renderStats(); } return; }
    if (S.mode !== 'edit') return;
    if (k === 'b') S.tool = 'build'; else if (k === 'r') S.tool = 'road'; else if (k === 'm') S.tool = 'move'; else if (k === 'd' || k === 'delete') S.tool = 'delete';
    else if (k >= '1' && k <= '4') { S.size = +k - 1; S.tool = 'build'; }
    else return;
    updateButtons();
  });
  const ro = new ResizeObserver(() => { fit(); });
  ro.observe(stage);
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', readPalette);
  }
  new MutationObserver(readPalette).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    S.time += dt;
    try {
      if (S.mode === 'test') updateTest(dt * S.speed);
      draw();
    } catch (err) {
      console.error(err);
    }
    requestAnimationFrame(frame);
  }

  function start(data) {
    readPalette();
    S.liveView = store.get('liveView', store.get('live', false) ? 'both' : 'off');
    if (!['off', 'members', 'joints', 'both'].includes(S.liveView)) S.liveView = 'off';
    S.live = S.liveView !== 'off';
    $('liveSel').value = S.liveView;
    let li = LEVELS.findIndex(l => l.id === store.get('level', 'creek'));
    let design = null;
    if (data && typeof data.li === 'number') { li = data.li; design = data.design; S.tool = data.tool || S.tool; S.size = data.size != null ? data.size : S.size; }
    loadLevel(li < 0 ? 0 : li, design);
    updateButtons();
    requestAnimationFrame(frame);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { readPalette(); });
  }
  if (window.claude && window.claude.hot && window.claude.hot.snapshot) {
    try { window.claude.hot.snapshot(() => ({ li: S.li, design: cleanDesign(S.design), tool: S.tool, size: S.size })); } catch (e) { /* ignore */ }
  }
  if (window.claude && window.claude.hot && window.claude.hot.ready) window.claude.hot.ready(start);
  else start((window.claude && window.claude.hot && window.claude.hot.data) || {});

  // exposed for automated tests
  window.__bridgeLab = { S, loadLevel, startTest, planMember, commitMember, snap, exitTest, finishTest, setInspect, E, LEVELS };
})();
