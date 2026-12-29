# -*- coding: utf-8 -*-
import io, re

SRC = r"D:\codeagent\build\orc\dex-summary.txt"
OUT = r"D:\codeagent\build\orc\key-classes.txt"

want = [
    "com/dawoer/npullm/search/SearchService;",
    "com/dawoer/npullm/search/SearchController;",
    "com/dawoer/npullm/search/EngineRegistry;",
    "com/dawoer/npullm/ServerChatStreamer;",
    "com/dawoer/npullm/ChatMedia;",
    "com/dawoer/npullm/GgufProbe;",
    "com/dawoer/npullm/KeyStoreBox;",
    "com/dawoer/npullm/rag/RagEmbedClient;",
    "com/dawoer/npullm/rag/RagChunker;",
    "com/dawoer/npullm/search/QuoteProvider;",
    "com/dawoer/npullm/search/OpenMeteoProvider;",
]

lines = io.open(SRC, encoding='utf-8').read().split('\n')
blocks = []
cur = None
for l in lines:
    if l.startswith('===== '):
        cur = [l]
        blocks.append(cur)
    elif cur is not None:
        cur.append(l)

out = io.open(OUT, 'w', encoding='utf-8')
for b in blocks:
    head = b[0]
    if not any(w in head for w in want):
        continue
    out.write(head + '\n')
    for l in b[1:]:
        s = l.strip()
        if s.startswith('m: '):
            if 'lambda$' in s:
                continue
            out.write('  ' + s + '\n')
        elif l.strip().startswith('"') or l.strip().startswith('strings'):
            # strings 段：去掉 // string@ 注释
            t = re.sub(r'\s*//\s*string@[0-9a-f]+', '', l)
            out.write(t + '\n')
    out.write('\n')
out.close()
print("done")
