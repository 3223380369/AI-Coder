import base64, json, os, sys, time, urllib.request, urllib.error

ROOT = r"D:\codeagent"
REPO = "liuben3223380369-ops/AI-Coder"
TOKEN = os.environ["GITHUB_TOKEN"]
API = "https://api.github.com"
PATH = "proj/assets/alpine.tar.gz"

HEADERS = {
    "Authorization": "token " + TOKEN,
    "User-Agent": "AI-Coder-Publisher",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}


def api(method, path, payload=None, timeout=1800):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = dict(HEADERS)
    if data:
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(API + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError("HTTP %s %s" % (e.code, e.read().decode("utf-8", "replace")[:800]))


raw = open(os.path.join(ROOT, PATH.replace("/", os.sep)), "rb").read()
print("size: %.1f MB -> base64 %.1f MB" % (len(raw) / 1048576.0, len(raw) * 4 / 3 / 1048576.0))
t0 = time.time()
blob = api("POST", "/repos/%s/git/blobs" % REPO, {
    "content": base64.b64encode(raw).decode("ascii"),
    "encoding": "base64",
})
print("blob:", blob["sha"], "%.1fs" % (time.time() - t0))

ref = api("GET", "/repos/%s/git/ref/heads/main" % REPO, timeout=60)
parent = ref["object"]["sha"]
commit = api("GET", "/repos/%s/git/commits/%s" % (REPO, parent), timeout=60)
tree = api("POST", "/repos/%s/git/trees" % REPO, {
    "base_tree": commit["tree"]["sha"],
    "tree": [{"path": PATH, "mode": "100644", "type": "blob", "sha": blob["sha"]}],
})
c2 = api("POST", "/repos/%s/git/commits" % REPO, {
    "message": "assets: 补入 Alpine 沙箱 rootfs（alpine.tar.gz）",
    "tree": tree["sha"],
    "parents": [parent],
})
api("PATCH", "/repos/%s/git/refs/heads/main" % REPO, {"sha": c2["sha"], "force": False})
print("commit:", c2["sha"], "DONE")
