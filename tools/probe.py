import urllib.request, sys

cands = [
    ("tuna", "https://mirrors.tuna.tsinghua.edu.cn/Adoptium/17/jdk/x64/windows/OpenJDK17U-jdk_x64_windows_hotspot_17.0.21.1_2.zip"),
    ("ms", "https://aka.ms/download-jdk/microsoft-jdk-17-windows-x64.zip"),
    ("hw", "https://mirrors.huaweicloud.com/openjdk/17.0.2/openjdk-17.0.2_windows-x64_bin.zip"),
    ("tuna-oj", "https://mirrors.tuna.tsinghua.edu.cn/Adoptium/17/jdk/x64/windows/"),
]

hdrs = [
    {"User-Agent": "Mozilla/5.0"},
    {"User-Agent": "Wget/1.21"},
    {},
]

for name, url in cands:
    for i, h in enumerate(hdrs):
        try:
            req = urllib.request.Request(url, headers=h)
            r = urllib.request.urlopen(req, timeout=20)
            info = r.headers.get("Content-Length")
            print(name, "hdr%d" % i, r.status, info, r.geturl()[:90])
            r.close()
            break
        except Exception as e:
            print(name, "hdr%d" % i, "ERR", e)