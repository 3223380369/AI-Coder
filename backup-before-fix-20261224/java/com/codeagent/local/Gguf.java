package com.codeagent.local;

import java.io.File;
import java.io.RandomAccessFile;

/**
 * GGUF 文件头校验。
 * 起因是真机上出现过「APK / whisper 模型被改后缀当 mmproj 存进设置」，
 * 结果视觉/原生音频一直挂不上还查不出原因。这里只认真正的 GGUF 魔数，
 * 名字不可信、后缀不可信，只信文件头。
 */
public final class Gguf {

    /** 真正 GGUF 文件的开头四个字节是 'G''G''U''F'。 */
    public static boolean isGguf(File f) {
        if (f == null || !f.isFile() || f.length() < 16) return false;
        RandomAccessFile raf = null;
        try {
            raf = new RandomAccessFile(f, "r");
            byte[] b = new byte[4];
            raf.readFully(b);
            return b[0] == 'G' && b[1] == 'G' && b[2] == 'U' && b[3] == 'F';
        } catch (Throwable t) {
            return false;
        } finally {
            try { if (raf != null) raf.close(); } catch (Throwable ignored) { }
        }
    }

    /** 给用户看的拒绝原因：分清楚是「文件没了」还是「根本不是 GGUF」。 */
    public static String rejectReason(File f) {
        if (f == null) return "路径为空";
        if (!f.exists()) return "文件不存在";
        if (f.length() < 16) return "文件太小，不可能是 GGUF";
        try {
            RandomAccessFile raf = new RandomAccessFile(f, "r");
            byte[] b = new byte[4];
            raf.readFully(b);
            raf.close();
            String head = new String(b, "ISO-8859-1");
            if (head.equals("PK\u0003\u0004")) return "这其实是 APK/ZIP 压缩包（文件头是 PK），不是 GGUF 模型";
            if (head.equals("\u001f\u008b\u0008\u0000")) return "这其实是 gzip 压缩包，不是 GGUF 模型";
            return "文件头是 " + head.replaceAll("\\p{Cntrl}", "?") + "，不是 GGUF";
        } catch (Throwable t) {
            return "读取文件头失败：" + t;
        }
    }
}
