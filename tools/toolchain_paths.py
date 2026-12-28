"""Portable Android toolchain discovery for the Android build scripts.

Resolution order is intentionally identical to the PC core/toolchains.js:
CODEAGENT_* / JAVA_HOME / ANDROID_HOME / ANDROID_SDK_ROOT / local.properties /
project-local folders. Nothing here assumes a drive letter or a fixed version.
"""
import os
import re


def _isfile(p):
    return bool(p) and os.path.isfile(p)


def _isdir(p):
    return bool(p) and os.path.isdir(p)


def _java_home(p):
    if not _isdir(p):
        return ""
    for name in ("java.exe", "java"):
        if _isfile(os.path.join(p, "bin", name)):
            return os.path.abspath(p)
    return ""


def find_jdk(root, env=None):
    env = env or os.environ
    candidates = [env.get("CODEAGENT_JDK"), env.get("JAVA_HOME")]
    for base in (os.path.join(root, "tools", "jdk"), os.path.join(root, "jdk"), os.path.join(root, ".jdk")):
        candidates.append(base)
        if _isdir(base):
            try:
                for name in sorted(os.listdir(base), reverse=True):
                    candidates.append(os.path.join(base, name))
            except OSError:
                pass
    for p in candidates:
        home = _java_home(p)
        if home:
            return home
    return ""


def _read_local_properties(root):
    path = os.path.join(root, "local.properties")
    try:
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                if line.strip().startswith("sdk.dir="):
                    value = line.split("=", 1)[1].strip()
                    return value.replace("\\:", ":").replace("\\\\", "\\")
    except OSError:
        pass
    return ""


def find_sdk(root, env=None):
    env = env or os.environ
    candidates = [
        env.get("CODEAGENT_SDK"),
        env.get("ANDROID_SDK_ROOT"),
        env.get("ANDROID_HOME"),
        _read_local_properties(root),
        os.path.join(root, "sdk"),
        os.path.join(root, "tools", "sdk"),
    ]
    for p in candidates:
        if _isdir(p):
            return os.path.abspath(p)
    return ""


def _version_key(name):
    parts = []
    for n in re.split(r"[.-]", name):
        parts.append((0, int(n)) if n.isdigit() else (1, n))
    return parts


def _versions(sdk, kind):
    base = os.path.join(sdk, kind)
    if not _isdir(base):
        return []
    out = []
    try:
        for name in os.listdir(base):
            p = os.path.join(base, name)
            if _isdir(p):
                out.append((name, p))
    except OSError:
        return []
    return sorted(out, key=lambda x: _version_key(x[0]), reverse=True)


def find_build_tools(sdk):
    for name, p in _versions(sdk, "build-tools"):
        if _isfile(os.path.join(p, "aapt2.exe")) or _isfile(os.path.join(p, "aapt2")):
            return p
    return ""


def find_platform(sdk, preferred=35):
    items = _versions(sdk, "platforms")
    for name, p in items:
        if name == "android-%d" % preferred and _isfile(os.path.join(p, "android.jar")):
            return p, preferred
    for name, p in items:
        m = re.search(r"android-(\d+)", name)
        if m and _isfile(os.path.join(p, "android.jar")):
            return p, int(m.group(1))
    return "", preferred


def find_ndk(sdk):
    for name, p in _versions(sdk, "ndk"):
        if _isdir(os.path.join(p, "toolchains")):
            return p
    return ""


def find_llvm_strip(ndk):
    if not ndk:
        return ""
    hosts = ["windows-x86_64", "linux-x86_64", "darwin-x86_64"]
    for host in hosts:
        for exe in ("llvm-strip.exe", "llvm-strip"):
            p = os.path.join(ndk, "toolchains", "llvm", "prebuilt", host, "bin", exe)
            if _isfile(p):
                return p
    return ""


def find_exe(base, names):
    for name in names:
        p = os.path.join(base, name)
        if _isfile(p):
            return p
    return ""
