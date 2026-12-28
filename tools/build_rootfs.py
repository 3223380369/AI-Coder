import io, os, re, sys, tarfile, urllib.request, time

MIRROR = "https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.20"
CACHE = r"D:\codeagent\dl\apk_cache"
BASE = r"D:\codeagent\dl\alpine.tar.gz"
OUT = r"D:\codeagent\proj\assets\alpine.tar.gz"
BRANCHES = ["main", "community"]

os.makedirs(CACHE, exist_ok=True)


def fetch(url, dest=None):
    req = urllib.request.Request(url, headers={"User-Agent": "apk-fetch/1.0"})
    with urllib.request.urlopen(req, timeout=180) as r:
        data = r.read()
    if dest:
        open(dest, "wb").write(data)
    return data


def load_index():
    idx = {}
    for br in BRANCHES:
        raw = fetch("%s/%s/aarch64/APKINDEX.tar.gz" % (MIRROR, br))
        tf = tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz")
        text = ""
        for m in tf.getmembers():
            if m.name == "APKINDEX":
                text = tf.extractfile(m).read().decode("utf-8", "ignore")
        for blk in text.split("\n\n"):
            rec = {}
            for line in blk.splitlines():
                if len(line) > 1 and line[1] == ":":
                    rec[line[0]] = line[2:]
            if "P" in rec:
                rec["_branch"] = br
                idx[rec["P"]] = rec
    return idx


def parse_deps(s):
    out = []
    for tok in s.split():
        tok = tok.split("!")[0]
        if tok.startswith("cmd:") or tok.startswith("pc:"):
            continue
        name = re.split(r"[<>=~]", tok)[0]
        if name:
            out.append(name)
    return out


def resolve(idx, roots):
    provides = {}
    for name, rec in idx.items():
        provides.setdefault(name, name)
        for p in rec.get("p", "").split():
            provides.setdefault(re.split(r"[<>=~]", p)[0], name)
    have, todo, order = set(), list(roots), []
    while todo:
        want = todo.pop(0)
        name = provides.get(want)
        if name is None or name in have:
            continue
        rec = idx.get(name)
        if rec is None:
            print("  ! missing", want)
            continue
        have.add(name)
        order.append(name)
        for d in parse_deps(rec.get("D", "")):
            if d not in have:
                todo.append(d)
    return order


def apk_path(name, rec):
    local = os.path.join(CACHE, "%s-%s.apk" % (rec["P"], rec["V"]))
    if not os.path.exists(local):
        url = "%s/%s/aarch64/%s-%s.apk" % (MIRROR, rec["_branch"], rec["P"], rec["V"])
        print("  download", os.path.basename(local))
        fetch(url, local)
    return local


def main():
    roots = sys.argv[1:] or ["python3", "py3-pip"]
    idx = load_index()
    print("index:", len(idx))
    order = resolve(idx, roots)
    print("packages:", len(order))

    out = tarfile.open(OUT, "w:gz", compresslevel=6)
    seen = set()

    def add_tar(tf, skip_dot=True):
        for m in tf.getmembers():
            name = m.name
            while name.startswith("./"):
                name = name[2:]
            if not name or name == ".":
                continue
            if skip_dot and os.path.basename(name).startswith(".") and name.count("/") == 0:
                continue
            if name in seen:
                continue
            seen.add(name)
            m2 = tarfile.TarInfo(name)
            m2.type = m.type
            m2.linkname = m.linkname
            m2.mode = m.mode
            m2.uid = m.uid
            m2.gid = m.gid
            m2.mtime = int(time.time())
            m2.uname = "root"
            m2.gname = "root"
            if m.isreg():
                data = tf.extractfile(m).read()
                m2.size = len(data)
                out.addfile(m2, io.BytesIO(data))
            else:
                m2.size = 0
                out.addfile(m2)

    print("base alpine ...")
    with tarfile.open(BASE, "r:gz") as tf:
        add_tar(tf)

    for n in order:
        rec = idx[n]
        p = apk_path(n, rec)
        print("  add", n, rec["V"])
        with tarfile.open(p, "r:gz") as tf:
            add_tar(tf)

    extra = {
        "etc/resolv.conf": "nameserver 223.5.5.5\nnameserver 119.29.29.29\n",
        "etc/apk/repositories": "https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.20/main\n"
                                "https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.20/community\n",
        "etc/profile": "export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n"
                       "export HOME=/root\nexport LANG=C.UTF-8\n",
    }
    for path, content in extra.items():
        if path in seen:
            continue
        data = content.encode("utf-8")
        m = tarfile.TarInfo(path)
        m.size = len(data)
        m.mode = 0o644
        m.mtime = int(time.time())
        out.addfile(m, io.BytesIO(data))

    out.close()
    print("rootfs ->", OUT, "%.1f MB" % (os.path.getsize(OUT) / 1048576.0))


if __name__ == "__main__":
    main()