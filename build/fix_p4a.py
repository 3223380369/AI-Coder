# -*- coding: utf-8 -*-
"""按主模型自动配对 mmproj + 视觉判定覆盖 Qwen3.5 / Gemma4 + 投影器命名规范化"""
import io, os, sys

BASE = r'D:\codeagent\proj\java\com\codeagent\local'

def edit(fn, old, new, tag):
    p = os.path.join(BASE, fn)
    s = io.open(p, encoding='utf-8').read()
    c = s.count(old)
    if c != 1:
        print('FAIL[%s] count=%d in %s' % (tag, c, fn))
        sys.exit(1)
    s = s.replace(old, new, 1)
    io.open(p, 'w', encoding='utf-8', newline='\n').write(s)
    print('OK[%s] %s' % (tag, fn))

# ---------------- 1. Prefs.java ----------------
OLD_MMPROJ_AUTO = '''    /** 视觉投影器路径（没选/文件坏了会自己在 models 目录里认一遍，认到就写回）。 */
    public String mmprojPathAuto() {
        String p = str(K_MMPROJ, "");
        if (p.length() > 0 && Gguf.isGguf(new java.io.File(p))) return p;
        String found = scanMmproj(ctx == null ? null : new java.io.File(ctx.getFilesDir(), "models"), false);
        if (found.length() > 0) {
            setStr(K_MMPROJ, found);
            return found;
        }
        return "";
    }'''

NEW_MMPROJ_AUTO = '''    /**
     * 视觉投影器路径（没选/文件坏了会自己在 models 目录里认一遍，认到就写回）。
     *
     * 这里必须按「当前主模型」配对：目录里可能同时存着 2B/4B/9B/Gemma 好几套 mmproj，
     * 旧逻辑挑体积最大的那个，一旦主模型是 2B 却挂上 9B 的投影器，加载必然失败。
     */
    public String mmprojPathAuto() {
        String p = str(K_MMPROJ, "");
        if (p.length() > 0 && Gguf.isGguf(new java.io.File(p)) && fitsModel(p, modelPath())) return p;
        String found = scanMmproj(ctx == null ? null : new java.io.File(ctx.getFilesDir(), "models"),
                false, modelPath());
        if (found.length() > 0) {
            setStr(K_MMPROJ, found);
            return found;
        }
        return "";
    }

    /** 投影器和主模型是不是同一族同一规模（族名对不上或规模对不上都算不配套）。 */
    public static boolean fitsModel(String mmprojPath, String modelPath) {
        if (mmprojPath == null || mmprojPath.length() == 0) return false;
        if (modelPath == null || modelPath.length() == 0) return true;
        String fam = modelFamily(modelPath);
        String scale = modelScale(modelPath);
        if (fam.length() == 0 && scale.length() == 0) return true;
        String n = new java.io.File(mmprojPath).getName().toLowerCase(java.util.Locale.US);
        if (fam.length() > 0 && !n.contains(fam)) return false;
        if (scale.length() > 0 && !modelScale(n).equals(scale)) return false;
        return true;
    }'''

edit('Prefs.java', OLD_MMPROJ_AUTO, NEW_MMPROJ_AUTO, 'mmprojPathAuto')

OLD_SCAN = '''    public static String scanMmproj(java.io.File dir, boolean omni) {
        if (dir == null) return "";
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return "";
        String best = "";
        long bestSize = 0;
        for (java.io.File f : fs) {
            String n = f.getName().toLowerCase(java.util.Locale.US);
            if (!n.contains("mmproj")) continue;
            if (n.contains("omni") != omni) continue;
            if (f.length() < 30L * 1024 * 1024) continue;
            if (!Gguf.isGguf(f)) continue;
            if (f.length() > bestSize) {
                bestSize = f.length();
                best = f.getAbsolutePath();
            }
        }
        return best;
    }'''

NEW_SCAN = r'''    public static String scanMmproj(java.io.File dir, boolean omni) {
        return scanMmproj(dir, omni, "");
    }

    /** 模型规模标记，如 qwen3.5-9b -> "9b"、gemma-4-e4b -> "4b"。取文件名里最后一个 "<数字>b"。 */
    private static final java.util.regex.Pattern SCALE_PAT =
            java.util.regex.Pattern.compile("(?<![0-9.])([0-9]+(?:\\.[0-9]+)?)b(?![a-z0-9])");

    public static String modelScale(String pathOrName) {
        if (pathOrName == null || pathOrName.length() == 0) return "";
        String n = new java.io.File(pathOrName).getName().toLowerCase(java.util.Locale.US);
        java.util.regex.Matcher m = SCALE_PAT.matcher(n);
        String last = "";
        while (m.find()) last = m.group(1);
        return last;
    }

    /** 模型家族标记，用来防止「Qwen 的 4B」和「Gemma 的 E4B」被当成配套。 */
    public static String modelFamily(String pathOrName) {
        if (pathOrName == null || pathOrName.length() == 0) return "";
        String n = new java.io.File(pathOrName).getName().toLowerCase(java.util.Locale.US);
        String[] fams = {"qwen", "gemma", "llama", "phi", "glm", "minicpm", "internvl", "smol", "mistral", "lfm"};
        for (String f : fams) if (n.contains(f)) return f;
        return "";
    }

    /**
     * 按主模型配对投影器：族名相同 + 规模相同优先；
     * 若目录里根本没有配套的那一个，退回「体积最大」的旧行为，免得彻底不可用。
     */
    public static String scanMmproj(java.io.File dir, boolean omni, String modelPath) {
        if (dir == null) return "";
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return "";
        String fam = modelFamily(modelPath);
        String scale = modelScale(modelPath);
        String best = "";
        int bestScore = -1;
        long bestSize = 0;
        for (java.io.File f : fs) {
            String n = f.getName().toLowerCase(java.util.Locale.US);
            if (!n.contains("mmproj")) continue;
            if (n.contains("omni") != omni) continue;
            if (f.length() < 30L * 1024 * 1024) continue;
            if (!Gguf.isGguf(f)) continue;
            int score = 0;
            if (fam.length() > 0) {
                if (n.contains(fam)) score += 10; else continue;
            }
            if (scale.length() > 0 && modelScale(n).equals(scale)) score += 5;
            if (score > bestScore || (score == bestScore && f.length() > bestSize)) {
                bestScore = score;
                bestSize = f.length();
                best = f.getAbsolutePath();
            }
        }
        return best;
    }'''

edit('Prefs.java', OLD_SCAN, NEW_SCAN, 'scanMmproj')

# ---------------- 2. SettingsModelMgrPage.java ----------------
OLD_VIS = '''                    boolean vision = lower.contains("vl") || lower.contains("vision")
                            || lower.contains("omni") || lower.contains("llava") || lower.contains("minicpm-v");'''
NEW_VIS = '''                    // Qwen3.5 全系原生多模态、Gemma 4 带视觉塔，但文件名里没有 "vl" 字样，
                    // 只按 "vl/vision" 判定会把它们的图片能力当成纯文本模型关掉。
                    boolean vision = lower.contains("vl") || lower.contains("vision")
                            || lower.contains("omni") || lower.contains("llava") || lower.contains("minicpm-v")
                            || lower.contains("qwen3.5") || lower.contains("qwen35")
                            || lower.contains("gemma-4") || lower.contains("gemma4");'''
edit('SettingsModelMgrPage.java', OLD_VIS, NEW_VIS, 'vision判定')

OLD_FIRST = '''    private java.io.File firstMmproj() {
        java.io.File dir = new java.io.File(prefs.modelPath()).getParentFile();
        if (dir == null) return null;
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return null;
        for (java.io.File f : fs) {
            if (f.getName().toLowerCase(java.util.Locale.US).startsWith("mmproj") && f.getName().endsWith(".gguf")) return f;'''
NEW_FIRST = '''    private java.io.File firstMmproj() {
        java.io.File dir = new java.io.File(prefs.modelPath()).getParentFile();
        if (dir == null) return null;
        // 按主模型的族名+规模配对，别在目录里随便抓第一个（多档共存时会挂错投影器）
        String hit = Prefs.scanMmproj(dir, false, prefs.modelPath());
        if (hit.length() > 0) return new java.io.File(hit);
        java.io.File[] fs = dir.listFiles();
        if (fs == null) return null;
        for (java.io.File f : fs) {
            if (f.getName().toLowerCase(java.util.Locale.US).startsWith("mmproj") && f.getName().endsWith(".gguf")) return f;'''
edit('SettingsModelMgrPage.java', OLD_FIRST, NEW_FIRST, 'firstMmproj')

# ---------------- 3. ModelCatalog.java 文件名 ----------------
pairs = [
    ('"Qwen3.5-0.8B-mmproj-F16.gguf"', '"mmproj-Qwen3.5-0.8B-F16.gguf"'),
    ('"Qwen3.5-2B-mmproj-F16.gguf"', '"mmproj-Qwen3.5-2B-F16.gguf"'),
    ('"Qwen3.5-4B-mmproj-F16.gguf"', '"mmproj-Qwen3.5-4B-F16.gguf"'),
    ('"Qwen3.5-9B-mmproj-F16.gguf"', '"mmproj-Qwen3.5-9B-F16.gguf"'),
    ('"gemma-4-E4B-mmproj-F16.gguf"', '"mmproj-gemma-4-E4B-F16.gguf"'),
    ('"gemma-4-12b-mmproj-F16.gguf"', '"mmproj-gemma-4-12B-F16.gguf"'),
]
for o, n in pairs:
    edit('ModelCatalog.java', o, n, 'catalog-file')

print('ALL PATCHES APPLIED')
