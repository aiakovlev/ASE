/* ==========================================================================
   Bridge Lab – structural engine
   2D pin-jointed truss, linear direct stiffness method.
   Units: metres, newtons, kilograms. g = 10 N/kg.
   Sign convention for member force N: tension positive, compression negative.
   ========================================================================== */
(function (root) {
  'use strict';

  const G = 10; // N/kg

  const WOOD = {
    name: 'Structural softwood (Douglas fir)',
    density: 500,   // kg/m^3
    E: 11e9,        // Pa, stiffness along the grain
    ft: 30e6,       // Pa, tension strength along the grain
    fc: 25e6        // Pa, crushing strength along the grain
  };

  // Square timber sections
  const SIZES = [
    { id: 0, label: '5 cm',  b: 0.05, costPerM: 5 },
    { id: 1, label: '10 cm', b: 0.10, costPerM: 14 },
    { id: 2, label: '15 cm', b: 0.15, costPerM: 28 },
    { id: 3, label: '20 cm', b: 0.20, costPerM: 48 }
  ].map(s => Object.assign(s, {
    A: s.b * s.b,
    I: Math.pow(s.b, 4) / 12,
    massPerM: WOOD.density * s.b * s.b,
    T: WOOD.ft * s.b * s.b,
    Ccrush: WOOD.fc * s.b * s.b
  }));

  const DECK = { massPerM: 40, costPerM: 40, maxLen: 4, maxSlope: 0.34 };
  const JOINT = { mass: 12, cost: 60, cap: 450e3 };   // steel gusset plate + bolts
  const MAX_LEN = 10;                                 // longest timber available
  const TRUCK = { wheelbase: 4, frontFrac: 0.35, rearFrac: 0.65, front: 1.3, back: 1.5 };

  /* ---------------- member properties ---------------- */

  function memberLength(d, m) {
    const a = d.joints[m.a], b = d.joints[m.b];
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  function memberProps(d, m) {
    const s = SIZES[m.size];
    const L = memberLength(d, m);
    const Pcr = Math.PI * Math.PI * WOOD.E * s.I / (L * L);
    const C = Math.min(s.Ccrush, Pcr);
    return {
      L, A: s.A, size: s,
      T: s.T, C, Pcr, Ccrush: s.Ccrush,
      buckles: Pcr < s.Ccrush,
      mass: s.massPerM * L + (m.road ? DECK.massPerM * L : 0),
      cost: s.costPerM * L + (m.road ? DECK.costPerM * L : 0)
    };
  }

  // Effective capacity: the member or its connection, whichever is weaker.
  function effectiveCaps(p) {
    const Teff = Math.min(p.T, JOINT.cap);
    const Ceff = Math.min(p.C, JOINT.cap);
    return {
      Teff, Ceff,
      causeT: p.T <= JOINT.cap ? 'tension' : 'joint',
      causeC: p.C <= JOINT.cap ? (p.buckles ? 'buckle' : 'crush') : 'joint'
    };
  }

  function jointDegrees(d, active) {
    const deg = new Int32Array(d.joints.length);
    d.members.forEach((m, i) => { if (!active || active[i]) { deg[m.a]++; deg[m.b]++; } });
    return deg;
  }

  function totals(d) {
    let mass = 0, cost = 0, timber = 0;
    d.members.forEach(m => {
      const p = memberProps(d, m);
      mass += p.mass; cost += p.cost; timber += p.L;
    });
    const deg = jointDegrees(d);
    let nj = 0;
    for (let j = 0; j < deg.length; j++) if (deg[j] > 0) nj++;
    mass += nj * JOINT.mass;
    cost += nj * JOINT.cost;
    return { mass, cost, joints: nj, members: d.members.length, timber };
  }

  /* ---------------- dense LU with partial pivoting ---------------- */

  function luFactor(A, n) {
    const piv = new Int32Array(n);
    let maxDiag = 0;
    for (let i = 0; i < n; i++) maxDiag = Math.max(maxDiag, Math.abs(A[i * n + i]));
    const tol = 1e-9 * (maxDiag || 1);
    for (let k = 0; k < n; k++) {
      let p = k, best = Math.abs(A[k * n + k]);
      for (let i = k + 1; i < n; i++) {
        const v = Math.abs(A[i * n + k]);
        if (v > best) { best = v; p = i; }
      }
      if (best < tol) return { ok: false, failAt: k };
      piv[k] = p;
      if (p !== k) {
        for (let j = 0; j < n; j++) {
          const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t;
        }
      }
      const akk = A[k * n + k];
      for (let i = k + 1; i < n; i++) {
        const f = (A[i * n + k] /= akk);
        if (f !== 0) {
          const ri = i * n, rk = k * n;
          for (let j = k + 1; j < n; j++) A[ri + j] -= f * A[rk + j];
        }
      }
    }
    return { ok: true, A, piv, n };
  }

  function luSolve(f, b) {
    const n = f.n, A = f.A, x = Float64Array.from(b);
    for (let k = 0; k < n; k++) {
      const p = f.piv[k];
      if (p !== k) { const t = x[k]; x[k] = x[p]; x[p] = t; }
    }
    for (let i = 0; i < n; i++) {
      let s = x[i];
      for (let j = 0; j < i; j++) s -= A[i * n + j] * x[j];
      x[i] = s;
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = x[i];
      for (let j = i + 1; j < n; j++) s -= A[i * n + j] * x[j];
      x[i] = s / A[i * n + i];
    }
    return x;
  }

  /* ---------------- road path ---------------- */

  // Follows road members from the left road anchor to the right one.
  function roadPath(d, level, active) {
    const start = level.roadStart, end = level.roadEnd;
    const path = [start];
    const segs = [];
    let cur = start;
    let guard = 0;
    while (cur !== end && guard++ < 500) {
      const options = [];
      d.members.forEach((m, i) => {
        if (!m.road || (active && !active[i])) return;
        let other = -1;
        if (m.a === cur) other = m.b; else if (m.b === cur) other = m.a;
        if (other >= 0 && d.joints[other].x > d.joints[cur].x + 1e-9) options.push({ i, other });
      });
      if (options.length === 0) return { ok: false, reason: 'gap', at: cur, path, segs };
      if (options.length > 1) return { ok: false, reason: 'fork', at: cur, path, segs };
      segs.push(options[0].i);
      cur = options[0].other;
      path.push(cur);
    }
    return { ok: cur === end, reason: cur === end ? '' : 'gap', at: cur, path, segs };
  }

  /* ---------------- analysis ---------------- */

  function Analysis(design, level, removed) {
    this.design = design;
    this.level = level;
    const J = design.joints, M = design.members;
    const n = J.length, m = M.length;
    this.n = n; this.m = m;

    const active = new Uint8Array(m).fill(1);
    if (removed) removed.forEach(i => { active[i] = 0; });
    this.active = active;

    this.props = M.map(mm => memberProps(design, mm));
    this.caps = this.props.map(effectiveCaps);
    const deg = jointDegrees(design, active);
    this.deg = deg;

    // degrees of freedom
    const dof = new Int32Array(2 * n).fill(-1);
    let nf = 0;
    for (let j = 0; j < n; j++) {
      if (deg[j] === 0) continue;
      const a = J[j].anchor;
      if (!a) { dof[2 * j] = nf++; dof[2 * j + 1] = nf++; }
      else if (a === 'roller') { dof[2 * j] = nf++; }
    }
    this.dof = dof; this.nf = nf;

    // geometry cache
    const cs = new Float64Array(2 * m), k = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const a = J[M[i].a], b = J[M[i].b];
      const L = this.props[i].L;
      cs[2 * i] = (b.x - a.x) / L; cs[2 * i + 1] = (b.y - a.y) / L;
      k[i] = WOOD.E * this.props[i].A / L;
    }
    this.cs = cs; this.k = k;

    // stiffness matrix
    const K = new Float64Array(nf * nf);
    const add = (r, c, v) => { if (r >= 0 && c >= 0) K[r * nf + c] += v; };
    for (let i = 0; i < m; i++) {
      if (!active[i]) continue;
      const c = cs[2 * i], s = cs[2 * i + 1], kk = k[i];
      const e = [dof[2 * M[i].a], dof[2 * M[i].a + 1], dof[2 * M[i].b], dof[2 * M[i].b + 1]];
      const v = [-c, -s, c, s];
      for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) add(e[r], e[q], kk * v[r] * v[q]);
    }
    this.K0 = Float64Array.from(K);
    const f = nf > 0 ? luFactor(K, nf) : { ok: true, n: 0, A: K, piv: new Int32Array(0) };
    this.stable = f.ok;
    this.lu = f;

    // dead load (self weight), applied at joints
    const dead = new Float64Array(2 * n);
    for (let i = 0; i < m; i++) {
      if (!active[i]) continue;
      const w = this.props[i].mass * G / 2;
      dead[2 * M[i].a + 1] -= w; dead[2 * M[i].b + 1] -= w;
    }
    for (let j = 0; j < n; j++) if (deg[j] > 0) dead[2 * j + 1] -= JOINT.mass * G;
    this.deadLoad = dead;

    this.road = roadPath(design, level, active);
    this.unstableJoints = this.stable ? [] : this.findUnstableJoints();
    if (this.stable) {
      const r = this.solveLoad(dead);
      this.deadU = r.u; this.deadN = r.N;
    }
    this._unitCache = new Map();
  }

  Analysis.prototype.solveLoad = function (load) {
    const nf = this.nf, n = this.n, dof = this.dof;
    const b = new Float64Array(nf);
    for (let d = 0; d < 2 * n; d++) if (dof[d] >= 0) b[dof[d]] = load[d];
    const x = nf > 0 ? luSolve(this.lu, b) : b;
    const u = new Float64Array(2 * n);
    for (let d = 0; d < 2 * n; d++) if (dof[d] >= 0) u[d] = x[dof[d]];
    return { u, N: this.forcesFromU(u) };
  };

  Analysis.prototype.forcesFromU = function (u) {
    const M = this.design.members, N = new Float64Array(this.m);
    for (let i = 0; i < this.m; i++) {
      if (!this.active[i]) continue;
      const a = M[i].a, b = M[i].b;
      N[i] = this.k[i] * ((u[2 * b] - u[2 * a]) * this.cs[2 * i] + (u[2 * b + 1] - u[2 * a + 1]) * this.cs[2 * i + 1]);
    }
    return N;
  };

  // Soft springs on every free DOF reveal which joints can move without resistance.
  Analysis.prototype.findUnstableJoints = function () {
    const nf = this.nf, n = this.n;
    if (nf === 0) return [];
    const K = Float64Array.from(this.K0);
    let maxDiag = 0;
    for (let i = 0; i < nf; i++) maxDiag = Math.max(maxDiag, K[i * nf + i]);
    const ks = 1e-7 * (maxDiag || 1);
    for (let i = 0; i < nf; i++) K[i * nf + i] += ks;
    const f = luFactor(K, nf);
    if (!f.ok) return [];
    const b = new Float64Array(nf);
    let seed = 12345;
    for (let i = 0; i < nf; i++) { seed = seed * 16807 % 2147483647; b[i] = 1000 * (0.5 + seed / 2147483647); }
    const x = luSolve(f, b);
    const out = [];
    const lim = 1000 / ks * 0.02;
    for (let j = 0; j < n; j++) {
      let mag = 0;
      for (let c = 0; c < 2; c++) { const d = this.dof[2 * j + c]; if (d >= 0) mag = Math.max(mag, Math.abs(x[d])); }
      if (mag > lim) out.push(j);
    }
    return out;
  };

  // Load vector for a truck of 1 kg with its front axle at xf.
  Analysis.prototype.truckLoad = function (xf, massKg) {
    const load = new Float64Array(2 * this.n);
    const path = this.road.path, J = this.design.joints;
    if (!this.road.ok) return load;
    const W = (massKg == null ? 1 : massKg) * G;
    const axles = [[xf, TRUCK.frontFrac], [xf - TRUCK.wheelbase, TRUCK.rearFrac]];
    for (const [x, frac] of axles) {
      for (let s = 0; s < path.length - 1; s++) {
        const p = J[path[s]], q = J[path[s + 1]];
        if (x >= p.x - 1e-9 && x <= q.x + 1e-9) {
          const t = Math.min(1, Math.max(0, (x - p.x) / (q.x - p.x)));
          load[2 * path[s] + 1] -= (1 - t) * frac * W;
          load[2 * path[s + 1] + 1] -= t * frac * W;
          break;
        }
      }
    }
    return load;
  };

  Analysis.prototype.unitForces = function (xf) {
    const key = Math.round(xf * 1000);
    let r = this._unitCache.get(key);
    if (!r) {
      r = this.solveLoad(this.truckLoad(xf, 1));
      this._unitCache.set(key, r);
      if (this._unitCache.size > 4000) this._unitCache.clear();
    }
    return r;
  };

  // Forces with a truck of massKg at position xf (dead load included).
  Analysis.prototype.state = function (xf, massKg) {
    const unit = (xf == null || !massKg) ? null : this.unitForces(xf);
    const N = new Float64Array(this.m), u = new Float64Array(2 * this.n);
    for (let i = 0; i < this.m; i++) N[i] = this.deadN[i] + (unit ? massKg * unit.N[i] : 0);
    for (let d = 0; d < 2 * this.n; d++) u[d] = this.deadU[d] + (unit ? massKg * unit.u[d] : 0);
    const util = new Float64Array(this.m);
    for (let i = 0; i < this.m; i++) {
      if (!this.active[i]) continue;
      util[i] = N[i] >= 0 ? N[i] / this.caps[i].Teff : -(-N[i] / this.caps[i].Ceff);
    }
    // joint load = largest member force meeting at the joint
    const jointLoad = new Float64Array(this.n);
    const M = this.design.members;
    for (let i = 0; i < this.m; i++) {
      if (!this.active[i]) continue;
      const a = Math.abs(N[i]);
      if (a > jointLoad[M[i].a]) jointLoad[M[i].a] = a;
      if (a > jointLoad[M[i].b]) jointLoad[M[i].b] = a;
    }
    // support reactions
    const load = this.deadLoad.slice();
    if (unit) {
      const tl = this.truckLoad(xf, massKg);
      for (let d = 0; d < load.length; d++) load[d] += tl[d];
    }
    const reactions = [];
    this.design.joints.forEach((jt, j) => {
      if (!jt.anchor || this.deg[j] === 0) return;
      let rx = -load[2 * j], ry = -load[2 * j + 1];
      for (let i = 0; i < this.m; i++) {
        if (!this.active[i]) continue;
        let ex, ey;
        if (M[i].a === j) { ex = this.cs[2 * i]; ey = this.cs[2 * i + 1]; }
        else if (M[i].b === j) { ex = -this.cs[2 * i]; ey = -this.cs[2 * i + 1]; }
        else continue;
        rx -= N[i] * ex; ry -= N[i] * ey;
      }
      if (jt.anchor === 'roller') rx = 0;
      reactions.push({ joint: j, rx, ry });
    });
    return { N, u, util, jointLoad, reactions };
  };

  // Front-axle positions where a member force can reach its extreme value:
  // influence lines are straight between road joints, so extremes occur when an axle sits on a joint.
  Analysis.prototype.criticalPositions = function () {
    const J = this.design.joints, path = this.road.path;
    const xs = new Set();
    const x0 = J[path[0]].x, x1 = J[path[path.length - 1]].x;
    path.forEach(j => {
      const x = J[j].x;
      [x, x + TRUCK.wheelbase].forEach(v => { if (v >= x0 - 1e-9 && v <= x1 + TRUCK.wheelbase + 1e-9) xs.add(Math.round(v * 1000) / 1000); });
    });
    return Array.from(xs).sort((a, b) => a - b);
  };

  // Maximum truck mass, the element that fails first, and the envelope at the design load.
  Analysis.prototype.capacity = function (designMassKg) {
    if (!this.stable || !this.road.ok) return null;
    const m = this.m, D = this.deadN, caps = this.caps, M = this.design.members;
    const positions = this.criticalPositions();
    let best = { W: Infinity, member: -1, pos: null, sign: 0, cause: '' };
    const consider = (W, i, pos, sign) => {
      if (W < best.W) {
        best = { W: Math.max(0, W), member: i, pos, sign, cause: sign > 0 ? caps[i].causeT : caps[i].causeC };
      }
    };
    for (let i = 0; i < m; i++) {
      if (!this.active[i]) continue;
      if (D[i] > caps[i].Teff) consider(0, i, null, 1);
      if (-D[i] > caps[i].Ceff) consider(0, i, null, -1);
    }
    const envT = new Float64Array(m), envC = new Float64Array(m), envU = new Float64Array(m);
    const envPos = new Float64Array(m);
    const Wd = designMassKg || 0;
    for (let i = 0; i < m; i++) { envT[i] = Math.max(0, D[i]); envC[i] = Math.max(0, -D[i]); }
    for (const p of positions) {
      const uN = this.unitForces(p).N;
      for (let i = 0; i < m; i++) {
        if (!this.active[i]) continue;
        const ui = uN[i];
        if (ui > 1e-12) consider((caps[i].Teff - D[i]) / ui, i, p, 1);
        else if (ui < -1e-12) consider((caps[i].Ceff + D[i]) / -ui, i, p, -1);
        const F = D[i] + Wd * ui;
        if (F > envT[i]) envT[i] = F;
        if (-F > envC[i]) envC[i] = -F;
      }
    }
    for (let i = 0; i < m; i++) {
      if (!this.active[i]) continue;
      const uT = envT[i] / caps[i].Teff, uC = envC[i] / caps[i].Ceff;
      envU[i] = Math.max(uT, uC);
    }
    // joint envelope
    const jointEnv = new Float64Array(this.n);
    for (let i = 0; i < m; i++) {
      if (!this.active[i]) continue;
      const v = Math.max(envT[i], envC[i]);
      if (v > jointEnv[M[i].a]) jointEnv[M[i].a] = v;
      if (v > jointEnv[M[i].b]) jointEnv[M[i].b] = v;
    }
    if (!isFinite(best.W)) best.W = 1e6;
    best.W = Math.min(best.W, 1e6);
    if (best.member >= 0 && best.cause === 'joint') {
      // report the end joint that carries the most force overall
      const mm = M[best.member];
      best.joint = jointEnv[mm.a] >= jointEnv[mm.b] ? mm.a : mm.b;
    }
    return { maxLoad: best.W, govern: best, envT, envC, envU, jointEnv, positions };
  };

  /* ---------------- labels ---------------- */

  // Readable labels: joints and members numbered left to right.
  function makeLabels(d) {
    const jo = d.joints.map((j, i) => i).sort((a, b) => (d.joints[a].x - d.joints[b].x) || (d.joints[a].y - d.joints[b].y));
    const jl = new Array(d.joints.length);
    let c = 1;
    const deg = jointDegrees(d);
    jo.forEach(i => { jl[i] = (deg[i] > 0 || d.joints[i].anchor) ? 'J' + (c++) : ''; });
    const mid = m => [(d.joints[m.a].x + d.joints[m.b].x) / 2, (d.joints[m.a].y + d.joints[m.b].y) / 2];
    const mo = d.members.map((m, i) => i).sort((a, b) => {
      const pa = mid(d.members[a]), pb = mid(d.members[b]);
      return (pa[0] - pb[0]) || (pa[1] - pb[1]);
    });
    const ml = new Array(d.members.length);
    mo.forEach((i, k) => { ml[i] = 'M' + (k + 1); });
    return { joint: jl, member: ml };
  }

  const api = {
    G, WOOD, SIZES, DECK, JOINT, MAX_LEN, TRUCK,
    memberLength, memberProps, effectiveCaps, totals, roadPath, Analysis,
    luFactor, luSolve, makeLabels, jointDegrees
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BridgeEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
