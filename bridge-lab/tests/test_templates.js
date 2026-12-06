const E = require('../src/engine.js');
const T = require('../src/templates.js');
let fails = 0;
for (const t of T.TEMPLATES) {
  const r = T.analyseTemplate(t, E);
  if (t.beam) continue;
  if (!r.N) { console.log('FAIL unstable', t.name); fails++; continue; }
  const sign = (x1, y1, x2, y2) => {
    const i = r.d.members.findIndex(m => {
      const a = r.d.joints[m.a], b = r.d.joints[m.b];
      return (a.x === x1 && a.y === y1 && b.x === x2 && b.y === y2) || (a.x === x2 && a.y === y2 && b.x === x1 && b.y === y1);
    });
    return r.N[i];
  };
  const out = r.d.members.map((m, i) => {
    const a = r.d.joints[m.a], b = r.d.joints[m.b];
    return `(${a.x},${a.y})-(${b.x},${b.y}) ${(r.N[i] / 1000).toFixed(1)}`;
  });
  console.log('OK', t.name, '\n   ', out.join(' | '));
  t._sign = sign;
}
const tt = n => T.TEMPLATES.find(t => t.name === n)._sign;
const chk = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
chk(tt('King post')(6, 0, 6, 3) > 0 && tt('King post')(0, 0, 6, 3) < 0, 'King post: post pulled, slopes pushed');
chk(tt('Pratt truss')(2, 3, 4, 0) > 0 && tt('Pratt truss')(4, 3, 6, 0) > 0 && tt('Pratt truss')(4, 0, 4, 3) < 0, 'Pratt: diagonal pulled, vertical pushed');
chk(tt('Howe truss')(2, 0, 4, 3) < 0 && tt('Howe truss')(4, 0, 4, 3) > 0 && tt('Howe truss')(2, 0, 2, 3) > 0, 'Howe: diagonal pushed, vertical pulled');
chk(tt('Deck truss')(3, -3, 6, -3) > 0 && tt('Deck truss')(0, 0, 3, 0) < 0, 'Deck truss: bottom chord pulled, road pushed');
chk(tt('Deck arch')(2, -2.2, 4, -1.2) < 0, 'Deck arch: arch pushed');
chk(tt('Tied arch')(4, 3.2, 6, 3.5) < 0 && tt('Tied arch')(0, 0, 2, 0) > 0, 'Tied arch: arch pushed, tie pulled');
chk(tt('Cable-stayed')(0, 5, 4, 0) > 0 && tt('Cable-stayed')(-3, 0, 0, 5) > 0 && tt('Cable-stayed')(0, 0, 0, 5) < 0, 'Cable-stayed: stays and backstay pulled, tower pushed');
chk(tt('Warren truss')(0, 0, 1.5, 2.6) < 0 && tt('Warren truss')(1.5, 2.6, 3, 0) > 0, 'Warren: diagonals alternate');
console.log(fails ? fails + ' FAILURES' : 'ALL PASS');
// new types
const t2 = n => { const t = T.TEMPLATES.find(x => x.name === n); return t && t._sign; };
chk(T.TEMPLATES.every(t => t.beam || t._sign), 'every template is stable');
chk(t2('Continuous truss')(10.5, 2.6, 13.5, 2.6) > 0 && t2('Continuous truss')(9, 0, 12, 0) < 0, 'Continuous: over the pier top chord pulled, bottom pushed');
chk(t2('Suspension')(4, 3.39, 8, 1.82) > 0 && t2('Suspension')(0, 0, 0, 6) < 0 && t2('Suspension')(8, 0, 8, 1.82) > 0, 'Suspension: cable and hangers pulled, tower pushed');
chk(t2('K truss')(3, 2, 6, 4) !== undefined, 'K truss exists');
chk(t2('Parker truss')(2, 3 - 0.8, 4, 0) > 0, 'Parker: diagonal pulled like a Pratt');
chk(t2('Cantilever truss')(3, 2.5, 6, 4) > 0 && t2('Cantilever truss')(3, 0, 6, 0) < 0, 'Cantilever: over the pier top chord pulled, bottom pushed');
console.log('templates:', T.TEMPLATES.map(t => t.name + ' [' + t.group + ']').join(', '));
console.log(fails ? fails + ' FAILURES' : 'ALL PASS (with new types)');
