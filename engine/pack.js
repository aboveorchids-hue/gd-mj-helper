// 權重存成 int16（每塊一個比例）＋ wasm → newai.json
const fs=require('fs');const [,,net,out]=process.argv;const b=fs.readFileSync(net);const f=new Float32Array(b.buffer,b.byteOffset,b.length/4);
const g=fs.readFileSync('game.h','utf8');const D=n=>+g.match(new RegExp('#define '+n+' (\\d+)'))[1];const[DIN,DH,DOUT,VIN,V1,V2,VO]=['DIN','DH','DOUT','VIN','VH1','VH2','VOUT'].map(D);
const sz=[DH*DIN,DH,DOUT*DH,DOUT,V1*VIN,V1,V2*V1,V2,VO*V2,VO];if(sz.reduce((a,x)=>a+x)!==f.length)throw 'size';
const q=new Int16Array(f.length),blocks=[];let k=0;for(const n of sz){let m=0;for(let i=0;i<n;i++)m=Math.max(m,Math.abs(f[k+i]));const s=m/32767||1;for(let i=0;i<n;i++,k++)q[k]=Math.round(f[k]/s);blocks.push([n,s])}
fs.writeFileSync(out,JSON.stringify({wasm:fs.readFileSync('mj.wasm').toString('base64'),w:Buffer.from(q.buffer).toString('base64'),blocks}));console.log('pack',fs.statSync(out).size);
