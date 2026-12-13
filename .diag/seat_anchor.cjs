const fs = require('fs');
const g = JSON.parse(fs.readFileSync('./assets/c172/c172-common.gltf', 'utf8'));
const nodes = g.nodes;
const parentOf = new Map();
nodes.forEach((n, i) => (n.children || []).forEach(c => parentOf.set(c, i)));

function identity() { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; }
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v += a[4*k + i] * b[4*j + k];
    o[4*j + i] = v;
  }
  return o;
}
function nodeLocalMatrix(n) {
  if (n.matrix) return n.matrix.slice();
  const t = n.translation || [0,0,0];
  const q = n.rotation || [0,0,0,1];
  const s = n.scale || [1,1,1];
  const [x,y,z,w] = q;
  const R = [
    1-2*(y*y+z*z), 2*(x*y)+2*z*w, 2*(x*z)-2*y*w,
    2*(x*y)-2*z*w, 1-2*(x*x+z*z), 2*(y*z)+2*x*w,
    2*(x*z)+2*y*w, 2*(y*z)-2*x*w, 1-2*(x*x+y*y)
  ];
  const m = identity();
  m[0]=R[0]*s[0]; m[1]=R[1]*s[0]; m[2]=R[2]*s[0];
  m[4]=R[3]*s[1]; m[5]=R[4]*s[1]; m[6]=R[5]*s[1];
  m[8]=R[6]*s[2]; m[9]=R[7]*s[2]; m[10]=R[8]*s[2];
  m[12]=t[0]; m[13]=t[1]; m[14]=t[2];
  return m;
}
function worldMatrix(i) {
  let m = nodeLocalMatrix(nodes[i]);
  let p = parentOf.get(i);
  while (p !== undefined) { m = mul(nodeLocalMatrix(nodes[p]), m); p = parentOf.get(p); }
  return m;
}
function applyPoint(m, v) {
  const [x,y,z] = v;
  return [
    m[0]*x+m[4]*y+m[8]*z+m[12],
    m[1]*x+m[5]*y+m[9]*z+m[13],
    m[2]*x+m[6]*y+m[10]*z+m[14]
  ];
}
function quatRotMatrix(q) {
  const [x,y,z,w] = q;
  const R = [
    1-2*(y*y+z*z), 2*(x*y)+2*z*w, 2*(x*z)-2*y*w,
    2*(x*y)-2*z*w, 1-2*(x*x+z*z), 2*(y*z)+2*x*w,
    2*(x*z)+2*y*w, 2*(y*z)-2*x*w, 1-2*(x*x+y*y)
  ];
  return (v) => { const [x,y,z]=v; return [R[0]*x+R[1]*y+R[2]*z, R[3]*x+R[4]*y+R[5]*z, R[6]*x+R[7]*y+R[8]*z]; };
}
const orient = quatRotMatrix([-0.5,-0.5,-0.5,0.5]);

const seatResults = [];
nodes.forEach((n, i) => {
  if (!/seatmounts/i.test(n.name || '')) return;
  if (n.mesh === undefined) { console.log(`node ${n.name}: no mesh (skipped)`); return; }
  const mesh = g.meshes[n.mesh];
  const centers = [];
  for (const prim of mesh.primitives) {
    const acc = g.accessors[prim.attributes.POSITION];
    centers.push([(acc.min[0]+acc.max[0])/2, (acc.min[1]+acc.max[1])/2, (acc.min[2]+acc.max[2])/2]);
  }
  const wm = worldMatrix(i);
  seatResults.push({ name: n.name, worldCenters: centers.map(c => applyPoint(wm, c)) });
});

console.log('SeatMounts nodes (GLTF scene frame):');
seatResults.forEach(s => console.log(s.name, JSON.stringify(s.worldCenters.map(v => v.map(x=>+x.toFixed(3))))));

const oriented = seatResults.flatMap(s => s.worldCenters.map(c => orient(c)));
console.log('\nOriented centers (oriented root frame):');
oriented.forEach(c => console.log(JSON.stringify(c.map(x=>+x.toFixed(3)))));

const frontZ = Math.min(...oriented.map(c => c[2]));
const frontRow = oriented.filter(c => c[2] - frontZ < 0.5);
const leftSeat = frontRow.reduce((a,b) => b[0] < a[0] ? b : a);
const anchor = [leftSeat[0], leftSeat[1] + 0.73, leftSeat[2] - 0.27];
console.log('\nFront row count:', frontRow.length, 'left seat:', leftSeat.map(x=>+x.toFixed(3)));
console.log('Cockpit anchor:', anchor.map(x=>+x.toFixed(3)));
