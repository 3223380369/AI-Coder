import os
import re
from collections import defaultdict

root = r'D:\codeagent\proj'
jdir = os.path.join(root, 'java', 'com', 'codeagent', 'local')
files = {}
for n in os.listdir(jdir):
    if n.endswith('.java'):
        files[n] = open(os.path.join(jdir, n), encoding='utf-8').read()

# ---- 1. 常量键（Prefs.K_XXX）与实际字符串键
consts = {}
for m in re.finditer(r'public static final String (K_[A-Z0-9_]+) = "([^"]+)"', files['Prefs.java']):
    consts[m.group(1)] = m.group(2)

reads = defaultdict(set)
writes = defaultdict(set)
for name, src in files.items():
    for m in re.finditer(r'(\w+)\.(str|i|f|b)\(\s*(Prefs\.(K_[A-Z0-9_]+)|"([^"]+)")', src):
        key = consts.get(m.group(4), m.group(5)) if m.group(4) else m.group(5)
        reads[key].add(name)
    for m in re.finditer(r'(\w+)\.(setStr|setI|setF|setB)\(\s*(Prefs\.(K_[A-Z0-9_]+)|"([^"]+)")', src):
        key = consts.get(m.group(4), m.group(5)) if m.group(4) else m.group(5)
        writes[key].add(name)

print('== 只写不读（设置了没人用） ==')
for k in sorted(writes):
    if k not in reads:
        print(' ', k, '<-', sorted(writes[k]))
print('== 只读不写（全靠默认值，正常） ==')
for k in sorted(reads):
    if k not in writes:
        print(' ', k, '<-', sorted(reads[k]))

# ---- 2. SettingsView.Host 接口 vs MainActivity 实现
host = files['SettingsView.java']
methods = re.findall(r'(?:void|String) (\w+)\(([^)]*)\);', host.split('interface Host {')[1].split('}')[0])
missing = []
for rtype, ptype in re.findall(r'(void|String)\s+(\w+)\(\)', host.split('interface Host {')[1].split('}')[0]):
    pass
iface = host.split('interface Host {')[1].split('\n    }')[0]
names = re.findall(r'\b(?:void|String)\s+(\w+)\s*\(', iface)
ma = files['MainActivity.java']
for n in names:
    if not re.search(r'public\s+(?:void|String)\s+' + n + r'\s*\(', ma):
        missing.append(n)
print('== Host 未实现 ==', missing if missing else '无')

# ---- 3. 设置页索引一致性
pages_def = re.findall(r'pages\[(\d)\] = wrapPage', host)
titles = re.findall(r'"(设置|模型与推理|联网研究|音频与附件|运行环境|日志与自检|数据与清理|关于|知识库)"', host)
opens = sorted(set(int(x) for x in re.findall(r'open\((\d+)\)', host)))
print('== 设置页：已建', pages_def, '索引 open()', opens, 'PAGE_TITLES', len(titles))

# ---- 4. JNI 声明 vs C++ 实现
eng = files['LlmEngine.java']
decl = re.findall(r'(?:private |static )*native [\w\[\]]+ (n\w+)\(', eng)
cpp = open(os.path.join(root, 'jni', 'llama_jni.cpp'), encoding='utf-8', errors='ignore').read()
impl = set(re.findall(r'Java_com_codeagent_local_LlmEngine_(\w+)', cpp))
print('== JNI 声明未实现 ==', [d for d in decl if d not in impl] or '无')
print('== JNI 实现未声明 ==', [i for i in impl if i not in decl] or '无')

wh = files.get('WhisperEngine.java', '')
wdecl = re.findall(r'native [\w\[\]]+ (n\w+)\(', wh)
wcpp = open(os.path.join(root, 'jni_audio', 'whisper_jni.cpp'), encoding='utf-8', errors='ignore').read()
wimpl = set(re.findall(r'Java_com_codeagent_local_WhisperEngine_(\w+)', wcpp))
print('== whisper JNI 缺失 ==', [d for d in wdecl if d not in wimpl] or '无')
