import re, os, sys

hdr_dir = r"D:\codeagent\src\opencl-headers\OpenCL-Headers-main\CL"
names = set()
for fn in ("cl.h", "cl_ext.h", "cl_gl.h", "cl_egl.h", "cl_layer.h"):
    p = os.path.join(hdr_dir, fn)
    if not os.path.exists(p):
        continue
    src = open(p, encoding="utf-8", errors="ignore").read()
    # 去掉注释，避免注释里的示例函数名被当成真函数
    src = re.sub(r"/\*.*?\*/", " ", src, flags=re.S)
    src = re.sub(r"//[^\n]*", " ", src)
    # 形如: extern CL_API_ENTRY cl_int CL_API_CALL \n clSomeName(args) CL_API_SUFFIX...
    for m in re.finditer(r"\bcl[A-Z]\w*\s*\(", src):
        names.add(m.group(0)[:-1].strip())

skip = {"cl_khr", "cl_APPLE", "cl_arm"}
names = sorted(n for n in names if n.startswith("cl") and n[2:3].isupper())

out = ["/* 自动生成的 libOpenCL 链接桩：只用来让链接器闭嘴。",
       "   真实运行用的是设备 /vendor/lib64/libOpenCL.so，这个 .so 永远不进 APK。 */"]
for n in names:
    out.append("int %s(void) { return 0; }" % n)
open(r"D:\codeagent\src\opencl-stub\cl_stub.c", "w", encoding="utf-8").write("\n".join(out) + "\n")
print("generated", len(names), "symbols")
