# -*- coding: utf-8 -*-
# 精确统计 systemPrompt 三段固定成本：Prompt 字面量 + 核心工具 help + 其余工具目录
import re, os, glob

BASE = r"D:\codeagent\proj\java\com\codeagent\local"


def literals(src):
    """取出源文件里所有 Java 字符串字面量（只算 "..." 部分，含转义还原）"""
    total = 0
    for m in re.finditer(r'"((?:[^"\\]|\\.)*)"', src):
        t = m.group(1)
        t = t.replace('\\n', '\n').replace('\\"', '"').replace('\\\\', '\\')
        total += len(t)
    return total


# 1) Prompt.java：只统计 systemPrompt 方法体内
ps = open(os.path.join(BASE, "Prompt.java"), encoding="utf-8").read()
i = ps.find("public static String systemPrompt")
if i < 0:
    i = ps.find("static String systemPrompt")
j = ps.find("\n    }", i)
prompt_len = literals(ps[i:j])
print("Prompt.systemPrompt 字面量 =", prompt_len)

# 2) 各工具 help
helps = {}
order = []
for f in glob.glob(os.path.join(BASE, "tool", "Tool*.java")):
    s = open(f, encoding="utf-8").read()
    k = s.find("public String help()")
    if k < 0:
        continue
    e = s.find("\n    }", k)
    nm = re.search(r'return "([A-Z]+)"', s)
    if not nm:
        continue
    helps[nm.group(1)] = literals(s[k:e])

# 3) 注册顺序（按 Tools.java static 块）
ts = open(os.path.join(BASE, "tool", "Tools.java"), encoding="utf-8").read()
reg = re.findall(r'add\(new Tool(\w+)\(\)\)', ts)
print("注册顺序:", reg)

CORE = ["EDIT", "EDITALL", "FIND", "GREP", "STAT", "MOVE", "DEL", "DOC", "TOOLS"]
core_len = sum(helps.get(k, 0) for k in CORE) + len(CORE)  # 每个后面跟 \n
print("核心 help 合计 =", core_len, {k: helps.get(k, 0) for k in CORE})

# 4) 模拟 indexRest
brief = {
    "RENDER": "<<RENDER: 网址>> 渲染取正文/截图",
    "IMGEDIT": "<<IMGEDIT: 文件名 | 操作>> 改图",
    "SAY": "<<SAY: 文字>> 转语音存文件",
    "SUBAGENT": "<<SUBAGENT: 角色 | 任务>> 派小模型",
    "WEB": "<<WEB: 指令>> 浏览器翻页点链接",
    "KB": "<<KB: 检索词>> 查本地知识库",
    "MEM": "<<MEM: 关键词>> 查长期记忆",
    "TOOLS": "<<TOOLS: 名字>> 取完整写法",
}
parts = []
for n in helps:
    if n in CORE:
        continue
    b = brief.get(n, "")
    parts.append(n + ("(" + b + ")" if b else ""))
rest = "其余工具（照括号里格式发，细节发 <<TOOLS: 名字>> 看）：" + " · ".join(parts) + "。\n"
print("目录行长度 =", len(rest))
print("  内容:", rest)

total = prompt_len + core_len + len(rest)
print()
print("=== 固定头合计 =", total, "字符 ===")
print("  之前(0.5.37) = 1105 + 691 + 70 =", 1105 + 691 + 70)
