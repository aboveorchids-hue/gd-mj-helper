// 用法：node read_raw.js <reader.json> <影格檔 v1.rgb（960×720×3 連續）> 起 迄 間隔 → 印出每張讀到的牌局
const fs = require('fs'), path = require('path'), { Reader } = require('../reader/reader.js');
const NM = [...'一二三四五六七八九'].map(c => c + '萬').concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => n + '筒'), [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => n + '條'), ['東', '南', '西', '北', '中', '發', '白']);
const SH = [...'一二三四五六七八九①②③④⑤⑥⑦⑧⑨123456789東南西北中發白'], FL = [...'春夏秋冬梅蘭菊竹'];
const sh = t => t < 0 ? '?' : SH[t]; const line = S => !S.ok ? '（不是牌桌 ' + S.table.toFixed(2) + '）' : `桌${S.table.toFixed(2)} 風${'東南西北'[S.wind] || '?'} 圈${'東南西北'[S.round] || '?'} 莊${S.dealer}${S.streak ? 'x' : ''} 輪${S.cur}${S.curN > 1 ? '!' : ''} 剩${S.left} 手[${S.hand.map(sh).join('')}|${S.drawn < 0 ? '-' : sh(S.drawn)}]${S.handP < .8 ? '~' : ''} 副[${S.meld.map(m => m.map(x => x.k === 'chi' ? sh(x.t) + sh(x.t + 1) + sh(x.t + 2) + '(' + sh(x.c) + ')' : x.k === 'ak' ? '暗' : sh(x.t).repeat(3)).join(' ')).join('/')}] 河[${S.riv.map(r => r.map(x => sh(x.t)).join('')).join('/')}] 花[${S.fl.map(f => f.map(x => FL[x]).join('')).join('/')}] 大${S.big.map(sh).join('')} 聽${S.ting.map(x => x > .7 ? 1 : 0).join('')} ${S.bar ? '鈕' + Object.keys(S.btn).filter(k => S.btn[k]).join('+') : ''}`;
module.exports = { NM, SH, FL, sh, line };
if (require.main === module) (async () => {
  const [, , pk, f, a, b, st] = process.argv, R = await new Reader().init(JSON.parse(fs.readFileSync(pk))), fd = fs.openSync(f, 'r'), n = fs.fstatSync(fd).size / (960 * 720 * 3), rgb = Buffer.alloc(960 * 720 * 3), d = new Uint8Array(960 * 720 * 4); let t = 0, c = 0, runs = 0;
  for (let i = +a; i < Math.min(n, +b); i += +st) { fs.readSync(fd, rgb, 0, rgb.length, i * rgb.length); for (let j = 0, k = 0; j < rgb.length; j += 3, k += 4) { d[k] = rgb[j]; d[k + 1] = rgb[j + 1]; d[k + 2] = rgb[j + 2]; d[k + 3] = 255; } const t0 = performance.now(), S = R.read(d); t += performance.now() - t0; c++; runs += S.runs || 0; console.log(i, line(S)); }
  console.log('平均每張', (t / c).toFixed(1), 'ms，每張新辨識', (runs / c).toFixed(1), '格');
})();
