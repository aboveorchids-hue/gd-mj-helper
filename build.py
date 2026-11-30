import json,os
h=open('src/shell.html').read()
eng=open('src/core.js').read().replace("if (typeof module !== 'undefined') module.exports = MJ;","")+"\n"+open('src/ai.js').read().replace("if (typeof module !== 'undefined') module.exports = AI;","")
ui=open('src/ui.js').read()
if os.path.exists('src/templates.json'): ui=ui.replace('/*DEFAULT_TEMPLATES*/[]',open('src/templates.json').read())
ui=ui.replace('/*REF_DATA*/null',open('src/ref.json').read())
import datetime
ver=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime('%Y.%m.%d-%H%M')
h=h.replace('/*VERSION*/',ver)
h=h.replace('/*ENGINE*/',eng).replace('/*UI*/',ui)
assert '</script' not in eng
open('index.html','w').write(h); print(len(h))
