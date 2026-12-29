import re,os,glob
base=r"D:\codeagent\proj\java\com\codeagent\local"
def strlits(path):
    s=open(path,encoding="utf-8").read()
    # 去掉注释
    s=re.sub(r"/\*.*?\*/","",s,flags=re.S)
    s=re.sub(r"//[^\n]*","",s)
    lits=re.findall(r'"((?:[^"\\]|\\.)*)"',s)
    return sum(len(x) for x in lits), len(lits)
p=os.path.join(base,"Prompt.java")
print("Prompt.java 字面量总字符:", strlits(p))
tot=0
for f in sorted(glob.glob(os.path.join(base,"tool","Tool*.java"))):
    t=open(f,encoding="utf-8").read()
    m=re.search(r"public String help\(\)\s*\{(.*?)\n    \}", t, re.S)
    if m:
        lits=re.findall(r'"((?:[^"\\]|\\.)*)"', m.group(1))
        n=sum(len(x) for x in lits)
        tot+=n
        print(f"{os.path.basename(f):22s} help={n:5d}")
print("全部工具 help 合计:", tot)
