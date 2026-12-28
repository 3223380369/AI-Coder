import re, sys, io
p = sys.argv[1]
try:
    d = io.open(p, encoding="utf-8").read()
except Exception as e:
    print("READ-FAIL", e); sys.exit(0)
for m in re.finditer(r'<node[^>]*text="发送"[^>]*/>', d):
    s = m.group(0)
    b = re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', s)
    if b:
        x1, y1, x2, y2 = map(int, b.groups())
        print("OK", (x1 + x2) // 2, (y1 + y2) // 2)
        sys.exit(0)
print("NOT-FOUND")
