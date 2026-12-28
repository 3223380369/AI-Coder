import urllib.request, re, sys

UA_M = ("Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36")
UA_D = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36")

url = "https://m.so.com/s?q=llama.cpp"
for name, ua in (("mobile", UA_M), ("desktop", UA_D)):
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept-Language": "zh-CN,zh;q=0.9"})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            html = r.read().decode("utf-8", "replace")
    except Exception as e:
        print(name, "ERR", e)
        continue
    print("=== %s len=%d" % (name, len(html)))
    print("title:", (re.search(r"<title>(.*?)</title>", html, re.S) or [None, ""])[1][:80])
    for cls in ("r-results", "res-list", "g-card", "result", "jump?u=", "qcaptcha", "访问异常"):
        print("  %-10s %d" % (cls, html.count(cls)))
    open(r"D:\codeagent\build\so_%s.html" % name, "w", encoding="utf-8").write(html)
