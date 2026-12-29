import re, pathlib
src = pathlib.Path(r"D:\codeagent\proj\java\com\codeagent\local\TextKit.java").read_text(encoding="utf-8")
# drop methods that depend on Research, keep everything else identical
for name in ["pruneWeak", "dedupePool"]:
    i = src.find("public static int " + name)
    if i < 0: continue
    j = src.find("{", i)
    d = 0
    k = j
    while k < len(src):
        if src[k] == "{": d += 1
        elif src[k] == "}":
            d -= 1
            if d == 0: break
        k += 1
    src = src[:i] + src[k+1:]
src = src.replace("List<Research.Ev>", "java.util.List<Object>")
out = pathlib.Path(r"D:\codeagent\build\tk\src\com\codeagent\local\TextKit.java")
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(src, encoding="utf-8")
print("ok")
