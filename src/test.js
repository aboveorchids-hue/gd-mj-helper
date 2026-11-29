const MJ = require('./core.js');
// 簡寫："123m456p789s11z" 之類；z: 1東2南3西4北5中6發7白
function P(s) {
  const out = []; let buf = [];
  for (const ch of s) {
    if (/[0-9]/.test(ch)) buf.push(+ch);
    else { const base = { m: 0, p: 9, s: 18, z: 27 }[ch]; buf.forEach(n => out.push(base + n - 1)); buf = []; }
  }
  return out;
}
function T(s) { return P(s)[0]; }
function show(label, ctx) {
  const r = MJ.scoreHand(ctx);
  console.log(label.padEnd(18), r ? r.fan + '番  ' + r.list.map(x => x[0] + (x[2] > 1 ? 'x' + x[2] : '') + x[1]).join(' ') : '不成胡');
}
const base = { seatWind: 0, roundWind: 0, selfDraw: false };
show('平和斷么', { ...base, hand: P('234m345p456s678s55p'), winTile: T('8s') });
show('清龍', { ...base, hand: P('123456789m123p99s'), winTile: T('9s') });
show('清龍+一般高', { ...base, hand: P('123123456789m55p'), winTile: T('5p') });
show('七對', { ...base, hand: P('1133m5577p99s1122z'), winTile: T('2z'), selfDraw: true });
show('十三么', { ...base, hand: P('19m19p19s12345677z'), winTile: T('7z') });
show('碰碰和混一色', { ...base, hand: P('111m999m11z'), melds: [{ type: 'pon', tile: T('5m') }, { type: 'pon', tile: T('5z') }], winTile: T('1z') });
show('大三元', { ...base, hand: P('555666777z234m44p'), winTile: T('4m') });
show('三色三同順', { ...base, hand: P('123m123p123s789m55z'), winTile: T('5z') });
show('組合龍', { ...base, hand: P('147m258p369s234m11z'), winTile: T('4m') });
show('十三不靠', { ...base, hand: P('147m258p3s1234567z'), winTile: T('7z') });
show('九蓮寶燈', { ...base, hand: P('11123455678999m'), winTile: T('5m') });
show('無番和', { ...base, hand: P('234m567p78s22z9s'), melds: [{ type: 'chi', tile: T('3s') }], winTile: T('9s') });
show('一般高x套算', { ...base, hand: P('123m123m456m789p55s'), winTile: T('5s') });
show('四暗刻自摸', { ...base, hand: P('111m555p777s222z33z'), winTile: T('3z'), selfDraw:true });
console.log('向聽', MJ.shanten(MJ.toCounts(P('123m456p789s1z2z3z4z')), 0), MJ.shanten(MJ.toCounts(P('19m19p19s1234567z')), 0));
