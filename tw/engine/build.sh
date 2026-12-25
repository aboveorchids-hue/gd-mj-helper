#!/bin/bash
# 訓練用函式庫（需要有 AMX 的 x86 機器）；用法：build.sh 輸出檔
clang -O3 -march=native -mamx-tile -mamx-bf16 -ffast-math -shared -fPIC -Wall -Wno-unused-function -o "${1:-libtw.so}" "$(dirname "$0")/train.c" -lm -lpthread 2>&1 | head -30
