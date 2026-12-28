import json, os, subprocess, sys

TRAJ = r"C:\Users\Administrator\AppData\Local\Doubao\User Data\Default\.doubao\agent_mode\workspace\.sessions\38459742095469314\agents\m_0cwrEXimv6k\system\trajectory.jsonl"
TARGET = r"D:\codeagent\proj\java\com\codeagent\local\SettingsView.java"

def read(p):
    with open(p, "r", encoding="utf-8") as f:
        return f.read()

def write(p, s):
    with open(p, "w", encoding="utf-8", newline="\n") as f:
        f.write(s)

ops = 0
applied = 0
lines = read(TRAJ).splitlines()
for ln in lines:
    try:
        o = json.loads(ln)
    except Exception:
        continue
    for tc in (o.get("tool_calls") or []):
        fn = tc.get("function", {})
        name = fn.get("name")
        try:
            a = fn.get("arguments") or {}
            args = json.loads(a) if isinstance(a, str) else a
        except Exception:
            continue
        path = args.get("file_path") or args.get("path") or ""
        if name == "Write" and path.endswith("SettingsView.java"):
            write(TARGET, args.get("content", ""))
            ops += 1
            print("W", ops, len(args.get("content", "")))
        elif name == "Edit" and path.endswith("SettingsView.java"):
            cur = read(TARGET)
            old = args.get("old_string", "")
            new = args.get("new_string", "")
            if args.get("replace_all"):
                n = cur.count(old)
                cur = cur.replace(old, new)
            else:
                n = 1 if old in cur else 0
                cur = cur.replace(old, new, 1) if n else cur
            if n:
                write(TARGET, cur)
                applied += 1
            else:
                print("MISS edit:", old.splitlines()[0][:60] if old else "?")
            ops += 1
        elif name in ("PowerShell", "Bash") and "SettingsView.java" in (args.get("command") or ""):
            cmd = args.get("command")
            if "Prefs.java -Raw" in cmd:
                print("SKIP clobber cmd")
                continue
            if "Set-Content" in cmd or "-replace" in cmd:
                r = subprocess.run(["pwsh", "-NoProfile", "-Command", cmd],
                                   capture_output=True, text=True)
                ops += 1
                print("PS", ops, r.returncode, (r.stdout or "")[:80].replace("\n", " "))
print("done. ops=", ops, "edits applied=", applied, "size=", os.path.getsize(TARGET))
