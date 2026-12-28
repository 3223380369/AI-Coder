# -*- coding: utf-8 -*-
"""把安卓端本次改动的源码增量推到 GitHub（不依赖本地 git）。

只提交改动文件：以当前 main 的树作 base_tree，追加若干 blob，再建 commit 并快进 ref。
仓库改过名/搬过家时，先按仓库 ID 问出当前全名，避免 307 把 POST 打散。
"""
import base64
import json
import os
import sys
import urllib.error
import urllib.request

ROOT = r"D:\codeagent"
REPO_ID = 1493670338
TOKEN = os.environ["GITHUB_TOKEN"]
API = "https://api.github.com"
REPO = "3223380369/AI-Coder"

FILES = [
    "proj/AndroidManifest.xml",
    "proj/java/com/codeagent/local/Prefs.java",
    "proj/java/com/codeagent/local/Research.java",
    "proj/java/com/codeagent/local/MainActivity.java",
    "proj/java/com/codeagent/local/SelfCheck.java",
    "proj/java/com/codeagent/local/BrowserController.java",
    "proj/java/com/codeagent/local/SettingsWebPage.java",
    "proj/java/com/codeagent/local/SettingsLogPage.java",
    "proj/java/com/codeagent/local/Agent.java",
    "proj/java/com/codeagent/local/ModelPool.java",
    "proj/java/com/codeagent/local/LlmEngine.java",
    "proj/java/com/codeagent/local/Util.java",
    "proj/java/com/codeagent/local/ChatView.java",
    "proj/jni/llama_jni.cpp",
    "proj/java/com/codeagent/local/Prompt.java",
    "proj/java/com/codeagent/local/MemPlan.java",
    "proj/java/com/codeagent/local/GgufMeta.java",
    "proj/java/com/codeagent/local/ModelProfile.java",
    "proj/java/com/codeagent/local/LocalApi.java",
    "proj/java/com/codeagent/local/HttpServer.java",
]

MESSAGE = (
    "android 0.5.49: 只允许一路推理同时跑，第二路立刻被拒并说明原因；"
    "不再出现「发出去了却一直没字」\n\n"
    "1) 引擎启动闸门：界面、本机接口、自检探针是三个不同线程的入口，共用同一个上下文。"
    "以前是「先看有没有在跑，再置位」，两路几乎同时进来会双双通过，然后一起写同一个上下文。"
    "现在把判断和置位放进同一把锁，第二路拿不到启动权。\n\n"
    "2) 对话入口提前拦：引擎正在生成时不再静默吞掉，而是写一条日志并让收尾提示直接告诉用户"
    "「模型正被另一路占用，这一轮没有发出去」。\n\n"
    "3) 本机接口复核：进入生成前再查一次引擎是否在跑，在跑就回 503 忙，不让请求白等到超时。\n\n"
    "实测（模拟器、0.8B、上下文 8192）：界面发一句话进入生成后，立刻用本机接口发请求，"
    "接口 3 秒内回 503「App 内正在对话，稍后再试」；界面这一轮照常出完整回答，进程没有崩；"
    "这一轮结束后再发同一请求，接口正常 200 返回内容。\n\n"
    "版本号 0.5.49 / versionCode 460。"
)

HEADERS = {
    "Authorization": "token " + TOKEN,
    "User-Agent": "AI-Coder-Publisher",
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
}


def api(method, path, payload=None, timeout=120):
    data = None
    headers = dict(HEADERS)
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(API + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read()
            return json.loads(body) if body else {}
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")
        raise RuntimeError("HTTP %s %s %s %s" % (e.code, method, path, detail[:400]))


def resolve_repo():
    try:
        info = api("GET", "/repositories/%d" % REPO_ID)
        return info["full_name"]
    except Exception as e:
        print("resolve repo failed, fallback:", e)
        return REPO


def blob(rel):
    path = os.path.join(ROOT, rel.replace("/", os.sep))
    with open(path, "rb") as f:
        raw = f.read()
    r = api("POST", "/repos/%s/git/blobs" % REPO,
            {"content": base64.b64encode(raw).decode("ascii"), "encoding": "base64"}, 300)
    print("blob %-58s %7d B  %s" % (rel, len(raw), r["sha"][:12]))
    return rel, r["sha"]


def main():
    global REPO
    REPO = resolve_repo()
    print("repo:", REPO)

    ref = api("GET", "/repos/%s/git/ref/heads/main" % REPO)
    parent = ref["object"]["sha"]
    commit = api("GET", "/repos/%s/git/commits/%s" % (REPO, parent))
    base_tree = commit["tree"]["sha"]
    print("parent commit:", parent[:12], "base tree:", base_tree[:12])

    entries = []
    for rel in FILES:
        rel, sha = blob(rel)
        entries.append({"path": rel, "mode": "100644", "type": "blob", "sha": sha})

    tree = api("POST", "/repos/%s/git/trees" % REPO,
               {"base_tree": base_tree, "tree": entries}, 180)
    print("tree:", tree["sha"][:12])

    c = api("POST", "/repos/%s/git/commits" % REPO,
            {"message": MESSAGE, "tree": tree["sha"], "parents": [parent]}, 180)
    print("commit:", c["sha"])

    upd = api("PATCH", "/repos/%s/git/refs/heads/main" % REPO,
              {"sha": c["sha"], "force": False})
    print("ref:", upd["ref"], "->", upd["object"]["sha"][:12])


if __name__ == "__main__":
    sys.exit(main())
