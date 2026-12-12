import os, subprocess, sys

ROOT = os.environ.get("CODEAGENT_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL_JDK = os.path.join(ROOT, "tools", "jdk", "jdk-17.0.21.1+2")
JDK = LOCAL_JDK if os.path.isdir(LOCAL_JDK) else (os.environ.get("JAVA_HOME") or "")
SDK = os.environ.get("ANDROID_SDK_ROOT") or os.path.join(ROOT, "sdk")
AJ = os.path.join(SDK, "platforms", "android-35", "android.jar")
BT = os.path.join(SDK, "build-tools", "35.0.0")
JAVAC = os.path.join(JDK, "bin", "javac.exe")
JAVA = os.path.join(JDK, "bin", "java.exe")
AAPT2 = os.path.join(BT, "aapt2.exe")
D8 = os.path.join(BT, "d8.bat")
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
     "--min-sdk-version", "24", "--target-sdk-version", "35",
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
run([JAVAC, "-encoding", "UTF-8", "-source", "8", "-target", "8", "-nowarn",
     "-bootclasspath", AJ, "-classpath", AJ + ";" + RHINO,
     "-d", CLS] + srcs)

# 4. d8
jar = os.path.join(ROOT, r"build\classes.jar")
if os.path.exists(jar):
    os.remove(jar)
run([JDK + r"\bin\jar.exe", "cf", jar, "-C", CLS, "."])
run([D8, "--release", "--min-api", "24", "--lib", AJ, "--output", os.path.join(OUT, "dex"),
     RHINO, jar])






