import re,glob,os
d=r"D:\codeagent\proj\java\com\codeagent\local\tool"
def lit(s):
    # 抓 help() 体内的字符串字面量，拼接长度
    total=0
    for m in re.finditer(r'"((?:[^"\\]|\\.)*)"', s):
        t=m.group(1)
        t=t.replace('\\n','\n').replace('\\"','"').replace('\\\\','\\')
        total+=len(t)
    return total
res={}
for f in glob.glob(os.path.join(d,"Tool*.java")):
    s=open(f,encoding="utf-8").read()
    i=s.find("public String help()")
    if i<0: continue
    j=s.find("\n    }",i)
    body=s[i:j]
    name=re.search(r'return "([A-Z]+)"',s)
    nm=name.group(1) if name else os.path.basename(f)
    res[nm]=lit(body)
core=["EDIT","EDITALL","FIND","GREP","STAT","MOVE","DEL","DOC","TOOLS"]
rest=[k for k in res if k not in core]
print("核心:",core)
print("  合计",sum(res.get(k,0) for k in core))
for k in core: print("   ",k,res.get(k,0))
print("目录:",rest)
print("  合计",sum(res.get(k,0) for k in rest))
for k in rest: print("   ",k,res.get(k,0))
