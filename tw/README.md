# 台灣麻將小助手（神來也 16 張）

單一檔案的網頁：`index.html`。iPad、手機、電腦的瀏覽器直接開就能用，不需要安裝，牌局和錄影都只在你的裝置上處理，不會上傳。

## 三種用法

- **練習桌**：和三個電腦對手照神來也的規則打，旁邊即時說該打哪張、該不該吃碰槓胡，以及每個選擇的平均輸贏、胡牌機會、放槍機會。提示可以改成「打完才說」或「不要」。
- **看錄影**：打開 iPad 的螢幕錄影，邊播邊提示；也可以「快速看完整段」，直接列出每一手的檢討。
- **記錄對局**：分享螢幕，安靜地把正在打的那盤記下來，一盤結束才列出每一手的檢討。打牌途中不給提示：同桌是真人，邊打邊看答案對他們不公平，帳號也有風險。

讀錯的地方（圈風、門風、莊家、連莊、手牌）可以在檢討裡直接點開改，改完會重算。

## AI

@@AI@@

## 規則

照神來也遊戲內的說明截圖。截圖沒寫清楚、照最合理的解讀做的地方（未確認）：

- 四暗刻、五暗刻不再另外算門清。
- 全求人、半求人可以再加單吊 1 台；有暗槓就不算全求人、半求人。
- 4566 聽 3、6 不算平胡。
- 天胡、地胡不再另外算門清、自摸、聽牌。
- 宣告聽牌以後不能明槓；摸到的牌可以暗槓而且聽的牌不變時才槓。

沒有計算「連莊的價值」：莊家胡了可以再當莊，這一點不在平均輸贏裡。

## 讀畫面

從六段 960×1280 的螢幕錄影做出來的：牌、花、數字用小型分類網路辨認，牌桌位置自動尋找（直的、轉 90° 的都可以），再用「剩幾張」逐步對帳，拼成完整牌譜。

錄影裡沒出現過、可能讀錯的（未確認）：暗槓的樣子、我自己和下家的槓、連莊 2 次以上的數字、東風圈以外的圈風、換過的牌桌或牌背、不是 4:3 的畫面。

## 檔案

- `index.html`：整個小助手（由 `build.py` 組成）
- `src/`：頁面版型 `shell.html`、介面 `ui.js`、AI 的包裝 `ai.js`、說明文字 `help.js`
- `reader/`：讀牌 `read.c`（WebAssembly）、`reader.js`，拼成牌譜 `tracker.js`，辨認用的權重 `reader.json`
- `engine/`：規則與算台 `core.h`、牌局流程 `game.h`、特徵 `feat.h`、規則型對手 `heur.h`、神經網路 `nn.h`（訓練）、`netw.h`（網頁）、自我對打 `env.c`、訓練 `train.c`、網頁介面 `web.c`；成品 `ai.wasm`、`net.json`、`best.npz`
- `train/`：訓練 `train.py`、對打 `vs.py`、壓成網頁用的檔案 `pack.py`
- `test/`、`engine/test/`：測試

## 重新組建與測試

```
python3 build.py                                   # 由 src/、reader/、engine/ 組成 index.html
bash engine/build_wasm.sh engine/ai.wasm           # 需要 clang 和 wasm-ld
clang -O2 -shared -fPIC -march=native -o /tmp/libtest.so engine/lib_test.c -lm
cd engine/test && python3 test_core.py /tmp/libtest.so   # 算台：截圖例子、錄影結算、和另一份獨立寫的算法隨機對照
node test/ai_test.js engine/ai.wasm engine/net.json arena 60 replay 40   # 網頁版 AI：對打、牌譜重建後建議要一模一樣
```

訓練需要有 AMX 的 x86 機器：`bash engine/build.sh engine/libtw.so`，再 `python train/train.py 存檔資料夾`。
