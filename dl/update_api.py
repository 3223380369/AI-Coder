import base64, json, os, time, urllib.request, urllib.error

ROOT = r"D:\codeagent"
REPO = "liuben3223380369-ops/AI-Coder"
TOKEN = os.environ["GITHUB_TOKEN"]
API = "https://api.github.com"
FILES = [
    "README.md",
    "proj/README.md",
    "proj/AndroidManifest.xml",
    "proj/java/com/codeagent/local/Agent.java",
    "proj/java/com/codeagent/local/Research.java",
    "proj/java/com/codeagent/local/KnowledgeBase.java",
]
HEADERS = {
    "Authorization": "token " + TOKEN,
    "User-Agent": "AI-Coder-Publisher",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}


def api(method, path, payload=None, timeout=180):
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


entries = []
for rel in FILES:
    raw = open(os.path.join(ROOT, rel.replace("/", os.sep)), "rb").read()
    blob = api("POST", "/repos/%s/git/blobs" % REPO, {
        "content": base64.b64encode(raw).decode("ascii"), "encoding": "base64"})
    entries.append({"path": rel, "mode": "100644", "type": "blob", "sha": blob["sha"]})
    print("blob", rel, blob["sha"][:8])

ref = api("GET", "/repos/%s/git/ref/heads/main" % REPO, timeout=60)
parent = ref["object"]["sha"]
commit = api("GET", "/repos/%s/git/commits/%s" % (REPO, parent), timeout=60)
tree = api("POST", "/repos/%s/git/trees" % REPO, {
    "base_tree": commit["tree"]["sha"], "tree": entries}, timeout=120)
c2 = api("POST", "/repos/%s/git/commits" % REPO, {
    "message": "fix: 清理回答里被模型照抄的引用占位符\n\n"
               "提示词不再使用占位符示例，改为 [1]；展示前清理「[编号]」「[K编号]」和句末裸词，代码块内不改。\n"
               "版本 0.1.2 / versionCode 151。",
    "tree": tree["sha"], "parents": [parent]}, timeout=120)
api("PATCH", "/repos/%s/git/refs/heads/main" % REPO, {"sha": c2["sha"], "force": False})
print("commit", c2["sha"])

try:
    api("POST", "/repos/%s/git/refs" % REPO, {"ref": "refs/tags/v0.1.2", "sha": c2["sha"]})
    print("tag v0.1.2")
except RuntimeError as e:
    print("tag:", e)
