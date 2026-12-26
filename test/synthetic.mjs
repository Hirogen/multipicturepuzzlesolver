// One photo with the puzzle and its loose pieces together: flat, tilted, and tilted with the corners tapped.
// Every right answer is known. The tilt here is a free distortion, not a real camera, so only the
// other runs have to pass.
import { cores, parallel, script } from './browser.mjs';

// The first example puzzle of this project: 8 x 5 pieces, six of them lying loose in the same photo.
function sample(seed=7){let z=seed;const R=()=>(z=(z*16807)%2147483647)/2147483647,c=document.createElement('canvas');c.width=1500;c.height=1300;const g=c.getContext('2d',{willReadFrequently:true}),N=8,K=5,S=130,ox=60,oy=60,rr=[];g.fillStyle='#ab7836';g.fillRect(0,0,1500,1300);
  const a=document.createElement('canvas');a.width=N*S;a.height=K*S;const q=a.getContext('2d');let G=q.createLinearGradient(0,0,0,a.height);G.addColorStop(0,'#aebfd8');G.addColorStop(.6,'#eeeef0');G.addColorStop(1,'#c5cde0');q.fillStyle=G;q.fillRect(0,0,a.width,a.height);q.fillStyle='#8796b4';q.beginPath();q.moveTo(0,560);q.lineTo(240,300);q.lineTo(420,470);q.lineTo(690,210);q.lineTo(1040,520);q.lineTo(1040,650);q.lineTo(0,650);q.fill();q.fillStyle='#ffffff88';for(let i=0;i<9;i++){q.beginPath();q.ellipse(R()*1040,R()*600,150,16,0,0,7);q.fill()}
  const E=()=>({s:R()<.5?1:-1,p:.4+R()*.2,h:.2+R()*.06,w:.1+R()*.035,k:(R()-.5)*.05,b:(R()-.5)*.03}),hE=[...Array(K+1)].map(()=>[...Array(N)].map(E)),vE=[...Array(K)].map(()=>[...Array(N+1)].map(E));const J=[...Array(K+1)].map((_,y)=>[...Array(N+1)].map((_,x)=>[x*S+(x&&x<N?(R()-.5)*14:0),y*S+(y&&y<K?(R()-.5)*14:0)]));
  const side=(A,B,e,flat)=>{if(flat)return[A,B];const dx=B[0]-A[0],dy=B[1]-A[1],f=(t,n)=>[A[0]+dx*t-dy*n*e.s,A[1]+dy*t+dx*n*e.s],o=[],bz=(a,b,c,d)=>{for(let i=0;i<=12;i++){const t=i/12,u=1-t;o.push([0,1].map(k=>u**3*a[k]+3*u*u*t*b[k]+3*u*t*t*c[k]+t**3*d[k]))}},{p,h,w,k,b}=e;bz(f(0,0),f(p*.6,b),f(p-w*.3,-.01),f(p-w*.5,h*.35));bz(f(p-w*.5,h*.35),f(p-w*1.5+k,h*.8),f(p-w+k,h*1.1),f(p+k,h*1.1));bz(f(p+k,h*1.1),f(p+w+k,h*1.1),f(p+w*1.5+k,h*.8),f(p+w*.5,h*.35));bz(f(p+w*.5,h*.35),f(p+w*.3,-.01),f(1-(1-p)*.6,-b),f(1,0));return o};
  const path=(x,y)=>[...side(J[y][x],J[y][x+1],hE[y][x],y===0),...side(J[y][x+1],J[y+1][x+1],vE[y][x+1],x===N-1),...side(J[y+1][x],J[y+1][x+1],hE[y+1][x],y===K-1).reverse(),...side(J[y][x],J[y+1][x],vE[y][x],x===0).reverse()];
  const out=[[2,1],[5,1],[1,3],[6,3],[3,3],[4,2]],pos=[[150,860],[410,900],[660,850],[930,890],[1210,850],[1290,420]].sort(()=>R()-.5),one=(x,y,X,Y,t)=>{const p=path(x,y),mx=(x+.5)*S,my=(y+.5)*S;const T=()=>{g.beginPath();p.forEach((v,i)=>g[i?'lineTo':'moveTo'](...v));g.closePath()};g.save();g.translate(X+4,Y+5);g.rotate(t);g.translate(-mx,-my);T();g.fillStyle='#4a2c0c';g.fill();g.restore();g.save();g.translate(X,Y);g.rotate(t);g.translate(-mx,-my);T();g.save();g.clip();g.drawImage(a,0,0);g.restore();g.lineWidth=1;g.strokeStyle='#5d6680';g.stroke();g.restore()};
  for(let y=0;y<K;y++)for(let x=0;x<N;x++)if(!out.some(o=>o[0]===x&&o[1]===y))one(x,y,ox+(x+.5)*S,oy+(y+.5)*S,0);out.forEach((o,i)=>{const t=R()*6.28;one(o[0],o[1],...pos[i],t);rr.push({gap:[ox+(o[0]+.5)*S,oy+(o[1]+.5)*S],pos:pos[i],t})});
  c.truth=rr;return c}

const run = ([seed, tilt, straighten]) => {
  const solve = (A, B) => { // homography A -> B, row-major, last entry 1
    const m = [];
    A.forEach(([x, y], i) => { const [u, v] = B[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
    for (let i = 0; i < 8; i++) {
      let p = i; for (let j = i; j < 8; j++) if (Math.abs(m[j][i]) > Math.abs(m[p][i])) p = j;
      [m[i], m[p]] = [m[p], m[i]];
      for (let j = 0; j < 8; j++) if (j !== i) { const f = m[j][i] / m[i][i]; for (let k = i; k < 9; k++) m[j][k] -= f * m[i][k]; }
    }
    return m.map((r, i) => r[8] / r[i]).concat(1);
  };
  const ap = (h, [x, y]) => { const z = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z]; };
  const src = sample(seed), truth = src.truth, w = src.width, h = src.height, d = tilt * w;
  const box = [[0, 0], [w, 0], [w, h], [0, h]], bent = [[d, d * .8], [w - d * .6, 0], [w, h], [0, h - d * .3]];
  const F = solve(box, bent), I = solve(bent, box);
  const a = src.getContext('2d').getImageData(0, 0, w, h).data, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }), o = g.createImageData(w, h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const [X, Y] = ap(I, [x, y]); o.data[i + 3] = 255;
    if (X < 0 || Y < 0 || X >= w - 1 || Y >= h - 1) { o.data.set([171, 120, 54], i); continue; }
    const u = X | 0, v = Y | 0, f = X - u, q = Y - v, j = (v * w + u) * 4;
    for (let k = 0; k < 3; k++) o.data[i + k] = (a[j + k] * (1 - f) + a[j + 4 + k] * f) * (1 - q) + (a[j + w * 4 + k] * (1 - f) + a[j + w * 4 + 4 + k] * f) * q;
  }
  g.putImageData(o, 0, 0);
  const q = [[60, 60], [1100, 60], [1100, 710], [60, 710]].map(p => ap(F, p));
  const E = engine(), img = { data: g.getImageData(0, 0, w, h).data, w, h }, r0 = E.photo('b', { big: img, small: img, f: .6 * Math.hypot(w, h), role: 'puzzle', quad: straighten ? q : undefined }, E.detect(img, E.KINDS));
  if (!r0.quad) return [0, 0, truth.length];
  const found = E.search({ x0: 0, y0: 0, x1: w, y1: h }, [], [], {}, () => 0).places, near = (a, b) => Math.hypot(a.x - b[0], a.y - b[1]) < r0.len * .4; let first = 0, top3 = 0;
  for (const t of truth) { const p = found.find(p => near(p, ap(F, t.gap))), z = ap(F, t.pos), k = p ? p.c.findIndex(c => near(r0.pieces[c.i], z)) : -1; first += k === 0; top3 += k >= 0 && k < 3; }
  return [first, top3, truth.length];
};

const cases = [['flat', 0, false, true], ['tilt 4%, corners found by itself', .04, false, false], ['tilt 4%, corners tapped', .04, true, true], ['tilt 10%, corners tapped', .1, true, true]];
const jobs = cases.flatMap(c => [7, 21, 99, 1234].map(seed => [seed, c[1], c[2], c[0]]));
const res = await parallel(jobs, async (page, job) => { await page.goto('about:blank'); await script(page, 'engine.js'); await page.addScriptTag({ content: sample.toString() }); return page.evaluate(run, job); }, { size: cores / 4 });
for (const [name, , , must] of cases) {
  const R = res.filter((_, i) => jobs[i][3] === name), [ok, top, n] = [0, 1, 2].map(k => R.reduce((a, r) => a + r[k], 0));
  console.log(`one photo, ${name}: right piece first ${ok}/${n}, in the top 3 ${top}/${n}`);
  if (must && ok < n * .9) { console.log('FAILED: needs 90% first'); process.exitCode = 1; }
}
