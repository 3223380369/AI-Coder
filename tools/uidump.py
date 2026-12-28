import re, io, sys, subprocess, os

ADB = r"D:\codeagent\sdk\platform-tools\adb.exe"
OUT = r"D:\codeagent\build\u.xml"


def dump(remote="/sdcard/u.xml"):
    subprocess.run([ADB, "shell", "uiautomator", "dump", remote], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run([ADB, "pull", remote, OUT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return io.open(OUT, encoding="utf-8").read()


def lines(xml):
    for m in re.finditer(r'text="([^"]*)"[^>]*?bounds="(\[[^"]+\])"', xml):
        t = m.group(1).strip()
        if t:
            yield t, m.group(2)


if __name__ == "__main__":
    xml = dump()
    for t, b in lines(xml):
        print(t, "|", b)
