/* Bridge Lab – reference diagrams for the bridge-type guide.
   Each template is analysed by the same engine under a load spread along the road. */
(function (root) {
  'use strict';
  const R = 1; // road flag
  const TEMPLATES = [
    {
      name: 'King post',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller']],
      members: [[0, 0, 6, 0, R], [6, 0, 12, 0, R], [0, 0, 6, 3], [6, 3, 12, 0], [6, 0, 6, 3]],
      text: 'One triangle with a post in the middle. The sloping members are pushed, the post and the road are pulled. Good for short spans.'
    },
    {
      name: 'Queen post',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller']],
      members: [[0, 0, 4, 0, R], [4, 0, 8, 0, R], [8, 0, 12, 0, R], [0, 0, 4, 3], [4, 3, 8, 3], [8, 3, 12, 0], [4, 0, 4, 3], [8, 0, 8, 3], [4, 3, 8, 0], [8, 3, 4, 0]],
      text: 'Two posts and a flat top beam stretch the king post idea to longer spans. The middle panel needs diagonals, or it folds when the truck is off centre.'
    },
    {
      name: 'Pratt truss',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller']],
      members: [[0, 0, 2, 0, R], [2, 0, 4, 0, R], [4, 0, 6, 0, R], [6, 0, 8, 0, R], [8, 0, 10, 0, R], [10, 0, 12, 0, R],
        [2, 3, 4, 3], [4, 3, 6, 3], [6, 3, 8, 3], [8, 3, 10, 3], [0, 0, 2, 3], [10, 3, 12, 0], [2, 0, 2, 3], [4, 0, 4, 3], [6, 0, 6, 3], [8, 0, 8, 3], [10, 0, 10, 3],
        [2, 3, 4, 0], [4, 3, 6, 0], [10, 3, 8, 0], [8, 3, 6, 0]],
      text: 'Diagonals slope down toward the middle. The diagonals are pulled and the inner verticals are pushed, so the long members work in tension, where they cannot buckle.'
    },
    {
      name: 'Howe truss',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller']],
      members: [[0, 0, 2, 0, R], [2, 0, 4, 0, R], [4, 0, 6, 0, R], [6, 0, 8, 0, R], [8, 0, 10, 0, R], [10, 0, 12, 0, R],
        [2, 3, 4, 3], [4, 3, 6, 3], [6, 3, 8, 3], [8, 3, 10, 3], [0, 0, 2, 3], [10, 3, 12, 0], [2, 0, 2, 3], [4, 0, 4, 3], [6, 0, 6, 3], [8, 0, 8, 3], [10, 0, 10, 3],
        [2, 0, 4, 3], [4, 0, 6, 3], [10, 0, 8, 3], [8, 0, 6, 3]],
      text: 'The mirror image of the Pratt: diagonals slope up toward the middle, so the diagonals are pushed and the verticals are pulled. Common in old timber bridges with iron rods as verticals.'
    },
    {
      name: 'Warren truss',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller']],
      members: [[0, 0, 3, 0, R], [3, 0, 6, 0, R], [6, 0, 9, 0, R], [9, 0, 12, 0, R], [1.5, 2.6, 4.5, 2.6], [4.5, 2.6, 7.5, 2.6], [7.5, 2.6, 10.5, 2.6],
        [0, 0, 1.5, 2.6], [1.5, 2.6, 3, 0], [3, 0, 4.5, 2.6], [4.5, 2.6, 6, 0], [6, 0, 7.5, 2.6], [7.5, 2.6, 9, 0], [9, 0, 10.5, 2.6], [10.5, 2.6, 12, 0]],
      text: 'Equal triangles and no verticals. The diagonals take turns being pushed and pulled. Few members, but the pushed ones must be thick enough not to buckle.'
    },
    {
      name: 'Deck truss',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller']],
      members: [[0, 0, 3, 0, R], [3, 0, 6, 0, R], [6, 0, 9, 0, R], [9, 0, 12, 0, R], [3, -3, 6, -3], [6, -3, 9, -3], [0, 0, 3, -3], [9, -3, 12, 0], [3, 0, 3, -3], [6, 0, 6, -3], [9, 0, 9, -3], [3, -3, 6, 0], [9, -3, 6, 0]],
      text: 'The truss hangs under the road, so nothing sticks up above the traffic. Now the road is the pushed top chord and the bottom chord is pulled.'
    },
    {
      name: 'Deck arch',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller'], [0, -4, 'pin'], [12, -4, 'pin']],
      members: [[0, 0, 2, 0, R], [2, 0, 4, 0, R], [4, 0, 6, 0, R], [6, 0, 8, 0, R], [8, 0, 10, 0, R], [10, 0, 12, 0, R],
        [0, -4, 2, -2.2], [2, -2.2, 4, -1.2], [4, -1.2, 6, -0.9], [6, -0.9, 8, -1.2], [8, -1.2, 10, -2.2], [10, -2.2, 12, -4],
        [2, 0, 2, -2.2], [4, 0, 4, -1.2], [6, 0, 6, -0.9], [8, 0, 8, -1.2], [10, 0, 10, -2.2],
        [0, 0, 2, -2.2], [12, 0, 10, -2.2], [2, 0, 4, -1.2], [10, 0, 8, -1.2]],
      text: 'A curved line of members carries the load down to the canyon walls in compression. The walls must resist the outward push. Posts carry the road down to the arch.'
    },
    {
      name: 'Tied arch',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller']],
      members: [[0, 0, 2, 0, R], [2, 0, 4, 0, R], [4, 0, 6, 0, R], [6, 0, 8, 0, R], [8, 0, 10, 0, R], [10, 0, 12, 0, R],
        [0, 0, 2, 2.2], [2, 2.2, 4, 3.2], [4, 3.2, 6, 3.5], [6, 3.5, 8, 3.2], [8, 3.2, 10, 2.2], [10, 2.2, 12, 0],
        [2, 0, 2, 2.2], [4, 0, 4, 3.2], [6, 0, 6, 3.5], [8, 0, 8, 3.2], [10, 0, 10, 2.2],
        [2, 2.2, 4, 0], [4, 3.2, 6, 0], [8, 3.2, 6, 0], [10, 2.2, 8, 0]],
      text: 'Also called a bowstring. The arch pushes outward, and the road ties its two ends together in tension, so the supports carry only weight, not a sideways push.'
    },
    {
      name: 'Cable-stayed',
      anchors: [[0, 0, 'pin'], [12, 0, 'roller'], [-3, 0, 'pin'], [15, 0, 'pin']],
      members: [[0, 0, 2, 0, R], [2, 0, 4, 0, R], [4, 0, 6, 0, R], [6, 0, 8, 0, R], [8, 0, 10, 0, R], [10, 0, 12, 0, R],
        [0, 0, 0, 5], [12, 0, 12, 5], [-3, 0, 0, 5], [15, 0, 12, 5],
        [0, 5, 2, 0], [0, 5, 4, 0], [0, 5, 6, 0], [12, 5, 10, 0], [12, 5, 8, 0]],
      text: 'Towers on the banks hold the road up with long members in tension. Backstays tie each tower to the ground so it does not tip toward the river.'
    }
  ];


  // ---- generated geometry for the larger diagrams ----
  const range = (a, b, st) => { const o = []; for (let v = a; v <= b + 1e-9; v += st) o.push(Math.round(v * 100) / 100); return o; };
  const roadM = (a, b, st) => range(a, b - st, st).map(x => [x, 0, Math.round((x + st) * 100) / 100, 0, R]);
  function warrenVerticals() {
    const top = [1.5, 4.5, 7.5, 10.5], h = 2.6, m = roadM(0, 12, 1.5);
    for (let i = 0; i < top.length - 1; i++) m.push([top[i], h, top[i + 1], h]);
    top.forEach(x => { m.push([x - 1.5, 0, x, h], [x, h, x + 1.5, 0], [x, 0, x, h]); });
    return m;
  }
  function kTruss() {
    const m = roadM(0, 12, 3);
    m.push([0, 0, 3, 4], [3, 4, 6, 4], [6, 4, 9, 4], [9, 4, 12, 0]);
    [3, 9].forEach(x => { m.push([x, 0, x, 2], [x, 2, x, 4]); });
    m.push([6, 0, 6, 4]);
    m.push([3, 2, 6, 4], [3, 2, 6, 0], [9, 2, 6, 4], [9, 2, 6, 0]);
    return m;
  }
  function parker() {
    const top = [[2, 2.2], [4, 3], [6, 3.3], [8, 3], [10, 2.2]], m = roadM(0, 12, 2);
    m.push([0, 0, 2, 2.2], [10, 2.2, 12, 0]);
    for (let i = 0; i < top.length - 1; i++) m.push([top[i][0], top[i][1], top[i + 1][0], top[i + 1][1]]);
    top.forEach(([x, y]) => m.push([x, 0, x, y]));
    m.push([2, 2.2, 4, 0], [4, 3, 6, 0], [10, 2.2, 8, 0], [8, 3, 6, 0]);
    return m;
  }
  function lattice() {
    const m = roadM(0, 12, 1.5), xs = range(0, 12, 1.5);
    for (let i = 0; i < xs.length - 1; i++) m.push([xs[i], 3, xs[i + 1], 3]);
    m.push([0, 0, 0, 3], [12, 0, 12, 3]);
    // the end panels are braced like real lattice bridges, where the lattice is too sparse
    m.push([0, 0, 1.5, 3], [0, 3, 1.5, 0], [12, 0, 10.5, 3], [12, 3, 10.5, 0]);
    // crossing diagonals both ways, plus light posts that tie the two chords together at every panel point
    xs.forEach(x => { if (x + 4.5 <= 12) m.push([x, 0, x + 4.5, 3]); if (x - 4.5 >= 0) m.push([x, 0, x - 4.5, 3]); if (x > 0 && x < 12) m.push([x, 0, x, 3]); });
    return m;
  }
  function continuous() {
    const m = roadM(0, 24, 3), top = range(1.5, 22.5, 3), h = 2.6;
    for (let i = 0; i < top.length - 1; i++) m.push([top[i], h, top[i + 1], h]);
    top.forEach(x => m.push([x - 1.5, 0, x, h], [x, h, x + 1.5, 0]));
    return m;
  }
  function cantilever() {
    const m = roadM(0, 24, 3);
    // left anchor arm and cantilever arm, deepest over the pier at x = 6
    m.push([0, 0, 3, 2.5], [3, 2.5, 6, 4], [6, 4, 9, 1.5], [3, 0, 3, 2.5], [6, 0, 6, 4], [9, 0, 9, 1.5], [3, 2.5, 6, 0], [6, 4, 9, 0]);
    // right side, mirrored
    m.push([24, 0, 21, 2.5], [21, 2.5, 18, 4], [18, 4, 15, 1.5], [21, 0, 21, 2.5], [18, 0, 18, 4], [15, 0, 15, 1.5], [21, 2.5, 18, 0], [18, 4, 15, 0]);
    // suspended span: its own small truss, joined to the arm tips only at road level
    m.push([9, 0, 10.5, 1.5], [10.5, 1.5, 12, 0], [12, 0, 13.5, 1.5], [13.5, 1.5, 15, 0], [10.5, 1.5, 13.5, 1.5]);
    return m;
  }
  function suspension() {
    const m = roadM(0, 24, 4);
    const cy = x => Math.round((1.3 + 4.7 * Math.pow((x - 12) / 12, 2)) * 100) / 100;
    const cx = [0, 4, 8, 12, 16, 20, 24];
    m.push([0, 0, 0, 6], [24, 0, 24, 6], [-4, 0, 0, 6], [28, 0, 24, 6]);
    for (let i = 0; i < cx.length - 1; i++) m.push([cx[i], i === 0 ? 6 : cy(cx[i]), cx[i + 1], i + 1 === cx.length - 1 ? 6 : cy(cx[i + 1])]);
    [4, 8, 12, 16, 20].forEach(x => m.push([x, 0, x, cy(x)]));
    // stiffening truss under the deck
    const bot = [2, 6, 10, 14, 18, 22];
    for (let i = 0; i < bot.length - 1; i++) m.push([bot[i], -1.2, bot[i + 1], -1.2]);
    bot.forEach(x => m.push([x - 2, 0, x, -1.2], [x, -1.2, x + 2, 0]));
    return m;
  }
  const MORE = {
    'Warren truss with verticals': { anchors: [[0, 0, 'pin'], [12, 0, 'roller']], members: warrenVerticals(),
      text: 'A Warren truss with added verticals. The verticals carry the road’s weight up to the top joints and split the road into shorter pieces.' },
    'K truss': { anchors: [[0, 0, 'pin'], [12, 0, 'roller']], members: kTruss(),
      text: 'Each side vertical is split at mid-height, and two diagonals meet there to make a K. Short pieces buckle less, so K trusses suit deep, long spans.' },
    'Parker truss': { anchors: [[0, 0, 'pin'], [12, 0, 'roller']], members: parker(),
      text: 'A Pratt truss with a curved top chord, deepest in the middle where the bending is greatest. It saves material on longer spans. Also called a camelback truss.' },
    'Lattice truss': { anchors: [[0, 0, 'pin'], [12, 0, 'roller']], members: lattice(),
      text: 'Many crossing diagonals share the load like a net, so each piece can be thin. Old wooden covered bridges used this design because it needs only short, light planks.' },
    'Continuous truss': { span: 24, piers: [12], anchors: [[0, 0, 'roller'], [12, 0, 'pin'], [24, 0, 'roller']], members: continuous(),
      text: 'One truss runs across a middle pier. Over the pier the top chord is pulled and the bottom chord is pushed – the opposite of a single span.' },
    'Cantilever truss': { span: 24, piers: [6, 18], anchors: [[0, 0, 'roller'], [6, 0, 'pin'], [18, 0, 'pin'], [24, 0, 'roller']], members: cantilever(),
      text: 'Each pier holds an arm that reaches over the river, balanced by an anchor arm behind it. A short suspended span joins the two tips. The Forth Bridge in Scotland works this way.' },
    'Suspension': { span: 24, anchors: [[0, 0, 'pin'], [24, 0, 'roller'], [-4, 0, 'pin'], [28, 0, 'pin']], members: suspension(),
      text: 'Main cables hang between towers and hold the road up on vertical hangers. Cables and hangers are pulled, towers are pushed. A stiffening truss under the deck stops the road from swaying.' }
  };
  const ORDER = [
    ['Beam bridge', 'Beam'],
    ['King post', 'Truss'], ['Queen post', 'Truss'], ['Pratt truss', 'Truss'], ['Howe truss', 'Truss'], ['Warren truss', 'Truss'],
    ['Warren truss with verticals', 'Truss'], ['K truss', 'Truss'], ['Parker truss', 'Truss'], ['Lattice truss', 'Truss'],
    ['Deck truss', 'Truss'], ['Continuous truss', 'Truss'], ['Cantilever truss', 'Truss'],
    ['Deck arch', 'Arch'], ['Tied arch', 'Arch'],
    ['Cable-stayed', 'Cable'], ['Suspension', 'Cable']
  ];
  const BEAM = { name: 'Beam bridge', beam: true, anchors: [], members: [],
    text: 'A single stiff beam resting on two supports. It bends: the top is squeezed and the bottom is stretched. Members in this game cannot bend, so a road on its own folds – that is why we need trusses.' };
  const all = TEMPLATES.concat(Object.keys(MORE).map(n => Object.assign({ name: n }, MORE[n])), [BEAM]);
  TEMPLATES.length = 0;
  ORDER.forEach(([n, g]) => { const t = all.find(x => x.name === n); if (t) { t.group = g; TEMPLATES.push(t); } });

  function templateDesign(t) {
    const joints = [];
    const idx = new Map();
    const get = (x, y, anchor) => {
      const k = x + ',' + y;
      if (!idx.has(k)) { idx.set(k, joints.length); joints.push({ x, y }); }
      const j = idx.get(k);
      if (anchor) joints[j].anchor = anchor;
      return j;
    };
    t.anchors.forEach(a => get(a[0], a[1], a[2]));
    const members = t.members.map(m => ({ a: get(m[0], m[1]), b: get(m[2], m[3]), size: 1, road: !!m[4] }));
    return { joints, members };
  }

  // Analyse under a uniform load on the road joints. Returns member forces (N) or null if unstable.
  function analyseTemplate(t, E) {
    if (t.beam) return { d: { joints: [], members: [] }, N: null };
    const d = templateDesign(t);
    const level = { roadStart: 0, roadEnd: 1 };
    const an = new E.Analysis(d, level);
    if (!an.stable) return { d, N: null };
    const load = new Float64Array(2 * d.joints.length);
    const roadJ = new Set();
    d.members.forEach(m => { if (m.road) { roadJ.add(m.a); roadJ.add(m.b); } });
    roadJ.forEach(j => { load[2 * j + 1] -= 10000; });
    const r = an.solveLoad(load);
    return { d, N: r.N };
  }

  const api = { TEMPLATES, templateDesign, analyseTemplate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BRIDGE_TEMPLATES = api;
})(typeof window !== 'undefined' ? window : globalThis);
