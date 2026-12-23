import json,os,datetime
h=open('src/shell.html').read()
eng=open('src/core.js').read().replace("if (typeof module !== 'undefined') module.exports = MJ;","")+"\n"+open('src/ai.js').read().replace("if (typeof module !== 'undefined') module.exports = AI;","")
vis=open('src/vision.js').read().replace("if (typeof module !== 'undefined') module.exports = VISION;","").replace('/*VTPL*/null',open('src/vtpl.json').read())
ui=vis+"\n"+open('src/newai.js').read().replace('/*NEWAIPACK*/null',open('src/newai.json').read())+"\n"+open('src/ui.js').read()
ver=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime('%Y.%m.%d-%H%M')
h=h.replace('/*VERSION*/',ver)
h=h.replace('/*ENGINE*/',eng).replace('/*UI*/',ui)
assert '</script' not in eng and '</script' not in ui
open('index.html','w').write(h); print(len(h), ver)
