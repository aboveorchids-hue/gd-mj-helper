#!/bin/bash
# 讀牌程式 read.c → wasm，直接換進 reader.json（其他欄位是辨認用的權重、範本和牌桌位置，不動）
cd "$(dirname "$0")" && T=$(mktemp -d) && O="$T/read.wasm" && clang --target=wasm32 -DWASM -O3 -msimd128 -mbulk-memory -ffast-math -fno-builtin-memcpy -fno-builtin-memset -nostdlib -Wl,--no-entry -Wl,--allow-undefined -Wl,-z,stack-size=262144 -o "$O" read.c && python3 - "$O" <<'P'
import json, base64, sys
o = json.load(open('reader.json')); b = base64.b64encode(open(sys.argv[1], 'rb').read()).decode(); print('一樣' if b == o['wasm'] else '換成新的', len(b) * 3 // 4, '位元組'); o['wasm'] = b; json.dump(o, open('reader.json', 'w'), separators=(',', ':'))
P
rm -f "$O"; rmdir "$T"
