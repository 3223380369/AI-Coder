import io, re, sys

u = r'D:\codeagent\proj\java\com\codeagent\local\Util.java'
m = r'D:\codeagent\proj\java\com\codeagent\local\MainActivity.java'

us = io.open(u, encoding='utf-8').read()
ms = io.open(m, encoding='utf-8').read()

# 1) Util 补 import
if 'import android.graphics.Bitmap;\n' not in us:
    us = us.replace('import android.content.Context;\n',
                    'import android.content.Context;\nimport android.graphics.Bitmap;\nimport android.graphics.BitmapFactory;\nimport android.net.Uri;\n', 1)

add = r'''
    // ---------------------------------------------------------------- 通用小工具

    /** 状态栏里显示站点名：去掉协议与路径，出错就退回「网页」。 */
    public static String siteOf(String url) {
        if (url == null || url.length() == 0) return "网页";
        try {
            String s = url.replaceFirst("^https?://", "");
            int cut = s.indexOf('/');
            if (cut > 0) s = s.substring(0, cut);
            return s;
        } catch (Throwable t) {
            return "网页";
        }
    }

    /** 递归删除：目录与文件都删，删不掉不抛异常（用在清工作区、清会话回收站）。 */
    public static void deleteTree(File f) {
        if (f == null) return;
        File[] fs = f.listFiles();
        if (fs != null) for (File c : fs) deleteTree(c);
        f.delete();
    }

    /** 取文件显示名。拿不到时返回「附件」，不能带任何扩展名，否则会被按格式误判。 */
    public static String fileNameOf(Context c, Uri uri) {
        String name = "附件";
        try {
            android.database.Cursor cu = c.getContentResolver().query(uri, null, null, null, null);
            if (cu != null) {
                int idx = cu.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                if (cu.moveToFirst() && idx >= 0) name = cu.getString(idx);
                cu.close();
            }
        } catch (Throwable ignored) {
        }
        return name == null || name.trim().length() == 0 ? "附件" : name;
    }

    /** 图片按长边 1280 压成 JPEG 存到 dest：省内存也省上行，失败返回 false。 */
    public static boolean saveScaled(Context c, Uri uri, File dest) {
        try {
            BitmapFactory.Options b = new BitmapFactory.Options();
            b.inJustDecodeBounds = true;
            InputStream in = c.getContentResolver().openInputStream(uri);
            BitmapFactory.decodeStream(in, null, b);
            in.close();
            if (b.outWidth <= 0 || b.outHeight <= 0) return false;
            int longSide = Math.max(b.outWidth, b.outHeight);
            int sample = 1;
            while (longSide / sample > 2048) sample *= 2;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inSampleSize = sample;
            in = c.getContentResolver().openInputStream(uri);
            Bitmap bm = BitmapFactory.decodeStream(in, null, o);
            in.close();
            if (bm == null) return false;
            int w = bm.getWidth(), h = bm.getHeight();
            float k = Math.min(1f, 1280f / Math.max(w, h));
            Bitmap scaled = bm;
            if (k < 1f) {
                scaled = Bitmap.createScaledBitmap(bm, Math.max(1, (int) (w * k)),
                        Math.max(1, (int) (h * k)), true);
                if (scaled != bm) bm.recycle();
            }
            FileOutputStream fo = new FileOutputStream(dest);
            scaled.compress(Bitmap.CompressFormat.JPEG, 90, fo);
            fo.close();
            if (scaled != bm) scaled.recycle();
            return dest.length() > 0;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 汉字个数：用来判断一段话是中文还是英文，翻译方向靠它定。 */
    public static int countCjk(String s) {
        int n = 0;
        if (s == null) return 0;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch >= '\u4e00' && ch <= '\u9fa5') n++;
        }
        return n;
    }

    /** 本机在局域网里的 IPv4 地址：拿不到返回空串，由调用方决定退回回环。 */
    public static String lanIp() {
        try {
            java.util.Enumeration<java.net.NetworkInterface> nis =
                    java.net.NetworkInterface.getNetworkInterfaces();
            while (nis != null && nis.hasMoreElements()) {
                java.net.NetworkInterface ni = nis.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                java.util.Enumeration<java.net.InetAddress> as = ni.getInetAddresses();
                while (as.hasMoreElements()) {
                    java.net.InetAddress a = as.nextElement();
                    if (a.isLoopbackAddress()) continue;
                    if (a instanceof java.net.Inet4Address) {
                        String h = a.getHostAddress();
                        if (h != null && h.length() > 0) return h;
                    }
                }
            }
        } catch (Throwable ignored) {
        }
        return "";
    }
}
'''

us = us.rstrip()
assert us.endswith('}')
us = us[:us.rfind('}')].rstrip('\n') + '\n' + add
io.open(u, 'w', encoding='utf-8', newline='').write(us)
print('Util ok')

def repblock(pattern, newtext, tag):
    global ms
    mm = re.search(pattern, ms, re.S)
    if not mm:
        print('MISS', tag); sys.exit(1)
    ms = ms[:mm.start()] + newtext + ms[mm.end():]
    print('OK', tag)

repblock(r'(?s)    private String shortHost\(String url\) \{.*?\n    \}\n',
         '''    private String shortHost(String url) {
        return Util.siteOf(url);
    }
''', 'shortHost')

repblock(r'(?s)    private void deleteTree\(File f\) \{.*?\n    \}\n',
         '''    private void deleteTree(File f) {
        Util.deleteTree(f);
    }
''', 'deleteTree')

repblock(r'(?s)    private static int countCjk\(String s\) \{.*?\n    \}\n',
         '''    private static int countCjk(String s) {
        return Util.countCjk(s);
    }
''', 'countCjk')

repblock(r'(?s)    private boolean saveScaled\(Uri uri, File dest\) \{.*?\n    \}\n',
         '''    private boolean saveScaled(Uri uri, File dest) {
        return Util.saveScaled(this, uri, dest);
    }
''', 'saveScaled')

repblock(r'(?s)    private String fileNameOf\(Uri uri\) \{.*?\n    \}\n',
         '''    private String fileNameOf(Uri uri) {
        return Util.fileNameOf(this, uri);
    }
''', 'fileNameOf')

repblock(r'(?s)    private String lanIp\(\) \{.*?\n    \}\n',
         '''    private String lanIp() {
        return Util.lanIp();
    }
''', 'lanIp')

io.open(m, 'w', encoding='utf-8', newline='').write(ms)
print('MainActivity', len(ms))
