import os, sys, shutil, subprocess, zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from toolchain_paths import find_jdk, find_sdk, find_build_tools, find_ndk, find_llvm_strip, find_exe

ROOT = os.environ.get("CODEAGENT_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JDK = find_jdk(ROOT)
SDK = find_sdk(ROOT)
BT = find_build_tools(SDK)
if not JDK:
    sys.exit("找不到 JDK：请设置 JAVA_HOME / CODEAGENT_JDK")
if not BT:
    sys.exit("找不到 Android build-tools：" + (SDK or "SDK 未找到"))
BUILD = os.path.join(ROOT, "build")
OUT = os.path.join(BUILD, "out")
# 架构选择：
#   CODEAGENT_ABI  = 打单一 ABI（默认 arm64-v8a，手机用）
#   CODEAGENT_ABIS = 逗号分隔多个 ABI，打「胖包」：包里同时放 lib/arm64-v8a 和 lib/x86_64，
#                    安装时 PackageManager 只解压与本机 ABI 匹配的那一套（extractNativeLibs=true），
#                    arm64 手机自动拿 arm64 库、x86_64 模拟器自动拿 x86_64 库，代码不用感知。
def _abi_suf(a):
    return "" if a == "arm64-v8a" else ("-x64" if a == "x86_64" else "-" + a)


_multi = (os.environ.get("CODEAGENT_ABIS") or "").strip()
ABIS = [a.strip() for a in _multi.split(",") if a.strip()] if _multi else [os.environ.get("CODEAGENT_ABI") or "arm64-v8a"]
ABI = ABIS[0]
ABI_SUF = _abi_suf(ABI)
BASE = os.path.join(OUT, "base.apk")
UNSIGNED = os.path.join(OUT, "unsigned.apk")
ALIGNED = os.path.join(OUT, "aligned.apk")
if len(ABIS) > 1:
    FINAL = os.path.join(OUT, "AI-Coder-multi-debug.apk")
elif ABI == "arm64-v8a":
    FINAL = os.path.join(OUT, "AI-Coder-debug.apk")
else:
    FINAL = os.path.join(OUT, "AI-Coder-" + ABI + "-debug.apk")
DEX = os.path.join(BUILD, "out", "dex", "classes.dex")
SO = os.path.join(BUILD, "native" + ABI_SUF, "libllamajni.so")
SO_ASR = os.path.join(BUILD, "audio" + ABI_SUF, "libwhisperjni.so")
KS = os.environ.get("CODEAGENT_KEYSTORE") or os.path.join(ROOT, "debug.keystore")
ZIPALIGN = find_exe(BT, ["zipalign.exe", "zipalign"])
APKSIGNER = find_exe(BT, ["apksigner.bat", "apksigner"])
KEYTOOL = find_exe(os.path.join(JDK, "bin"), ["keytool.exe", "keytool"])
if not ZIPALIGN or not APKSIGNER:
    sys.exit("build-tools 缺少 zipalign / apksigner：" + BT)

if not os.path.exists(DEX):
    sys.exit("missing classes.dex")
for _a in ABIS:
    _p = os.path.join(BUILD, "native" + _abi_suf(_a), "libllamajni.so")
    if not os.path.exists(_p):
        sys.exit("missing libllamajni.so for " + _a + "：" + _p)

# 0) 自动 strip：调试产物带全部符号，83MB 直接塞进 APK 会让安装包爆到 90MB+。
#    优先用 NDK 自带 llvm-strip，strip 后约 9MB；找不到就退回未 strip 版本并告警。
#    每个 ABI 各 strip 一份，结果记进 PACK[abi] = (libllamajni, libwhisperjni 或 None)。
NDK = find_ndk(SDK)
LLVM_STRIP = find_llvm_strip(NDK)
if not LLVM_STRIP:
    for tc in ("llvm-strip.exe", "llvm-strip"):
        p = shutil.which(tc)
        if p:
            LLVM_STRIP = p
            break

PACK = {}
for _a in ABIS:
    _sfx = _abi_suf(_a)
    _so = os.path.join(BUILD, "native" + _sfx, "libllamajni.so")
    _asr = os.path.join(BUILD, "audio" + _sfx, "libwhisperjni.so")
    _so_pack = _so
    _asr_pack = _asr if os.path.exists(_asr) else None
    if LLVM_STRIP:
        _so_stripped = os.path.join(BUILD, "native" + _sfx, "libllamajni_stripped.so")
        subprocess.run([LLVM_STRIP, "--strip-unneeded", "-o", _so_stripped, _so], check=True)
        _so_pack = _so_stripped
        print("strip[" + _a + "]:", os.path.getsize(_so), "->", os.path.getsize(_so_stripped))
        # 语音库同样 strip（whisper 带调试信息也有 16MB+）
        if _asr_pack:
            _asr_stripped = os.path.join(BUILD, "audio" + _sfx, "libwhisperjni_stripped.so")
            subprocess.run([LLVM_STRIP, "--strip-unneeded", "-o", _asr_stripped, _asr], check=True)
            _asr_pack = _asr_stripped
            print("strip asr[" + _a + "]:", os.path.getsize(_asr), "->", os.path.getsize(_asr_stripped))
        else:
            print("WARN: " + _a + " 没有 libwhisperjni.so，这个架构上没有语音转写")
    else:
        print("WARN: llvm-strip 未找到，用未 strip 的 so（APK 会很大）")
    PACK[_a] = (_so_pack, _asr_pack)
SO_TO_PACK, SO_ASR_TO_PACK = PACK[ABI]

# 1) 把 dex 与 so 塞进 aapt2 产出的 apk
with zipfile.ZipFile(BASE, "r") as zin, zipfile.ZipFile(UNSIGNED, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if item.filename in ("classes.dex",) or item.filename.startswith("lib/"):
            continue
        zout.writestr(item, zin.read(item.filename))
    # 只装 classes.dex 的话，一旦代码量超过单 dex 上限（产生 classes2.dex/classes3.dex），
    # 打包会“成功”但运行必崩 NoClassDefFoundError。这里把 dex 目录里的所有 classes*.dex 都装进去。
    dex_dir = os.path.dirname(DEX)
    extra_dex = sorted(
        os.path.join(dex_dir, n) for n in os.listdir(dex_dir)
        if n.startswith("classes") and n.endswith(".dex") and n != "classes.dex"
    ) if os.path.isdir(dex_dir) else []
    zout.write(DEX, "classes.dex")
    for p in extra_dex:
        zout.write(p, os.path.basename(p))
        print("packed " + os.path.basename(p))
    # .so 必须「不压缩」存放，zipalign -P 16 才能把它们按 16KB 页对齐；压缩过的条目无法对齐，
    # Android 15+/16KB 页设备会直接报「应用不符合 16KB 对齐要求」。
    # 每个 ABI 各写一份到自己的 lib/<abi>/ 目录：安装时 PackageManager 只取与本机 ABI 匹配的那套。
    for _a in ABIS:
        _so_pack, _asr_pack = PACK[_a]
        zout.write(_so_pack, "lib/" + _a + "/libllamajni.so", compress_type=zipfile.ZIP_STORED)
        if _asr_pack:
            zout.write(_asr_pack, "lib/" + _a + "/libwhisperjni.so", compress_type=zipfile.ZIP_STORED)
        # proot / talloc / shmem 这些「当可执行文件用」的 so 也必须按 ABI 分目录：
        # 安装时 PackageManager 只解压与本机 ABI 匹配的那套，绝不能混放，否则一执行就崩。
        # 约定：assets/libs/<abi>/*.so 是该架构专属；assets/libs/*.so（不带子目录）是老布局，归 arm64。
        _extra_dirs = [os.path.join(ROOT, "assets", "libs", _a)]
        if _a == "arm64-v8a":
            _extra_dirs.append(os.path.join(ROOT, "assets", "libs"))
        _seen = set()
        for extra in _extra_dirs:
            if not os.path.isdir(extra):
                continue
            for f in sorted(os.listdir(extra)):
                if not f.endswith(".so") or f in _seen:
                    continue
                _seen.add(f)
                zout.write(os.path.join(extra, f), "lib/" + _a + "/" + f, compress_type=zipfile.ZIP_STORED)
                print("add lib[" + _a + "]:", f)

# 2) zipalign
for p in (ALIGNED, FINAL):
    if os.path.exists(p):
        os.remove(p)
r = subprocess.run([ZIPALIGN, "-P", "16", "-f", "4", UNSIGNED, ALIGNED],
                   capture_output=True, text=True)
if r.returncode != 0:
    sys.exit("zipalign failed: " + r.stdout + r.stderr)

# 3) 签名
# 别名/密码不再写死：用环境变量覆盖，默认仍是调试用的一组，方便本机构建。
# 正式发布用法：
#   CODEAGENT_KEYSTORE=D:\keys\release.jks
#   CODEAGENT_KS_ALIAS=release  CODEAGENT_KS_PASS=xxx  CODEAGENT_KEY_PASS=xxx
ALIAS = os.environ.get("CODEAGENT_KS_ALIAS") or ("androiddebugkey" if KS.endswith("debug.keystore") else "")
KS_PASS = os.environ.get("CODEAGENT_KS_PASS") or "android"
KEY_PASS = os.environ.get("CODEAGENT_KEY_PASS") or KS_PASS
if not ALIAS:
    sys.exit("用了自定义 keystore 但没给 CODEAGENT_KS_ALIAS（别名），拒绝用默认 androiddebugkey 去猜")

if not os.path.exists(KS):
    r = subprocess.run([KEYTOOL, "-genkeypair",
                        "-keystore", KS, "-alias", ALIAS,
                        "-storepass", KS_PASS, "-keypass", KEY_PASS,
                        "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
                        "-dname", "CN=AI Coder Debug,O=Local,C=CN"],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("keytool failed: " + r.stdout + r.stderr)

r = subprocess.run([APKSIGNER, "sign",
                    "--ks", KS, "--ks-pass", "pass:" + KS_PASS,
                    "--key-pass", "pass:" + KEY_PASS,
                    "--ks-key-alias", ALIAS,
                    "--out", FINAL, ALIGNED],
                   capture_output=True, text=True)
if r.returncode != 0:
    sys.exit("apksigner failed: " + r.stdout + r.stderr)

# 验签必须真看返回码：以前只打印 stdout，验签失败也照样说“打好了”
r = subprocess.run([APKSIGNER, "verify", "--print-certs", FINAL],
                   capture_output=True, text=True)
if r.returncode != 0:
    sys.exit("apksigner verify 失败（签名无效）：" + r.stdout + r.stderr)
print(r.stdout.strip()[:600])
print("APK:", FINAL, "%.1f MB" % (os.path.getsize(FINAL) / 1048576.0))