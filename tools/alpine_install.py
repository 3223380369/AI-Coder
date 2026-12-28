import io, os, re, sys, json, gzip, tarfile, urllib.request, urllib.error

MIRROR = "https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.20"
ROOTFS = r"D:\codeagent\dl\rootfs_build"
CACHE = r"D:\codeagent\dl\apk_cache"
BRANCHES = ["main", "community"]

os.makedirs(ROOTFS, exist_ok=True)
os.makedirs(CACHE, exist_ok=True)


def fetch(url, dest=None):
    req = urllib.request.Request(url, headers={"User-Agent": "apk-fetch/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    if dest:
        open(dest, "wb").write(data)
    return data


def load_index():
    idx = {}
    for br in BRANCHES:
        url = "%s/%s/aarch64/APKINDEX.tar.gz" % (MIRROR, br)
        raw = fetch(url)
        tf = tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz")
        for m in tf.getmembers():
            if m.name == "APKINDEX":
                text = tf.extractfile(m).read().decode("utf-8", "ignore")
        for blk in text.split("\n\n"):
            if not blk.strip():
                continue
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
        if tok.startswith("so:"):
            out.append(tok.split("=")[0])
            continue
        name = re.split(r"[<>=~]", tok)[0]
        if name and not name.startswith("so:"):
            out.append(name)
    return out


def resolve(idx, roots):
    have, todo, order = set(), list(roots), []
    provides = {}
    for name, rec in idx.items():
        provides.setdefault(name, name)
        for p in rec.get("p", "").split():
            provides.setdefault(re.split(r"[<>=~]", p)[0], name)
    while todo:
        want = todo.pop(0)
        name = provides.get(want)
        if name is None or name in have:
            continue
        rec = idx.get(name)
        if rec is None:
            print("  ! missing package", want)
            continue
        have.add(name)
        order.append(name)
        for d in parse_deps(rec.get("D", "")):
            if d not in have:
                todo.append(d)
    return order


def install(idx, name):
    rec = idx[name]
    fn = "%s-%s.apk" % (rec["P"], rec["V"])
    url = "%s/%s/aarch64/%s" % (MIRROR, rec["_branch"], fn)
    local = os.path.join(CACHE, os.path.basename(fn))
    if not os.path.exists(local):
        print("  download", fn)
        fetch(url, local)
    with tarfile.open(local, "r:gz") as tf:
        members = tf.getmembers()
        for m in members:
            base = os.path.basename(m.name)
            if base.startswith(".") and m.name.count("/") == 0:
                continue
            if m.name.startswith("."):
                continue
            try:
                tf.extract(m, ROOTFS, filter="data")
            except TypeError:
                tf.extract(m, ROOTFS)
    print("  installed", name, "(%s)" % rec.get("V", "?"))


def main():
    roots = sys.argv[1:] or ["python3"]
    print("loading indexes...")
    idx = load_index()
    print("index size:", len(idx))
    order = resolve(idx, roots)
    print("resolved:", len(order), "packages")
    for n in order:
        install(idx, n)
    print("done ->", ROOTFS)


if __name__ == "__main__":
    main()