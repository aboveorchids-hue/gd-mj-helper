// 新 AI 對 小助手現在的 AI：同一副牌打兩次、交換座位
const fs=require('fs');const SRC=__dirname+'/../src';global.MJ=require(SRC+'/core.js');const AI=require(SRC+'/ai.js');
const [,,netf,pairs,seed]=process.argv;const TY=['','chi','pon','mkong','akong'];
(async()=>{const m=await WebAssembly.instantiate(fs.readFileSync('mj.wasm'),{env:{js_exp:Math.exp}});const X=m.instance.exports;X.init();
const buf=fs.readFileSync(netf);new Float32Array(X.memory.buffer,X.net(),X.npar()).set(new Float32Array(buf.buffer,buf.byteOffset,X.npar()));
const IO=new Int32Array(X.memory.buffer,X.io(),4096);let s=(+seed*2654435761)>>>0||1;const R=()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s};
function dump(){X.gdump();let i=2100;const n=()=>IO[i++];const g={dealer:n(),rw:n(),streak:n(),sw0:n(),left:n(),drawn:n(),lastD:n(),from:n(),nban:n(),ban:[n(),n()],res:n(),winner:n(),loser:n(),fan:n(),phase:n(),p:[]};for(let p=0;p<4;p++){const q={pts:n(),fl:n(),nm:n(),m:[],c:[],d:[]};for(let k=0;k<4;k++){const ty=n(),t=n();if(k<q.nm)q.m.push({type:TY[ty],tile:t})}for(let t=0;t<34;t++)q.c.push(n());const nd=n();for(let k=0;k<40;k++){const t=n(),c=n();if(k<nd)q.d.push([t,c])}g.p.push(q)}return g}
function stFor(g,p,TL,fold,claim){const st={melds:[],discards:[],flowers:[],discN:[],roundWind:g.rw,seatWind:(p+g.sw0)&3,dealer:(g.dealer-p+4)&3,streak:g.streak,wallLeft:g.left,tenpai:[null,null,null,null],riskWeight:1.2,sims:200,folded:fold,bigGain:30,bigSteps:1,rule:'gd',timeline:TL.map(x=>[(x[0]-p+4)&3,x[1]])};
 for(let q=0;q<4;q++){const z=g.p[(p+q)&3];st.melds.push(z.m);let d=z.d.filter(x=>!x[1]).map(x=>x[0]);if(claim&&((p+q)&3)===g.from)d=d.slice(0,-1);st.discards.push(d);st.discN.push(z.d.length-(claim&&((p+q)&3)===g.from?1:0));st.flowers.push(z.fl)}
 if(claim)st.timeline.pop();const h=[];g.p[p].c.forEach((k,t)=>{for(let i=0;i<k;i++)h.push(t)});st.drawn=null;if(!claim&&g.drawn>=0){h.splice(h.indexOf(g.drawn),1);st.drawn=g.drawn}st.hand=h;if(!claim&&g.nban)st.ban=g.ban.slice(0,g.nban);return st}
const S={new:{pts:0,win:0,tsu:0,deal:0,fan:0,n:0},old:{pts:0,win:0,tsu:0,deal:0,fan:0,n:0}};let as=0,a2=0,sum=0,s2=0,np=0,t0=Date.now();
for(let it=0;it<+pairs;it++){const a=R(),b=R(),dl=R()%4,rw=R()%4,sw=R()%4;let sk=0;while(sk<9&&R()%100<28)sk++;let tot=0,lk=0;
 for(let k=0;k<2;k++){X.gnew(a,b,dl,rw,sk,sw);const isNew=p=>!((p+k)&1);let TL=[],fold=[false,false,false,false];
  while(X.gphase()!==3){const p=X.gcur();let act;lk+=(isNew(p)?1:-1)*X.gluck();
   if(isNew(p)){const r=X.gselfAI();act=[Math.floor(r/100),r%100]}
   else if(X.gtsumo()){X.gself(1,0);act=[1,0]}
   else{const g=dump(),st=stFor(g,p,TL,fold[p],false),r=AI.advise(st);if(r.error)throw r.error;const w=r.rows[0].why;if(w==='fold')fold[p]=true;else if(w==='back')fold[p]=false;
     if(r.kong&&r.kong.action!=='none'&&g.left>0&&g.drawn>=0)act=[r.kong.action==='akong'?2:3,r.kong.tile];else act=[0,r.rows[0].tile];X.gself(act[0],act[1])}
   if(act[0]===0)TL.push([p,act[1]]);
   const ph=X.gphase();if(ph===1||ph===2){const cl=[400,400,400,400];let g=null;for(let q=1;q<4;q++){const o=(p+q)&3;if(isNew(o)||ph===2){cl[o]=X.gclaimAI(o);continue}
      g=g||dump();const c=g.p[o].c,t=g.lastD;const st=stFor(g,o,TL,fold[o],true);let may=c[t]>=2||(q===1&&t<27);if(!may){const cc=c.slice();cc[t]++;if(MJ.shanten(cc,g.p[o].nm)!==-1)continue}
      const plan=AI.claimPlan(st);if(!plan)continue;const e=plan.tiles.filter(x=>x.tile===t)[0];if(!e)continue;if(e.ron&&e.ron.ok){cl[o]=500+t;continue}if(!e.opts.length||g.left<=0)continue;
      const res={};AI.claimEval(st,plan.units.filter(u=>u.t===t).map(u=>u.key),80).forEach(x=>res[x.key]=x);const one=Object.assign({},plan,{tiles:[e]});const row=AI.claimSummary(st,one,res)[0];const d=q===1?row.up:row.other;
      if(d.action==='pon')cl[o]=600+t;else if(d.action==='kong')cl[o]=700+t;else if(d.action==='chi')cl[o]=800+d.best.meld.tile}
     X.gresolve(cl[0],cl[1],cl[2],cl[3])}}
  const g=dump();for(let p=0;p<4;p++){const z=isNew(p)?S.new:S.old;z.n++;z.pts+=g.p[p].pts;if(isNew(p))tot+=g.p[p].pts;if((g.res===1||g.res===2)&&g.winner===p){z.win++;z.fan+=g.fan;if(g.res===1)z.tsu++}if(g.res===2&&g.loser===p)z.deal++}}
 tot/=4;sum+=tot;s2+=tot*tot;{const a=tot-0.667*lk/4;as+=a;a2+=a*a}np++;
 if(np%25===0||np==+pairs){const m=sum/np,se=Math.sqrt((s2/np-m*m)/np),f=z=>`win ${(100*z.win/z.n).toFixed(1)}% tsu ${(100*z.tsu/z.n).toFixed(1)}% deal ${(100*z.deal/z.n).toFixed(1)}% fan ${(z.fan/z.win).toFixed(1)}`;fs.writeFileSync('match_'+seed+'.txt',JSON.stringify({np,sum,s2,as,a2,S})+`\nNEW adv/hand ${m.toFixed(3)} ± ${(1.96*se).toFixed(3)} | luck-adj ${(as/np).toFixed(3)} ± ${(1.96*Math.sqrt((a2/np-(as/np)**2)/np)).toFixed(3)} (${np*2} hands, ${((Date.now()-t0)/1000).toFixed(0)}s)\n new ${f(S.new)}\n old ${f(S.old)}\n`)}}
console.log(fs.readFileSync('match_'+seed+'.txt','utf8').split('\n').slice(1).join('\n'))})().catch(e=>{console.error(e);process.exit(1)});
