import os, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from toolchain_paths import find_jdk, find_sdk, find_build_tools, find_platform, find_exe

ROOT = os.environ.get("CODEAGENT_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JDK = find_jdk(ROOT)
SDK = find_sdk(ROOT)
BT = find_build_tools(SDK)
PLATFORM, API = find_platform(SDK, 35)
if not JDK:
    sys.exit("找不到 JDK：请设置 JAVA_HOME / CODEAGENT_JDK，或在 tools/jdk 放任意 JDK 17+")
if not SDK:
    sys.exit("找不到 Android SDK：请设置 ANDROID_HOME / ANDROID_SDK_ROOT / CODEAGENT_SDK，或在 sdk/ 放 SDK")
if not BT:
    sys.exit("找不到 Android build-tools（需要 aapt2）：" + SDK)
AJ = os.path.join(PLATFORM, "android.jar")
JAVAC = find_exe(os.path.join(JDK, "bin"), ["javac.exe", "javac"])
JAVA = find_exe(os.path.join(JDK, "bin"), ["java.exe", "java"])
AAPT2 = find_exe(BT, ["aapt2.exe", "aapt2"])
D8 = find_exe(BT, ["d8.bat", "d8"])
JAR = find_exe(os.path.join(JDK, "bin"), ["jar.exe", "jar"])
PROJ = os.path.join(ROOT, "proj")
OUT = os.path.join(ROOT, "build", "out")
GEN = os.path.join(ROOT, "build", "gen")
CLS = os.path.join(ROOT, "build", "classes")
RHINO = os.path.join(ROOT, "tools", "rhino.jar")
KS = os.environ.get("CODEAGENT_KEYSTORE") or os.path.join(ROOT, "debug.keystore")

env = dict(os.environ)
env["JAVA_HOME"] = JDK

def run(cmd, cwd=None):
    print(">>", " ".join(cmd))
    p = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if p.stdout.strip(): print(p.stdout[-4000:])
    if p.stderr.strip(): print(p.stderr[-4000:])
    if p.returncode != 0:
        print("FAILED", p.returncode)
        sys.exit(1)

# 1. res
run([AAPT2, "compile", "--dir", "res", "-o", os.path.join(ROOT, r"build\res.zip")], cwd=PROJ)

# 2. link
run([AAPT2, "link", "-o", os.path.join(OUT, "base.apk"),
     "-I", AJ, "--manifest", os.path.join(PROJ, "AndroidManifest.xml"),
     "-R", os.path.join(ROOT, r"build\res.zip"),
     "-A", os.path.join(PROJ, "assets"),
     "--java", GEN,
     "--min-sdk-version", "24", "--target-sdk-version", str(API),
     "--auto-add-overlay"])

# 3. javac
srcs = []
for dp, dn, fn in os.walk(os.path.join(PROJ, "java")):
    for f in fn:
        if f.endswith(".java"):
            srcs.append(os.path.join(dp, f))
for dp, dn, fn in os.walk(GEN):
    for f in fn:
        if f.endswith(".java"):
            srcs.append(os.path.join(dp, f))
import shutil
if os.path.isdir(CLS):
    shutil.rmtree(CLS, ignore_errors=True)
os.makedirs(CLS, exist_ok=True)
# 以前这里是 -nowarn：100 条告警（含 cast/unchecked/rawtypes/serial 这类真隐患）全被吃掉，构建永远是"干净"的。
# 改成只屏蔽 deprecation（94 条：WebView/TTS/Notification 旧 API，短期内不换）和 -options（-source 8 的固定提示），
# 其它类别照实打出来，构建日志里能看见。不加 -Werror：告警不阻断出包，但必须可见。
run([JAVAC, "-encoding", "UTF-8", "-source", "8", "-target", "8",
     "-Xlint:all,-deprecation,-options", "-Xmaxwarns", "50",
     "-bootclasspath", AJ, "-classpath", AJ + ";" + RHINO,
     "-d", CLS] + srcs)

# 4. d8
jar = os.path.join(ROOT, r"build\classes.jar")
if os.path.exists(jar):
    os.remove(jar)
run([JAR, "cf", jar, "-C", CLS, "."])
run([D8, "--release", "--min-api", "24", "--lib", AJ, "--output", os.path.join(OUT, "dex"),
     RHINO, jar])






