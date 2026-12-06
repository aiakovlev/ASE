// Builds reference designs for each level, auto-sizes members, and reports cost, mass, efficiency.
const E = require('../src/engine.js');
const LEVELS = require('../src/levels.js');
const { makeDesign } = require('./helpers.js');
const byId = id => LEVELS.find(l => l.id === id);

function autosize(level, d, target) {
  d.members.forEach(m => { m.size = 0; });
  for (let it = 0; it < 400; it++) {
    const an = new E.Analysis(d, level);
    if (!an.stable) return { err: 'unstable ' + an.unstableJoints.map(j => JSON.stringify(d.joints[j])).join(' ') };
    if (!an.road.ok) return { err: 'road ' + an.road.reason };
    const cap = an.capacity(level.truckMass);
    if (cap.maxLoad >= target) return { an, cap };
    const g = cap.govern.member;
    if (d.members[g].size >= 3) return { an, cap, maxed: true };
    d.members[g].size++;
  }
  return { err: 'no converge' };
}

function report(name, level, members, margin = 1.15) {
  const d = makeDesign(level, members.map(m => [m[0], m[1], m[2], m[3], 1, m[4]]));
  // check member validity: lengths
  d.members.forEach(m => {
    const L = E.memberLength(d, m);
    if (L > (m.road ? E.DECK.maxLen : E.MAX_LEN) + 1e-9) console.log('  !! too long', JSON.stringify(d.joints[m.a]), JSON.stringify(d.joints[m.b]), L.toFixed(2));
  });
  const r = autosize(level, d, level.truckMass * margin);
  if (r.err) { console.log(level.id.padEnd(11), name.padEnd(20), 'ERROR', r.err); return; }
  const t = E.totals(d);
  const sizes = [0, 0, 0, 0]; d.members.forEach(m => sizes[m.size]++);
  console.log(level.id.padEnd(11), name.padEnd(20),
    'max', (r.cap.maxLoad / 1000).toFixed(1).padStart(5), 't',
    ' mass', t.mass.toFixed(0).padStart(5),
    ' cost $', t.cost.toFixed(0).padStart(5), '/', level.budget,
    ' eff', (r.cap.maxLoad / t.mass).toFixed(2).padStart(5),
    ' sizes', sizes.join('/'), r.maxed ? 'MAXED' : '', ' govern', r.cap.govern.cause);
  return d;
}
const road = (x0, x1, step, y = 0) => { const a = []; for (let x = x0; x < x1; x += step) a.push([x, y, x + step, y, 1]); return a; };

// Level 1
const L1 = byId('creek');
report('King post', L1, [...road(0, 8, 4), [0, 0, 4, 2], [4, 2, 8, 0], [4, 0, 4, 2]]);
report('Queen post', L1, [...road(0, 8, 2), [0, 0, 2, 2], [2, 2, 6, 2], [6, 2, 8, 0], [2, 0, 2, 2], [6, 0, 6, 2], [2, 2, 4, 0], [6, 2, 4, 0]]);
report('Tall king post', L1, [...road(0, 8, 4), [0, 0, 4, 3], [4, 3, 8, 0], [4, 0, 4, 3]]);

// Level 2: 16 m through trusses
const L2 = byId('channel');
const pratt16 = h => [...road(0, 16, 4), [4, h, 8, h, 0], [8, h, 12, h, 0], [0, 0, 4, h], [12, h, 16, 0], [4, 0, 4, h], [8, 0, 8, h], [12, 0, 12, h], [4, h, 8, 0], [12, h, 8, 0]];
report('Pratt h=4', L2, pratt16(4));
report('Pratt h=3', L2, pratt16(3));
report('Howe h=4', L2, [...road(0, 16, 4), [4, 4, 8, 4], [8, 4, 12, 4], [0, 0, 4, 4], [12, 4, 16, 0], [4, 0, 4, 4], [8, 0, 8, 4], [12, 0, 12, 4], [4, 0, 8, 4], [12, 0, 8, 4]]);
report('Warren h=4', L2, [...road(0, 16, 4), [2, 4, 6, 4], [6, 4, 10, 4], [10, 4, 14, 4], [0, 0, 2, 4], [2, 4, 4, 0], [4, 0, 6, 4], [6, 4, 8, 0], [8, 0, 10, 4], [10, 4, 12, 0], [12, 0, 14, 4], [14, 4, 16, 0]]);

// Level 3: deck truss
const L3 = byId('flightpath');
report('Deck Pratt', L3, [...road(0, 16, 4), [0, -4, 4, -4], [4, -4, 8, -4], [8, -4, 12, -4], [12, -4, 16, -4], [4, 0, 4, -4], [8, 0, 8, -4], [12, 0, 12, -4], [0, 0, 4, -4], [4, 0, 8, -4], [12, 0, 8, -4], [16, 0, 12, -4]]);
report('Deck arch', L3, [...road(0, 16, 4), [0, -4, 4, -1], [4, -1, 8, 0], [8, 0, 12, -1], [12, -1, 16, -4], [4, 0, 4, -1], [12, 0, 12, -1], [0, 0, 4, -1], [16, 0, 12, -1]]);

// Level 4: canyon arch
const L4 = byId('canyon');
report('Deck arch', L4, [...road(0, 24, 4),
  [3, -8, 5, -5], [5, -5, 8, -3], [8, -3, 12, -2], [12, -2, 16, -3], [16, -3, 19, -5], [19, -5, 21, -8],
  [4, 0, 5, -5], [8, 0, 8, -3], [12, 0, 12, -2], [16, 0, 16, -3], [20, 0, 19, -5],
  [0, 0, 5, -5], [4, 0, 8, -3], [8, 0, 12, -2], [16, 0, 12, -2], [20, 0, 16, -3], [24, 0, 19, -5]]);
report('Deck truss 24', L4, [...road(0, 24, 4), [1, -4, 4, -4], [4, -4, 8, -4], [8, -4, 12, -4], [12, -4, 16, -4], [16, -4, 20, -4], [20, -4, 23, -4],
  [0, 0, 1, -4], [24, 0, 23, -4], [4, 0, 4, -4], [8, 0, 8, -4], [12, 0, 12, -4], [16, 0, 16, -4], [20, 0, 20, -4], [0, 0, 4, -4], [4, 0, 8, -4], [8, 0, 12, -4], [16, 0, 12, -4], [20, 0, 16, -4], [24, 0, 20, -4], [3, -8, 1, -4], [21, -8, 23, -4]]);

// Level 5: towers + stays + shallow middle truss
const L5 = byId('powerline');
report('Cable-stayed hybrid', L5, [...road(0, 24, 4),
  [0, 0, 0, 4], [0, 4, 0, 8], [-3, 0, 0, 4], [-6, 0, 0, 8], [-3, 0, -3, 4], [-3, 4, 0, 8], [-6, 0, -3, 4], [-3, 4, 0, 4],
  [24, 0, 24, 4], [24, 4, 24, 8], [27, 0, 24, 4], [30, 0, 24, 8], [27, 0, 27, 4], [27, 4, 24, 8], [30, 0, 27, 4], [27, 4, 24, 4],
  [0, 8, 4, 0], [0, 8, 8, 0], [24, 8, 20, 0], [24, 8, 16, 0],
  [8, 0, 10, 3], [10, 3, 14, 3], [14, 3, 16, 0], [10, 3, 12, 0], [12, 0, 14, 3]]);
report('Through truss 3m', L5, [...road(0, 24, 4), [0, 0, 4, 3], [4, 3, 8, 3], [8, 3, 12, 3], [12, 3, 16, 3], [16, 3, 20, 3], [20, 3, 24, 0],
  [4, 0, 4, 3], [8, 0, 8, 3], [12, 0, 12, 3], [16, 0, 16, 3], [20, 0, 20, 3], [4, 3, 8, 0], [8, 3, 12, 0], [16, 3, 12, 0], [20, 3, 16, 0]]);

// Level 6: island
const L6 = byId('island');
const pr = (x0, h) => [[x0, 0, x0 + 4, h], [x0 + 4, h, x0 + 8, h], [x0 + 8, h, x0 + 12, h], [x0 + 12, h, x0 + 16, 0], [x0 + 4, 0, x0 + 4, h], [x0 + 8, 0, x0 + 8, h], [x0 + 12, 0, x0 + 12, h], [x0 + 4, h, x0 + 8, 0], [x0 + 12, h, x0 + 8, 0]];
report('Two Pratt spans', L6, [...road(0, 32, 4), ...pr(0, 4), ...pr(16, 4)]);
report('Continuous truss', L6, [...road(0, 32, 4), [0, 0, 4, 4], [28, 4, 32, 0], ...[4, 8, 12, 16, 20, 24].map(x => [x, 4, x + 4, 4]), ...[4, 8, 12, 16, 20, 24, 28].map(x => [x, 0, x, 4]),
  [4, 4, 8, 0], [8, 4, 12, 0], [12, 0, 16, 4], [16, 4, 20, 0], [20, 0, 24, 4], [24, 0, 28, 4]]);

// Level 7: lab
const L7 = byId('lab');
report('Pratt h=3', L7, [...road(0, 12, 4), [0, 0, 4, 3], [4, 3, 8, 3], [8, 3, 12, 0], [4, 0, 4, 3], [8, 0, 8, 3], [4, 3, 8, 0]]);
report('Warren h=3', L7, [...road(0, 12, 3), [0, 0, 1, 3], [1, 3, 3, 0], [3, 0, 5, 3], [5, 3, 6, 0], [6, 0, 7, 3], [7, 3, 9, 0], [9, 0, 11, 3], [11, 3, 12, 0], [1, 3, 5, 3], [7, 3, 11, 3], [5, 3, 7, 3]]);
report('Deck arch', L7, [...road(0, 12, 4), [0, -3, 4, -1], [4, -1, 8, -1], [8, -1, 12, -3], [4, 0, 4, -1], [8, 0, 8, -1], [0, 0, 4, -1], [12, 0, 8, -1]]);
report('Queen post h=4', L7, [...road(0, 12, 4), [0, 0, 4, 4], [4, 4, 8, 4], [8, 4, 12, 0], [4, 0, 4, 4], [8, 0, 8, 4], [4, 4, 8, 0], [8, 4, 4, 0]]);
