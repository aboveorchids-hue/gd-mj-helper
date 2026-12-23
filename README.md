# gd-mj-helper

廣東麻雀（新章）小助手：在 iPad 上用 Safari 分享螢幕，讀出手牌、四家牌河、吃碰槓、花、剩餘牌數、圈風、門風和莊家，建議每一手打哪張。

網頁：開啟 GitHub Pages 後是 `https://aboveorchids-hue.github.io/gd-mj-helper/`

## 檔案

- `index.html`：整個小助手（單一檔案，直接開就能用）
- `src/core.js`：算番（番種表＋五個原則）、向聽數、進張數
- `src/ai.js`：進攻模擬（胡到 3 番以上的機率與期望收分）、防守（對手聽牌機率、放槍風險）、綜合分數
- `src/ui.js`：介面、螢幕分享、讀牌（範本比對）、牌局紀錄
- `src/shell.html`：頁面版型
- `src/templates.json`：從錄影和截圖切出來的牌、數字、風字範本
- `src/ref.json`：錄影畫面下方的灰階縮圖，用來自動找出牌桌在分享畫面裡的位置和大小
- `src/newai.js`、`src/newai.json`：新 AI（自我對打訓練的網路，WebAssembly），只在「開錄影檔」時使用
- `engine/`：新 AI 的原始碼（C 引擎、訓練、對打測試、權重 `best.bin`）
- `build.py`：把 `src/` 組成 `index.html`（`python3 build.py`）
- `src/test.js`：算番測試（`node src/test.js`）
