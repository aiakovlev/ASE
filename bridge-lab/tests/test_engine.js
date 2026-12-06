const E = require('../src/engine.js');
const { makeDesign } = require('./helpers.js');
let fails = 0;
const near = (a, b, tol, msg) => {
  const ok = Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
  console.log((ok ? 'PASS ' : 'FAIL ') + msg + ': got ' + a.toFixed(4) + ' expected ' + b.toFixed(4));
  if (!ok) fails++;
};
const check = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

// King post truss: anchors pin (0,0) and roller (8,0)
const lvl = { anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 8, y: 0, type: 'roller' }], roadStart: 0, roadEnd: 1 };
const d = makeDesign(lvl, [
  [0, 0, 4, 0, 1, 1], [4, 0, 8, 0, 1, 1],
  [0, 0, 4, 2, 1], [4, 2, 8, 0, 1], [4, 0, 4, 2, 1]
]);
const an = new E.Analysis(d, lvl);
check(an.stable, 'king post is stable');
check(an.road.ok, 'road path found');
// Unit load: point load of P at midspan joint. Put the truck so both axles... use solveLoad directly
const P = 10000;
const load = new Float64Array(2 * d.joints.length);
const mid = d.joints.findIndex(j => j.x === 4 && j.y === 0);
load[2 * mid + 1] = -P;
const r = an.solveLoad(load);
const find = (x1, y1, x2, y2) => d.members.findIndex(m => {
  const a = d.joints[m.a], b = d.joints[m.b];
  return (a.x === x1 && a.y === y1 && b.x === x2 && b.y === y2) || (a.x === x2 && a.y === y2 && b.x === x1 && b.y === y1);
});
near(r.N[find(4, 0, 4, 2)], P, 1e-6, 'king post vertical tension = P');
near(r.N[find(0, 0, 4, 2)], -P * Math.sqrt(20) / 4, 1e-6, 'top chord compression = P/(2 sin)');
near(r.N[find(0, 0, 4, 0)], P, 1e-6, 'bottom chord tension = P');

// Mechanism: road only with a middle joint
const d2 = makeDesign(lvl, [[0, 0, 4, 0, 1, 1], [4, 0, 8, 0, 1, 1]]);
const an2 = new E.Analysis(d2, lvl);
check(!an2.stable, 'road alone is unstable');
check(an2.unstableJoints.length === 1 && d2.joints[an2.unstableJoints[0]].x === 4, 'unstable joint identified at x=4: ' + JSON.stringify(an2.unstableJoints.map(j => d2.joints[j])));

// Capacity of king post with 10 cm members
const cap = an.capacity(4000);
console.log('King post max load (kg):', cap.maxLoad.toFixed(0), 'governed by', cap.govern);
const tot = E.totals(d);
console.log('mass', tot.mass.toFixed(1), 'cost', tot.cost.toFixed(0));
// Verify by brute force: scan truck positions finely
let worst = Infinity;
for (let x = -1; x <= 13; x += 0.01) {
  const u = an.unitForces(x).N;
  for (let i = 0; i < d.members.length; i++) {
    const c = an.caps[i];
    if (u[i] > 1e-12) worst = Math.min(worst, (c.Teff - an.deadN[i]) / u[i]);
    if (u[i] < -1e-12) worst = Math.min(worst, (c.Ceff + an.deadN[i]) / -u[i]);
  }
}
near(cap.maxLoad, worst, 1e-6, 'critical positions give same max as fine scan');

// Truss with removed member becomes unstable
const an3 = new E.Analysis(d, lvl, new Set([find(4, 0, 4, 2)]));
check(!an3.stable, 'removing the king post makes mechanism');

// Arch with roller support spreads (unstable); with pinned low anchors works
const lvlArch = { anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 8, y: 0, type: 'roller' }], roadStart: 0, roadEnd: 1 };
const dA = makeDesign(lvlArch, [[0, 0, 4, 0, 1, 1], [4, 0, 8, 0, 1, 1], [0, 0, 4, 3, 1], [4, 3, 8, 0, 1], [4, 0, 4, 3, 1]]);
check(new E.Analysis(dA, lvlArch).stable, 'tied version stable');
// Labels
const L = E.makeLabels(d);
console.log('labels', L);
// Performance: Pratt 24 m span with many joints
const lvlP = { anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 24, y: 0, type: 'roller' }], roadStart: 0, roadEnd: 1 };
const mem = [];
for (let x = 0; x < 24; x += 3) { mem.push([x, 0, x + 3, 0, 2, 1]); }
for (let x = 3; x < 21; x += 3) { mem.push([x, 4, x + 3, 4, 2]); }
for (let x = 3; x <= 21; x += 3) mem.push([x, 0, x, 4, 1]);
mem.push([0, 0, 3, 4, 2]); mem.push([21, 4, 24, 0, 2]);
for (let x = 3; x < 12; x += 3) mem.push([x, 4, x + 3, 0, 1]);
for (let x = 12; x < 21; x += 3) mem.push([x, 0, x + 3, 4, 1]);
const dP = makeDesign(lvlP, mem);
const t0 = Date.now();
const anP = new E.Analysis(dP, lvlP);
const capP = anP.capacity(10000);
console.log('Pratt 24m: stable', anP.stable, 'max load', capP.maxLoad.toFixed(0), 'kg; mass', E.totals(dP).mass.toFixed(0), 'cost', E.totals(dP).cost.toFixed(0), 'time ms', Date.now() - t0, capP.govern);
// Pratt: diagonals tension, verticals compression under centred load
const st = anP.state(14, 10000);
const diag = dP.members.findIndex(m => { const a = dP.joints[m.a], b = dP.joints[m.b]; return a.x === 3 && a.y === 4 && b.x === 6 && b.y === 0; });
const vert = dP.members.findIndex(m => { const a = dP.joints[m.a], b = dP.joints[m.b]; return a.x === 6 && a.y === 0 && b.x === 6 && b.y === 4; });
check(st.N[diag] > 0, 'Pratt diagonal in tension (' + (st.N[diag] / 1000).toFixed(1) + ' kN)');
check(st.N[vert] < 0, 'Pratt vertical in compression (' + (st.N[vert] / 1000).toFixed(1) + ' kN)');
// Equilibrium check: sum of vertical reactions = total load
const totalLoad = -anP.deadLoad.reduce((s, v, i) => s + (i % 2 ? v : 0), 0) + 10000 * 10;
const sumRy = st.reactions.reduce((s, r) => s + r.ry, 0);
near(sumRy, totalLoad, 1e-6, 'vertical reactions balance total load (truck fully on bridge)');

console.log(fails ? fails + ' FAILURES' : 'ALL PASS');
process.exit(fails ? 1 : 0);
