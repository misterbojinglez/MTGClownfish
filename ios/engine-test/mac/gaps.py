import sys,re
for l in open(sys.argv[1]):
    if '<-' not in l: continue
    k,v=l.split('<-',1); refs=[r for r in v.split() if re.match(r'(forge|tabletop|org/jgrapht|com/google|org/java_websocket)/',r)]
    refs=[r for r in refs if not re.match(r'com/google/common/io/Temp|forge/(download|update)/',r)]
    if refs and 'java/awt' not in k and 'swing' not in k: print(k.strip(),'<-',len(refs),' '.join(refs[:6]))
