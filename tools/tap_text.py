import re, sys, subprocess

ADB = r"D:\codeagent\sdk\platform-tools\adb.exe"
OUT = r"D:\codeagent\build\u.xml"


def dump():
    subprocess.run([ADB, "shell", "uiautomator", "dump", "/sdcard/u.xml"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run([ADB, "pull", "/sdcard/u.xml", OUT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    import io
    return io.open(OUT, encoding="utf-8").read()


def nodes(xml):
    for m in re.finditer(r'text="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
        yield m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(4)), int(m.group(5))


def tap(target, nth=0):
    xml = dump()
    hits = [n for n in nodes(xml) if n[0].strip() == target]
    if not hits:
        hits = [n for n in nodes(xml) if target in n[0]]
    if not hits:
        print("NOTFOUND", target)
        return 1
    t, x1, y1, x2, y2 = hits[min(nth, len(hits) - 1)]
    cx, cy = (x1 + x2) // 2, (y1 + y2) // 2
    subprocess.run([ADB, "shell", "input", "tap", str(cx), str(cy)])
    print("TAPPED", t, cx, cy)
    return 0


if __name__ == "__main__":
    sys.exit(tap(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 0))
