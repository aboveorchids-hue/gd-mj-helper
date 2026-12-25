#!/bin/bash
# 網頁用的 AI（wasm）；用法：build_wasm.sh 輸出檔
cd "$(dirname "$0")" && clang --target=wasm32 -DWASM -O3 -msimd128 -mbulk-memory -ffast-math -fno-builtin-memcpy -fno-builtin-memset -nostdlib -Wl,--no-entry -Wl,-z,stack-size=1048576 -Wl,--initial-memory=83886080 -Wall -Wno-unused-function -o "${1:-ai.wasm}" web.c
