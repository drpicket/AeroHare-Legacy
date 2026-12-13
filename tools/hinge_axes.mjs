import fs from 'fs';
const g = JSON.parse(fs.readFileSync('assets/c172/c172-common.gltf','utf8'));
const nodes = g.nodes;

// Build parent map from children lists (GLTF nodes have no explicit parent field).
const parentOf = new Array(nodes.length).fill(-1);
for (let i = 0; i < nodes.length; i++) {
  for (const c of (nodes[i].children || [])) parentOf[c] = i;
}

// Quaternion -> 3x3 rotation matrix. GLTF quaternion order is [x,y,z,w].
function rotMat(r){
  const [x,y,z,w]=r;
  return [
    [1-4*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
    [2*(x*y+z*w), 1-4*(x*x+z*z), 2*(y*z-x*w)],
    [2*(x*z-y*w), 2*(y*z+x*w), 1-4*(x*x+y*y)]
  ];
}
function mul(a,b){
  const o=[[0,0,0],[0,0,0],[0,0,0]];
  for(let i=0;i<3;i++) for(let j=0;j<3;j++) for(let k=0;k<3;k++) o[i][j]+=a[i][k]*b[k][j];
  return o;
}
function apply(m,v){ return [m[0][0]*v[0]+m[0][1]*v[1]+m[0][2]*v[2], m[1][0]*v[0]+m[1][1]*v[1]+m[1][2]*v[2], m[2][0]*v[0]+m[2][1]*v[1]+m[2][2]*v[2]]; }

// Parent chain upward from a mesh node.
function chain(name){
  const ni = nodes.findIndex(n=>n.name===name);
  if(ni<0) return {name, missing:true};
  const out=[]; let cur=ni;
  while(cur>=0){
    const n=nodes[cur];
    out.push(n.name + (n.rotation ? ' rot='+JSON.stringify(n.rotation.map(v=>+v.toFixed(4))) : '')
      + (n.translation ? ' pos='+JSON.stringify(n.translation.map(v=>+v.toFixed(3))) : ''));
    cur = parentOf[cur];
  }
  return {name, chain: out};
}

// Effective world axis of pivot local rotation axes.
// pivot = mesh node; pivot local frame = mesh.parent frame.
// Effective world axis of pivot.rotation about local axis = parentRotationMatrix * localAxis.
function effectiveAxis(meshName){
  const ni=nodes.findIndex(n=>n.name===meshName);
  const parentIdx=parentOf[ni];
  const parentRot = parentIdx>=0 && nodes[parentIdx].rotation ? nodes[parentIdx].rotation : [0,0,0,1];
  const pm = rotMat(parentRot);
  const axes = {x:apply(pm,[1,0,0]), y:apply(pm,[0,1,0]), z:apply(pm,[0,0,1])};
  return {parentRot, axes};
}

const targets=['leftaileron','elevatorleft','elevatorright','flaps','rudder_1'];
const out={};
for(const name of targets){
  out[name] = {...chain(name), ...effectiveAxis(name)};
}
console.log(JSON.stringify(out,null,2));