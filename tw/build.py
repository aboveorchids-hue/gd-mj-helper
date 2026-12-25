# 把所有東西合成一個 index.html。用法：python3 build.py <ai.wasm> <網路.json>（省略時用 engine/ai.wasm、engine/net.json）
import json, os, sys, base64, datetime
D = os.path.dirname(os.path.abspath(__file__)); rd = lambda f, m='r': open(f if os.path.isabs(f) else os.path.join(D, f), m).read()
wasm = rd(sys.argv[1] if len(sys.argv) > 1 else 'engine/ai.wasm', 'rb'); nets = json.loads(rd(sys.argv[2] if len(sys.argv) > 2 else 'engine/net.json'))
code = '\n'.join(rd(f) for f in ['src/ai.js', 'reader/reader.js', 'reader/tracker.js', 'src/help.js', 'src/ui.js']) + '\ninit();'
code = code.replace('/*PACK*/null', json.dumps(dict(wasm=base64.b64encode(wasm).decode(), nets=nets), separators=(',', ':'))).replace('/*RPACK*/null', rd('reader/reader.json').strip())
assert '</script' not in code; ver = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime('%Y.%m.%d-%H%M')
h = rd('src/shell.html').replace('/*VERSION*/', ver).replace('/*CODE*/', code); open(os.path.join(D, 'index.html'), 'w').write(h); print(len(h) // 1024, 'KB', ver)
