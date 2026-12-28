import re, sys, io
p = sys.argv[1] if len(sys.argv) > 1 else r"D:\codeagent\shots\ui2.xml"
d = io.open(p, encoding="utf-8").read()
for m in re.finditer(r'class="android.widget.EditText"[^>]*text="([^"]*)"', d):
    print("EditText:", m.group(1))
for m in re.finditer(r'bounds="(\[\d+,\d+\]\[\d+,\d+\])"', d):
    pass
