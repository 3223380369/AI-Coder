# -*- coding: utf-8 -*-
"""打通 vision 子智能体槽位：加载子模型后按目录自动配对并挂上 mmproj。
   原逻辑 acquire() 只 load 主权重，不挂 mmproj，导致 vision 角色必然 hasVision()=false，
   视频线落到「加载了但没有投影器，无法看图」。"""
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

OLD = '''        DeviceProfile dev = new DeviceProfile(ctx);
        long needMb = f.length() / (1024L * 1024L);
        // 模型权重之外还要留出 KV/计算缓冲：按上下文线性估，不写死倍数上限
        long kvMb = (long) Math.max(64, nCtx / 1024 * 24);
        long want = needMb + kvMb;
        long avail = dev.availMb;
        if (want > avail - 200) {
            lastReason = "内存不够：需要约 " + want + "MB（权重 " + needMb + " + KV " + kvMb
                    + "），当前可用 " + avail + "MB";
            return null;
        }
        LlmEngine e = new LlmEngine();
        long t0 = System.currentTimeMillis();
        if (!Agent.loadQuiet(e, path, nCtx, threads)) {
            lastReason = "加载失败：" + e.getLastError();
            return null;
        }
        active = e;
        activeRole = role;'''

NEW = '''        DeviceProfile dev = new DeviceProfile(ctx);

        // vision 角色必须带投影器才有意义：没有 mmproj 的视觉子模型就是个纯文本模型，
        // 喂图片进去只会被忽略。这里在准入之前就把配套投影器找出来，体积一并计入预算。
        String mp = "";
        if ("vision".equals(role)) {
            mp = prefs.str("sub_vision_mmproj_path", "");
            if (mp.length() == 0 || !new File(mp).exists()) {
                mp = scanVisionMmproj(f, path);
            }
        }
        long mpMb = (mp.length() > 0 && new File(mp).exists()) ? new File(mp).length() / (1024L * 1024L) : 0;

        long needMb = f.length() / (1024L * 1024L);
        // 模型权重之外还要留出 KV/计算缓冲：按上下文线性估，不写死倍数上限
        long kvMb = (long) Math.max(64, nCtx / 1024 * 24);
        long want = needMb + mpMb + kvMb;
        long avail = dev.availMb;
        if (want > avail - 200) {
            lastReason = "内存不够：需要约 " + want + "MB（权重 " + needMb
                    + (mpMb > 0 ? " + 投影器 " + mpMb : "") + " + KV " + kvMb
                    + "），当前可用 " + avail + "MB";
            return null;
        }
        LlmEngine e = new LlmEngine();
        long t0 = System.currentTimeMillis();
        if (!Agent.loadQuiet(e, path, nCtx, threads)) {
            lastReason = "加载失败：" + e.getLastError();
            return null;
        }
        // 挂投影器：挂了才算真能看图。找不到就如实说明，不假装成功。
        if ("vision".equals(role)) {
            if (mp.length() > 0 && new File(mp).exists()) {
                if (e.loadMmproj(mp, threads)) {
                    lastMmproj = mp;
                } else {
                    lastReason = "投影器挂载失败：" + e.getLastError();
                }
            } else {
                lastMmproj = "";
            }
        }
        active = e;
        activeRole = role;'''

edit('ModelPool.java', OLD, NEW, 'acquire-vision-mmproj')

# 追加 scanVisionMmproj 与 lastMmproj 字段
OLD2 = '''    public String lastReason = "";
    public long lastLoadMs = 0;'''
NEW2 = '''    public String lastReason = "";
    public long lastLoadMs = 0;
    /** 本次挂上的投影器路径（空串表示没挂）。 */
    public String lastMmproj = "";

    /**
     * 给 vision 子模型配投影器：先按同族同规模在 models 目录里找，
     * 找不到再退回「体积最大」——和主模型那套配对规则保持一致。
     */
    private String scanVisionMmproj(File modelFile, String modelPath) {
        File dir = modelFile.getParentFile();
        if (dir == null) return "";
        String auto = Prefs.scanMmproj(dir, false, modelPath);
        if (auto.length() > 0) return auto;
        return "";
    }'''

edit('ModelPool.java', OLD2, NEW2, 'scanVisionMmproj')

print('DONE')
