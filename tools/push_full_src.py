# -*- coding: utf-8 -*-
"""把「PC 端 + 安卓端」源码完整推到 GitHub（不依赖本地 git，走 Git Data API）。

口径（写死在下面，跑完会产出清单文件一起提交）：
- 推：我们自己的源码 —— 安卓工程 proj/、PC 端 pc/ 的 main/main.js/preload/core/renderer/
  scripts/test/skills/proj/assets(小文件)/docs/regression、tools/ 里的脚本、docs/、根目录构建脚本与说明。
- 不推（并在清单里逐个说明原因）：
  · 二进制产物与运行时：*.so *.a *.dll *.exe *.bin *.gguf *.apk *.zip 等；
  · 依赖与构建目录：node_modules、dist、runtime、runtime-optional、container、build、sdk、dl、models；
  · 第三方引擎源码树 src/llamacpp、src/sd、src/whisper.cpp-master、src/kleidiai-*、src/build-android：
    这些是上游仓库的副本，体量 800MB+，不重复镜像；清单里给出上游项目与版本锚点。
- 单文件上限 6 MB（超了跳过并记账），避免把大二进制混进源码树。
"""
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = r"D:\codeagent"
TOKEN = os.environ.get("GITHUB_TOKEN") or os.environ.get("GHTOKEN")
REPO_ID = 1493670338
API = "https://api.github.com"
MAX_FILE = 6 * 1024 * 1024
CACHE = os.path.join(ROOT, ".cache", "blobcache.json")
CHUNK = 120  # 单次建 tree 的条目上限：GitHub 侧一次塞 1000+ 条会 422 timed out

SKIP_DIR_NAMES = {
    "node_modules", "dist", "runtime", "runtime-optional", "container", "build",
    "sdk", "dl", "models", "tmp", "shots", ".cache", "inst-test2", "release",
    "repo-sync", "wsl", "ref4", "out", ".git", "__pycache__",
}
SKIP_EXT = {
    ".so", ".a", ".dll", ".exe", ".bin", ".gguf", ".apk", ".apkz", ".zip", ".tar",
    ".gz", ".xz", ".7z", ".jar", ".class", ".dex", ".o", ".obj", ".lib", ".pdb",
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".mp3", ".wav", ".mp4",
    ".safetensors", ".onnx", ".pt", ".pth", ".whl", ".deb", ".img", ".iso",
}
KEEP_EXT = {
    ".java", ".kt", ".xml", ".gradle", ".properties", ".pro", ".mk", ".cmake",
    ".cpp", ".cc", ".c", ".h", ".hpp", ".js", ".mjs", ".cjs", ".ts", ".json",
    ".md", ".txt", ".sh", ".ps1", ".bat", ".py", ".yml", ".yaml", ".toml",
    ".html", ".css", ".svg", ".gradle", ".cfg", ".ini", ".conf", ".cmake",
}

INCLUDE_ROOTS = [
    "proj",
    "pc/main", "pc/main.js", "pc/preload.js", "pc/package.json", "pc/package-lock.json",
    "pc/core", "pc/renderer", "pc/scripts", "pc/test", "pc/skills", "pc/proj",
    "pc/docs", "pc/regression", "pc/assets", "pc/.gitignore", "pc/README.md", "pc/NOTICE.md",
    "pc/docs.json", "pc/settings.json",
    "tools", "docs",
    ".gitignore", "README.md", "build.ps1",
    "架构改造台账-0.5.39.md",
]

EXCLUDE_PREFIX = [
    "src/", "ref/", "ref2/", "ref3/", "ref5/", "ref6/", "pocketorca/",
    "backup-before-fix-20261224/", "smoke/", "inst-test2/", "repo-sync/",
]


def req(method, path, payload=None, raw=False):
    url = path if path.startswith("http") else API + path
    data = None
    headers = {
        "Authorization": "token " + TOKEN,
        "User-Agent": "codeagent-push",
        "Accept": "application/vnd.github+json",
    }
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    r = urllib.request.Request(url, data=data, headers=headers, method=method)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(r, timeout=120) as resp:
                body = resp.read()
            if raw:
                return body
            return json.loads(body.decode("utf-8") or "{}")
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")[:300]
            if e.code in (500, 502, 503, 504) and attempt < 3:
                time.sleep(2 + attempt * 2)
                continue
            raise RuntimeError("%s %s -> %s %s" % (method, path, e.code, msg))
        except Exception:
            if attempt < 3:
                time.sleep(2 + attempt * 2)
                continue
            raise
    raise RuntimeError("giving up: " + path)


def walk():
    picked, skipped = [], []
    for entry in INCLUDE_ROOTS:
        full = os.path.join(ROOT, entry)
        if not os.path.exists(full):
            skipped.append((entry, "not found"))
            continue
        if os.path.isfile(full):
            picked.append(full)
            continue
        for dirpath, dirnames, filenames in os.walk(full):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIR_NAMES]
            for fn in filenames:
                p = os.path.join(dirpath, fn)
                rel = os.path.relpath(p, ROOT).replace("\\", "/")
                if any(rel.startswith(x) for x in EXCLUDE_PREFIX):
                    continue
                picked.append(p)
    keep = []
    for p in picked:
        rel = os.path.relpath(p, ROOT).replace("\\", "/")
        ext = os.path.splitext(p)[1].lower()
        try:
            size = os.path.getsize(p)
        except OSError:
            continue
        if ext in SKIP_EXT:
            skipped.append((rel, "binary ext %s" % ext))
            continue
        if ext and ext not in KEEP_EXT:
            # 没见过的后缀：只有在很小的时候才带上（配置/锁文件之类）
            if size > 512 * 1024:
                skipped.append((rel, "unknown ext %s (%d B)" % (ext, size)))
                continue
        if size > MAX_FILE:
            skipped.append((rel, "too large %.1f MB" % (size / 1048576.0)))
            continue
        keep.append((rel, p, size))
    return keep, skipped


def main():
    if not TOKEN:
        print("need GITHUB_TOKEN/GHTOKEN")
        return 1
    repo = req("GET", "/repositories/%d" % REPO_ID)
    full = repo["full_name"]
    head = repo["default_branch"]
    print("repo=%s branch=%s" % (full, head))

    ref = req("GET", "/repos/%s/git/ref/heads/%s" % (full, head))
    base_commit = ref["object"]["sha"]
    commit = req("GET", "/repos/%s/git/commits/%s" % (full, base_commit))
    base_tree = commit["tree"]["sha"]

    files, skipped = walk()
    print("files to push: %d ; skipped: %d" % (len(files), len(skipped)))

    # 清单文件一起进仓库，方便核对「完整」到什么程度
    lines = ["# 源码推送清单（自动生成）", "",
             "仓库：`%s`  基线提交：`%s`" % (full, base_commit[:10]), "",
             "## 已推送（%d 个文件，%.1f MB）" % (len(files), sum(f[2] for f in files) / 1048576.0), ""]
    for rel, p, size in sorted(files):
        lines.append("- `%s`（%.1f KB）" % (rel, size / 1024.0))
    lines += ["", "## 未推送及原因（%d 项）" % len(skipped), ""]
    for rel, why in sorted(skipped):
        lines.append("- `%s` — %s" % (rel, why))
    lines += ["", "## 第三方引擎（不镜像，按上游取）", "",
              "- `src/llamacpp/llama.cpp-1.2.0` → 上游 llama.cpp，本项目只保留 JNI 胶水 `proj/jni/`",
              "- `src/sd` → stable-diffusion.cpp",
              "- `src/whisper.cpp-master` → whisper.cpp",
              "- `src/kleidiai-v1.32.0` → Arm KleidiAI",
              "- `src/build-android`、`src/ggmltmp` → 构建中间产物，可重新生成",
              ""]
    inv = "\n".join(lines).encode("utf-8")

    cache = {}
    if os.path.exists(CACHE):
        try:
            cache = json.load(open(CACHE, "r", encoding="utf-8"))
        except Exception:
            cache = {}
    entries = []
    ok = 0
    reused = 0
    for rel, p, size in files:
        st = os.stat(p)
        key = rel
        hit = cache.get(key)
        if hit and hit[0] == size and abs(hit[1] - st.st_mtime) < 1:
            entries.append({"path": rel, "mode": "100644", "type": "blob", "sha": hit[2]})
            reused += 1
            ok += 1
            continue
        with open(p, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        blob = req("POST", "/repos/%s/git/blobs" % full,
                   {"content": b64, "encoding": "base64"})
        entries.append({"path": rel, "mode": "100644", "type": "blob", "sha": blob["sha"]})
        cache[key] = [size, st.st_mtime, blob["sha"]]
        ok += 1
        if ok % 25 == 0:
            print("  blobs %d/%d (reused %d)" % (ok, len(files), reused))
            os.makedirs(os.path.dirname(CACHE), exist_ok=True)
            json.dump(cache, open(CACHE, "w", encoding="utf-8"))
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    json.dump(cache, open(CACHE, "w", encoding="utf-8"))
    print("blobs done: %d (reused %d)" % (ok, reused))
    blob = req("POST", "/repos/%s/git/blobs" % full,
               {"content": base64.b64encode(inv).decode("ascii"), "encoding": "base64"})
    entries.append({"path": "SOURCE-INVENTORY.md", "mode": "100644", "type": "blob", "sha": blob["sha"]})

    # 一次塞 1000+ 条会 422 timed out：分批挂到 base_tree 上，逐批累进
    tree_sha = base_tree
    for i in range(0, len(entries), CHUNK):
        part = entries[i:i + CHUNK]
        t = req("POST", "/repos/%s/git/trees" % full,
                {"base_tree": tree_sha, "tree": part})
        tree_sha = t["sha"]
        print("  tree %d/%d -> %s" % (min(i + CHUNK, len(entries)), len(entries), tree_sha[:8]))
    msg = "src: 完整推送 PC 端与安卓端源码（%d 文件，含清单）" % len(entries)
    newc = req("POST", "/repos/%s/git/commits" % full,
               {"message": msg, "tree": tree_sha, "parents": [base_commit]})
    req("PATCH", "/repos/%s/git/refs/heads/%s" % (full, head), {"sha": newc["sha"]})
    print("pushed commit=%s files=%d" % (newc["sha"], len(entries)))
    with open(os.path.join(ROOT, "docs", "源码推送清单.md"), "wb") as f:
        f.write(inv)
    return 0


if __name__ == "__main__":
    sys.exit(main())
