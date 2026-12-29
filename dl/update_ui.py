import base64, json, os, urllib.request, urllib.error

ROOT = r"D:\codeagent"
REPO = "liuben3223380369-ops/AI-Coder"
TOKEN = os.environ["GITHUB_TOKEN"]
API = "https://api.github.com"
FILES = [
    "README.md",
    "proj/java/com/codeagent/local/MainActivity.java",
]
HEADERS = {
    "Authorization": "token " + TOKEN,
    "User-Agent": "AI-Coder-Publisher",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}


def api(method, path, payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    h = dict(HEADERS)
    if data:
        h["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(API + path, data=data, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        raise RuntimeError("HTTP %s %s" % (e.code, e.read().decode("utf-8", "replace")[:600]))


entries = []
for rel in FILES:
    raw = open(os.path.join(ROOT, rel.replace("/", os.sep)), "rb").read()
    b = api("POST", "/repos/%s/git/blobs" % REPO, {
        "content": base64.b64encode(raw).decode("ascii"), "encoding": "base64"})
    entries.append({"path": rel, "mode": "100644", "type": "blob", "sha": b["sha"]})
    print("blob", rel, b["sha"][:8])

ref = api("GET", "/repos/%s/git/ref/heads/main" % REPO)
parent = ref["object"]["sha"]
commit = api("GET", "/repos/%s/git/commits/%s" % (REPO, parent))
tree = api("POST", "/repos/%s/git/trees" % REPO, {
    "base_tree": commit["tree"]["sha"], "tree": entries})
c2 = api("POST", "/repos/%s/git/commits" % REPO, {
    "message": "ui: 顶栏定位到 y=120，第二行随之上移\n\n版本号保持 0.1.2 / versionCode 151。",
    "tree": tree["sha"], "parents": [parent]})
api("PATCH", "/repos/%s/git/refs/heads/main" % REPO, {"sha": c2["sha"], "force": False})
api("PATCH", "/repos/%s/git/refs/tags/v0.1.2" % REPO, {"sha": c2["sha"], "force": True})
print("commit", c2["sha"], "tag v0.1.2 moved")
