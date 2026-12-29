import io, re, json, time, urllib.request, urllib.error, datetime
src = r'D:\codeagent\proj\java\com\codeagent\local\ModelCatalog.java'
out = r'D:\codeagent\build\catalog-head-20261224.jsonl'
s = io.open(src, 'r', encoding='utf-8').read()
urls = []
mirror = re.search(r'MIRROR\s*=\s*"([^"]+)"', s)
base = mirror.group(1) if mirror else ''
for path in re.findall(r'MIRROR\s*\+\s*"([^"]+)"', s):
    u = base + path
    if u not in urls:
        urls.append(u)
with io.open(out, 'w', encoding='utf-8', newline='\n') as f:
    f.write('# ' + datetime.datetime.now().isoformat() + ' HEAD only; no model bytes downloaded\n')
    for i, u in enumerate(urls, 1):
        rec = {'index': i, 'url': u}
        req = urllib.request.Request(u, method='HEAD', headers={'User-Agent': 'Mozilla/5.0', 'Accept': '*/*'})
        try:
            with urllib.request.urlopen(req, timeout=8) as r:
                rec.update(status=r.status, final_url=r.geturl(), content_length=r.headers.get('Content-Length'), content_type=r.headers.get('Content-Type'))
        except urllib.error.HTTPError as e:
            rec.update(status=e.code, final_url=e.geturl(), content_length=e.headers.get('Content-Length') if e.headers else None, error=str(e))
        except Exception as e:
            rec.update(status=None, error=type(e).__name__ + ': ' + str(e))
        line = json.dumps(rec, ensure_ascii=False)
        f.write(line + '\n'); f.flush()
        print(line, flush=True)
        time.sleep(1)
print('TOTAL', len(urls), flush=True)
