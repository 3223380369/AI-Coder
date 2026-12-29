# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
def load(n):
    with io.open(os.path.join(BASE, n), 'r', encoding='utf-8') as f:
        return f.read()
def save(n, s):
    with io.open(os.path.join(BASE, n), 'w', encoding='utf-8', newline='') as f:
        f.write(s)
def rep(s, old, new, tag):
    c = s.count(old)
    if c != 1:
        print('FAIL[%s] count=%d' % (tag, c)); sys.exit(1)
    print('OK  [%s]' % tag)
    return s.replace(old, new)

s = load('ModelCheck.java')

# ---------- 48. 上下文不替用户改，只给建议 ----------
s = rep(s,
'''        p.setI(Prefs.K_CTX, pick);
        App.append("debug_pipeline.txt", "[上下文] " + new File(path).getName() + " 权重 "
                + (f.length() / (1024 * 1024)) + "MB · KV " + (gm.kvBytesPerToken() / 1024)
                + "KB/token · 可用 " + dp.availMb + "MB → 最多 " + cap + "，从 " + cur + " 收到 " + pick);
        return pick;''',
'''        // 不再偷偷改用户的上下文设置。参数是用户自己定的，这里只算出一个「撑得住」的建议值，
        // 记一条日志，设置页会照着这条提示把按钮亮出来让人自己决定。
        App.append("debug_pipeline.txt", "[上下文] " + new File(path).getName() + " 权重 "
                + (f.length() / (1024 * 1024)) + "MB · KV " + (gm.kvBytesPerToken() / 1024)
                + "KB/token · 可用 " + dp.availMb + "MB → 这份内存最多 " + cap
                + "，当前设置 " + cur + "（超出，建议降到 " + pick + "，未自动修改）");
        return cur;''', 'clampCtx-no-write')

# ---------- 49. 打分里那行 += 0 是废话 ----------
s = rep(s,
'''        if (mb < 1500) s -= 1;
        if (mb >= 2500) s += 0;
''',
'''        if (mb < 1500) s -= 1;
''', 'quickscore-dead')

# ---------- 50. 找更合适的模型：先按体积粗筛，别把目录里所有 gguf 头都读一遍 ----------
s = rep(s,
'''        File[] fs = dir.listFiles();
        if (fs == null) return null;
        List<Cand> list = new ArrayList<Cand>();
        for (File f : fs) {
            if (!f.isFile() || !f.getName().toLowerCase(java.util.Locale.US).endsWith(".gguf")) continue;
            String low = f.getName().toLowerCase(java.util.Locale.US);
            if (low.startsWith("mmproj")) continue;
            if (f.getName().equals(cur.name)) continue;
            GgufMeta m = GgufMeta.read(f.getAbsolutePath());''',
'''        File[] fs = dir.listFiles();
        if (fs == null) return null;
        List<Cand> list = new ArrayList<Cand>();
        // 读 gguf 头要开文件解析元数据，目录里几十个模型全读一遍会明显卡。
        // 先用文件大小粗筛：越接近「当前可用内存」的越有可能更合适，只细读前 8 个。
        List<File> pre = new ArrayList<File>();
        for (File f : fs) {
            if (!f.isFile() || !f.getName().toLowerCase(java.util.Locale.US).endsWith(".gguf")) continue;
            String low = f.getName().toLowerCase(java.util.Locale.US);
            if (low.startsWith("mmproj")) continue;
            if (f.getName().equals(cur.name)) continue;
            pre.add(f);
        }
        final long aim = availMb;
        java.util.Collections.sort(pre, new java.util.Comparator<File>() {
            public int compare(File a, File b) {
                long da = Math.abs(a.length() / (1024 * 1024) - aim);
                long db = Math.abs(b.length() / (1024 * 1024) - aim);
                return Long.compare(da, db);
            }
        });
        if (pre.size() > 8) pre = new ArrayList<File>(pre.subList(0, 8));
        for (File f : pre) {
            GgufMeta m = GgufMeta.read(f.getAbsolutePath());''', 'better-than-prefilter')
save('ModelCheck.java', s)
print('done-part14')
