// 網頁裡的新 AI（src/newai.js）對照對打時的引擎：同一個局面，選的是不是同一張／同一種叫法。改 newai.js 後跑：node engine/wraptest.js 20
const fs=require('fs'),SRC=__dirname+'/../src',PACK=JSON.parse(fs.readFileSync(SRC+'/newai.json','utf8'));global.MJ=require(SRC+'/core.js');global.AI=require(SRC+'/ai.js');
const NEWAI=new Function('MJ','AI',fs.readFileSync(SRC+'/newai.js','utf8').replace('/*NEWAIPACK*/null',fs.readFileSync(SRC+'/newai.json','utf8'))+';return NEWAI;')(MJ,AI);
const TY=['','chi','pon','mkong','akong'],hands=+process.argv[2]||40,full=+process.argv[3]||0;
(async()=>{await NEWAI.boot();if(NEWAI.error())throw NEWAI.error();
const m=await WebAssembly.instantiate(Buffer.from(PACK.wasm,'base64'),{env:{js_exp:Math.exp}}),X=m.instance.exports;X.init();
const buf=fs.readFileSync(__dirname+'/best.bin');new Float32Array(X.memory.buffer,X.net(),X.npar()).set(new Float32Array(buf.buffer,buf.byteOffset,X.npar()));
const IO=new Int32Array(X.memory.buffer,X.io(),4096);let s=(20261223*2654435761)>>>0;const R=()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s};
function dump(){X.gdump();let i=2100;const n=()=>IO[i++];const g={dealer:n(),rw:n(),streak:n(),sw0:n(),left:n(),drawn:n(),lastD:n(),from:n(),nban:n(),ban:[n(),n()],res:n(),winner:n(),loser:n(),fan:n(),phase:n(),p:[]};for(let p=0;p<4;p++){const q={pts:n(),fl:n(),nm:n(),m:[],c:[],d:[]};for(let k=0;k<4;k++){const ty=n(),t=n();if(k<q.nm)q.m.push({type:TY[ty],tile:t})}for(let t=0;t<34;t++)q.c.push(n());const nd=n();for(let k=0;k<40;k++){const t=n(),c=n();if(k<nd)q.d.push([t,c])}g.p.push(q)}return g}
function stFor(g,p,TL,claim){const st={melds:[],discards:[],flowers:[],discN:[],roundWind:g.rw,seatWind:(p+g.sw0)&3,dealer:(g.dealer-p+4)&3,streak:g.streak,wallLeft:g.left,tenpai:[null,null,null,null],riskWeight:1.2,sims:80,bigGain:30,bigSteps:1,rule:'gd',timeline:TL.map(x=>[(x[0]-p+4)&3,x[1]])};
 for(let q=0;q<4;q++){const z=g.p[(p+q)&3];st.melds.push(z.m);let d=z.d.filter(x=>!x[1]).map(x=>x[0]);if(claim&&((p+q)&3)===g.from)d=d.slice(0,-1);st.discards.push(d);st.discN.push(z.d.length-(claim&&((p+q)&3)===g.from?1:0));st.flowers.push(z.fl)}
 if(claim)st.timeline.pop();const h=[];g.p[p].c.forEach((k,t)=>{for(let i=0;i<k;i++)h.push(t)});st.drawn=null;if(!claim&&g.drawn>=0){h.splice(h.indexOf(g.drawn),1);st.drawn=g.drawn}st.hand=h;if(!claim&&g.nban)st.ban=g.ban.slice(0,g.nban);return st}
const C={d:0,same:0,near:0,claim:0,csame:0,cnear:0,pre:0,presame:0,oldpre:0,bad:[],fullD:0,fullC:0,lit:0};let pend=null;
const bad=(w,o)=>{if(C.bad.length<8)C.bad.push(w+' '+JSON.stringify(o).slice(0,300))};
for(let it=0;it<hands;it++){X.gnew(R(),R(),R()%4,R()%4,R()%3,R()%4);let TL=[];pend=null;
 while(X.gphase()!==3){const p=X.gcur(),g=dump(),ts=X.gtsumo(),r=X.gpeekSelf(),a=Math.floor(r/100),t=r%100;
  if(a!==1&&!ts){const st=stFor(g,p,TL,false),all=st.hand.concat(st.drawn!=null?[st.drawn]:[]);let rr;
   if(C.fullD<full){rr=AI.advise(st);if(rr.error)bad('advise',rr.error);C.fullD++}else rr={rows:[...new Set(all)].filter(x=>!(st.ban||[]).includes(x)).map(x=>({tile:x,vs:0}))};
   NEWAI.discard(rr,st,st.timeline);const top=rr.rows[0];C.d++;
   if(!all.includes(top.tile)||(st.ban||[]).includes(top.tile)||!isFinite(top.nq)||!(top.pWin>=0&&top.pWin<=1)||!(top.pDeal>=0&&top.pDeal<=1))bad('discard',{top,ban:st.ban});
   for(let i=1;i<rr.rows.length;i++)if(rr.rows[i].nq>rr.rows[i-1].nq)bad('sort',rr.rows.map(x=>x.nq));
   const mine=rr.kong&&rr.kong.action!=='none'?(rr.kong.action==='akong'?200:300)+rr.kong.tile:top.tile;
   if(mine===r)C.same++;else{const x=rr.rows.find(y=>y.tile===t);if(a===0&&x&&top.nq-x.nq<0.05)C.near++;else if(C.bad.length<3)C.bad.push('不同 '+mine+' / '+r+' 差 '+(x?(top.nq-x.nq).toFixed(3):'?'))}
   if(pend&&pend.p===p){C.pre++;if(pend.d===top.tile)C.presame++;pend=null}}
  X.gself(a,t);if(a===0)TL.push([p,t]);
  const ph=X.gphase();if(ph===1||ph===2){const cl=[400,400,400,400];const g2=ph===1?dump():null;let info=null;for(let q=1;q<4;q++){const o=(p+q)&3;try{cl[o]=X.gclaimAI(o)}catch(e){const z=dump();console.log("TRAP hand",it,"ph",ph,"o",o,"p",p,"act",r,JSON.stringify({left:z.left,lastD:z.lastD,from:z.from,phase:z.phase,me:z.p[o]}));throw e}if(ph!==1)continue;
     const st=stFor(g2,o,TL,true),plan=AI.claimPlan(st);const e=plan&&plan.tiles.filter(x=>x.tile===g2.lastD)[0];const act=Math.floor(cl[o]/100);
     if(!e||!e.opts.length||act===5||g2.left<=0){if(act>=6)bad('漏掉叫牌',cl[o]);continue}
     let row;if(C.fullC<full){const res={};AI.claimEval(st,plan.units.filter(u=>u.t===e.tile).map(u=>u.key),60).forEach(x=>res[x.key]=x);row=AI.claimSummary(st,Object.assign({},plan,{tiles:[e]}),res)[0];C.fullC++}else row={tile:e.tile,ron:e.ron,opts:e.opts.map(z=>Object.assign({},z,{score:0})),pass:null};
     const oldD=row.opts.map(z=>[z.kind,z.meld&&z.meld.tile,z.discard]);
     NEWAI.claims([row],st,st.timeline);const d=q===1?row.up:row.other;C.claim++;
     const mine=d.action==='pass'?4:{pon:6,kong:7,chi:8}[d.action],mt=d.action==='chi'?d.best.meld.tile:e.tile;
     if(mine===act&&(act===4||mt===cl[o]%100))C.csame++;else if(d.gain!=null&&Math.abs(d.gain)<0.05)C.cnear++;else if(C.bad.length<6)C.bad.push('叫牌不同 '+mine+' / '+act+' gain '+d.gain);
     if(d.action!=='pass'){const left=st.hand.slice();d.best.use.forEach(u=>{const i=left.indexOf(u);if(i<0)bad('用到沒有的牌',d.best);left.splice(i,1)});if(d.action!=='kong'&&!left.includes(d.best.discard))bad('打的牌不在手上',{d:d.best,left});if(AI.claimBan(d.best.meld,e.tile).includes(d.best.discard))bad('打了不能打的',d.best)}
     // 按鈕沒亮：只能從亮著的選
     const only=NEWAI.choose(q===1?row.nn.up:row.nn.other,{chi:false,pon:true,kong:false});C.lit++;if(only.action!=='pass'&&only.action!=='pon')bad('沒亮也叫',only);
     if((act===6||act===8)&&mine===act)info={p:o,st,t:e.tile,q,kind:d.action,meld:d.best.meld,d:d.best.discard,old:(oldD.find(z=>z[0]===d.action&&(d.action!=='chi'||z[1]===d.best.meld.tile))||[])[2]}}
   X.gresolve(cl[0],cl[1],cl[2],cl[3]);if(info&&X.gphase()===0&&X.gcur()===info.p){const g3=dump();if(g3.drawn<0){pend=info;if(info.old!=null){C.oldn=(C.oldn||0)+1;if(info.old!==info.d){C.oldpre++;(C.ex=C.ex||[]).push({claim:info.st,t:info.t,seat:info.q===1?3:info.q===2?2:1,kind:info.kind,meld:info.meld,neu:info.d,old:info.old,after:stFor(g3,info.p,TL,false)});}}}}}
 }}
delete C.ex;console.log(JSON.stringify(C,null,0));
const pc=(a,b)=>(100*a/b).toFixed(1)+'%';console.log(`打牌：${C.d} 手，和引擎相同 ${pc(C.same,C.d)}、差不到 0.05 分 ${pc(C.near,C.d)}\n叫牌：${C.claim} 次，相同 ${pc(C.csame,C.claim)}、差不到 0.05 分 ${pc(C.cnear,C.claim)}\n吃碰後實際建議＝吃碰時說的那張：${C.presame}/${C.pre}\n（修之前會拿到的舊 AI 那張跟新 AI 不同：${C.oldpre}/${C.oldn||0}）`)})().catch(e=>{console.error(e);process.exit(1)});
