// 從現有 core.js 取出番種表和互斥表，產生 C 標頭（避免手抄錯）
const fs=require('fs');const src=fs.readFileSync(process.argv[2],'utf8');
const grab=(n)=>{const i=src.indexOf('var '+n+' = {');let j=src.indexOf('{',i),d=0,k=j;for(;k<src.length;k++){if(src[k]=='{')d++;if(src[k]=='}'){d--;if(!d)break}}return eval('('+src.slice(j,k+1)+')')};
const FAN=grab('FAN'),EX=grab('EXCL');const names=Object.keys(FAN);
const id=Object.fromEntries(names.map((n,i)=>[n,i]));
let h='// generated\n#define NFAN '+names.length+'\nstatic const unsigned char FANV[NFAN]={'+names.map(n=>FAN[n]).join(',')+'};\n';
const mx=Math.max(...names.map(n=>(EX[n]||[]).length));
h+='#define MAXEX '+mx+'\nstatic const signed char EXL[NFAN][MAXEX+1]={'+names.map(n=>'{'+[...(EX[n]||[]).filter(x=>x!==n).map(x=>{if(!(x in id))throw x;return id[x]}),-1].join(',')+'}').join(',')+'};\n';
const want=['四方大發','大四喜','大三元','綠一色','九蓮寶燈','四槓','連七對','十三么','天和','地和','人和','清么九','小四喜','小三元','字一色','四暗刻','一色雙龍會','一色四同順','一色四節高','清一色','七對','混么九','三槓','全雙刻','一色四步高','一色三同順','一色三節高','全大','全中','全小','七星不靠','清龍','三色雙龍會','一色三步高','全帶五','三同刻','三暗刻','十三不靠','組合龍','大於五','小於五','三風刻','碰碰和','混一色','花龍','推不倒','三色三同順','三色三節高','三色三步高','五門齊','全求人','不求人','雙暗槓','雙箭刻','無番和','妙手回春','海底撈月','槓上開花','搶槓和','門前清','平和','斷么','全帶么','圈風刻','門風刻','和絕張','四歸一','雙同刻','雙暗刻','暗槓','雙明槓','一般高','喜相逢','連六','老少副','幺九刻','箭刻','明槓','缺一門','無字','邊張','坎張','單釣將','自摸'];
const cn=['SFDF','DSX','DSY','LYS','JLBD','SIGANG','LQD','SSY','TIANH','DIH','RENH','QYJ','XSX','XSY','ZYS','SAK4','YSSLH','YSSTS','YSSJG4','QYS','QD','HYJ','SANG','QSK','YSSBG4','YSSTS3','YSSJG3','QDA','QZH','QXI','QXBK','QL','SSSLH','YSSBG3','QDW','STK','SAK3','SSBK','ZHL','DY5','XY5','SFK','PPH','HYS','HL','TBD','SSSTS','SSSJG','SSSBG','WMQ','QQR','BQR','SAG','SJK','WFH','MSHC','HDLY','GSKH','QGH','MQQ','PH','DYAO','QDY','QFK','MFK','HJZ','SGY','STK2','SAK2','ANG','SMG','YBG','XXF','LL','LSF','YJK','JK','MG','QYM','WZ','BZ','KZ','DDJ','ZM'];
if(want.length!==cn.length)throw 'len';
want.forEach((n,i)=>{if(!(n in id))throw n;h+='#define F_'+cn[i]+' '+id[n]+'\n'});
if(want.length!==names.length)throw 'missing '+names.filter(n=>!want.includes(n));
fs.writeFileSync('fan_tab.h',h);fs.writeFileSync('fan_names.json',JSON.stringify(names));fs.writeFileSync('fan_vals.json',JSON.stringify(names.map(n=>FAN[n])));
console.log('fans',names.length,'maxex',mx);
