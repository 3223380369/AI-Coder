import base64, json, os, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = r"D:\codeagent"
REPO = "liuben3223380369-ops/AI-Coder"
TOKEN = os.environ["GITHUB_TOKEN"]
API = "https://api.github.com"

FILES = [
    ".gitignore",
    "README.md",
    "build.ps1",
    "tools/build.py",
    "tools/pack_apk.py",
    "tools/fetch_src.ps1",
    "tools/rhino.jar",
]
for dp, dn, fn in os.walk(os.path.join(ROOT, "assets", "libs")):
    for f in fn:
        FILES.append(os.path.relpath(os.path.join(dp, f), ROOT).replace("\\", "/"))
for top in ("proj",):
    for dp, dn, fn in os.walk(os.path.join(ROOT, top)):
        for f in fn:
            rel = os.path.relpath(os.path.join(dp, f), ROOT).replace("\\", "/")
            if rel == "proj/assets/alpine.tar.gz":
                continue
            FILES.append(rel)

HEADERS = {
    "Authorization": "token " + TOKEN,
    "User-Agent": "AI-Coder-Publisher",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}


def api(method, path, payload=None, timeout=180):
    data = None
    headers = dict(HEADERS)
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(API + path, data=data, headers=headers, method=method)
    last = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                body = r.read()
                return json.loads(body) if body else {}
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            last = "HTTP %s %s" % (e.code, detail[:500])
            if e.code in (429, 500, 502, 503, 504):
                time.sleep(2 + attempt * 3)
                continue
            raise RuntimeError(last)
        except Exception as e:
            last = str(e)
            time.sleep(2 + attempt * 3)
    raise RuntimeError(last)


def blob(rel):
    path = os.path.join(ROOT, rel.replace("/", os.sep))
    with open(path, "rb") as f:
        raw = f.read()
    payload = {"content": base64.b64encode(raw).decode("ascii"), "encoding": "base64"}
    for attempt in range(4):
        try:
            r = api("POST", "/repos/%s/git/blobs" % REPO, payload, timeout=300)
            return rel, r["sha"], len(raw)
        except Exception as e:
            if attempt == 3:
                raise
            time.sleep(3 + attempt * 4)


def main():
    print("files:", len(FILES))
    results = []
    with ThreadPoolExecutor(max_workers=4) as ex:
        futs = [ex.submit(blob, f) for f in FILES]
        for i, fut in enumerate(as_completed(futs), 1):
            rel, sha, size = fut.result()
            results.append((rel, sha, size))
            if i % 10 == 0 or i == len(FILES):
                print("uploaded %d/%d" % (i, len(FILES)))
    entries = [{"path": rel, "mode": "100644", "type": "blob", "sha": sha}
               for rel, sha, size in sorted(results)]
    tree = api("POST", "/repos/%s/git/trees" % REPO, {"tree": entries}, timeout=120)
    print("tree:", tree["sha"])
    parent = None
    try:
        ref0 = api("GET", "/repos/%s/git/ref/heads/main" % REPO, timeout=60)
        parent = ref0["object"]["sha"]
    except Exception:
        pass
    payload = {
        "message": "release: AI 码匠 0.1.1（源码与构建脚本）\n\n"
                   "基于 v149 全项目审计修复版整理；版本号 0.1.1 / versionCode 150。",
        "tree": tree["sha"],
    }
    if parent:
        payload["parents"] = [parent]
    commit = api("POST", "/repos/%s/git/commits" % REPO, payload, timeout=120)
    print("commit:", commit["sha"])
    if parent:
        ref = api("PATCH", "/repos/%s/git/refs/heads/main" % REPO,
                  {"sha": commit["sha"], "force": False})
        print("ref updated:", ref["ref"])
    else:
        ref = api("POST", "/repos/%s/git/refs" % REPO, {
            "ref": "refs/heads/main", "sha": commit["sha"]})
        print("ref:", ref["ref"])
    total = sum(s for _, _, s in results)
    print("DONE %.1f MB, %d files" % (total / 1048576.0, len(results)))


if __name__ == "__main__":
    main()
