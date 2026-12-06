// Helpers to build designs from coordinate lists in tests.
function makeDesign(level, members) {
  const joints = level.anchors.map(a => ({ x: a.x, y: a.y, anchor: a.type }));
  const key = (x, y) => x + ',' + y;
  const idx = new Map(joints.map((j, i) => [key(j.x, j.y), i]));
  const get = (x, y) => {
    const k = key(x, y);
    if (!idx.has(k)) { idx.set(k, joints.length); joints.push({ x, y }); }
    return idx.get(k);
  };
  const ms = members.map(([x1, y1, x2, y2, size, road]) => ({ a: get(x1, y1), b: get(x2, y2), size, road: !!road }));
  return { joints, members: ms };
}
module.exports = { makeDesign };
