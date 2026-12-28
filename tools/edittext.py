import re, sys, io
p = sys.argv[1]
d = io.open(p, encoding="utf-8").read()
for m in re.finditer(r'<node[^>]*class="android.widget.EditText"[^>]*/>', d):
    s = m.group(0)
    t = re.search(r'text="([^"]*)"', s).group(1)
    b = re.search(r'bounds="([^"]*)"', s).group(1)
    print(repr(t), b, "len=", len(t))
    print("TAIL:", repr(t[-12:]))
