import os, sys, shutil, subprocess, zipfile

ROOT = os.environ.get("CODEAGENT_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL_JDK = os.path.join(ROOT, "tools", "jdk", "jdk-17.0.21.1+2")
JDK = LOCAL_JDK if os.path.isdir(LOCAL_JDK) else (os.environ.get("JAVA_HOME") or "")
SDK = os.environ.get("ANDROID_SDK_ROOT") or os.path.join(ROOT, "sdk")
BUILD = os.path.join(ROOT, "build")
OUT = os.path.join(BUILD, "out")
BASE = os.path.join(OUT, "base.apk")
UNSIGNED = os.path.join(OUT, "unsigned.apk")
ALIGNED = os.path.join(OUT, "aligned.apk")
FINAL = os.path.join(OUT, "AI-Coder-debug.apk")
DEX = os.path.join(BUILD, "out", "dex", "classes.dex")
SO = os.path.join(BUILD, "native", "libllamajni.so")
SO_ASR = os.path.join(BUILD, "audio", "libwhisperjni.so")
BT = os.path.join(SDK, "build-tools", "35.0.0")
KS = os.environ.get("CODEAGENT_KEYSTORE") or os.path.join(ROOT, "debug.keystore")

if not os.path.exists(DEX):
    sys.exit("missing classes.dex")
if not os.path.exists(SO):
    sys.exit("missing libllamajni.so")

# 0) 自动 strip：调试产物带全部符号，83MB 直接塞进 APK 会让安装包爆到 90MB+。
#    优先用 NDK 自带 llvm-strip，strip 后约 9MB；找不到就退回未 strip 版本并告警。
STRIPPED = os.path.join(BUILD, "native", "libllamajni_stripped.so")
LLVM_STRIP = os.path.join(ROOT, "sdk", "ndk", "27.2.12479018",
                          "toolchains", "llvm", "prebuilt", "windows-x86_64", "bin", "llvm-strip.exe")
if os.path.exists(LLVM_STRIP):
    subprocess.run([LLVM_STRIP, "--strip-unneeded", "-o", STRIPPED, SO], check=True)
    SO_TO_PACK = STRIPPED
    print("strip:", os.path.getsize(SO), "->", os.path.getsize(STRIPPED))
    # 语音库同样 strip（whisper 带调试信息也有 16MB+）
    if os.path.exists(SO_ASR):
        ASR_STRIPPED = os.path.join(BUILD, "audio", "libwhisperjni_stripped.so")
        subprocess.run([LLVM_STRIP, "--strip-unneeded", "-o", ASR_STRIPPED, SO_ASR], check=True)
        SO_ASR_TO_PACK = ASR_STRIPPED
        print("strip asr:", os.path.getsize(SO_ASR), "->", os.path.getsize(ASR_STRIPPED))
    else:
        SO_ASR_TO_PACK = None
        print("WARN: 没有 libwhisperjni.so，语音转写会用不了")
else:
    SO_TO_PACK = SO
    SO_ASR_TO_PACK = SO_ASR if os.path.exists(SO_ASR) else None
    print("WARN: llvm-strip 未找到，用未 strip 的 so（APK 会很大）")

# 1) 把 dex 与 so 塞进 aapt2 产出的 apk
with zipfile.ZipFile(BASE, "r") as zin, zipfile.ZipFile(UNSIGNED, "w", zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if item.filename in ("classes.dex",) or item.filename.startswith("lib/"):
            continue
        zout.writestr(item, zin.read(item.filename))
    zout.write(DEX, "classes.dex")
    # .so 必须「不压缩」存放，zipalign -P 16 才能把它们按 16KB 页对齐；压缩过的条目无法对齐，
    # Android 15+/16KB 页设备会直接报「应用不符合 16KB 对齐要求」。
    zout.write(SO_TO_PACK, "lib/arm64-v8a/libllamajni.so", compress_type=zipfile.ZIP_STORED)
    if SO_ASR_TO_PACK:
        zout.write(SO_ASR_TO_PACK, "lib/arm64-v8a/libwhisperjni.so", compress_type=zipfile.ZIP_STORED)
    extra = os.path.join(ROOT, "assets", "libs")
    if os.path.isdir(extra):
        for f in sorted(os.listdir(extra)):
            if f.endswith(".so"):
                zout.write(os.path.join(extra, f), "lib/arm64-v8a/" + f, compress_type=zipfile.ZIP_STORED)
                print("add lib:", f)

# 2) zipalign
for p in (ALIGNED, FINAL):
    if os.path.exists(p):
        os.remove(p)
r = subprocess.run([os.path.join(BT, "zipalign.exe"), "-P", "16", "-f", "4", UNSIGNED, ALIGNED],
                   capture_output=True, text=True)
if r.returncode != 0:
    sys.exit("zipalign failed: " + r.stdout + r.stderr)

# 3) 签名
if not os.path.exists(KS):
    r = subprocess.run([os.path.join(JDK, "bin", "keytool.exe"), "-genkeypair",
                        "-keystore", KS, "-alias", "androiddebugkey",
                        "-storepass", "android", "-keypass", "android",
                        "-keyalg", "RSA", "-keysize", "2048", "-validity", "10000",
                        "-dname", "CN=AI Coder Debug,O=Local,C=CN"],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("keytool failed: " + r.stdout + r.stderr)

r = subprocess.run([os.path.join(BT, "apksigner.bat"), "sign",
                    "--ks", KS, "--ks-pass", "pass:android",
                    "--key-pass", "pass:android",
                    "--ks-key-alias", "androiddebugkey",
                    "--out", FINAL, ALIGNED],
                   capture_output=True, text=True)
if r.returncode != 0:
    sys.exit("apksigner failed: " + r.stdout + r.stderr)

r = subprocess.run([os.path.join(BT, "apksigner.bat"), "verify", "--print-certs", FINAL],
                   capture_output=True, text=True)
print(r.stdout.strip()[:600])
print("APK:", FINAL, "%.1f MB" % (os.path.getsize(FINAL) / 1048576.0))