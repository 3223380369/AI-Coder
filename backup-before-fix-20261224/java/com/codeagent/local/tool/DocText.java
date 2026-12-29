package com.codeagent.local.tool;

import com.codeagent.local.*;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.List;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * 文档取字：把 Word / Excel / PowerPoint / 纯文本里的文字抽出来。
 *
 * 单独拎成一个类，不碰任何安卓 API —— 这样在电脑上也能直接编译测试，
 * 不必装到手机上才知道解析对不对。
 *
 * 这三种 Office 格式本质是 zip 里的 XML，本地直接解，不联网、不依赖第三方库。
 */
public class DocText {

    /** 只认这些扩展名，其它一律交给调用方去拒绝。 */
    public static boolean supported(String fileName) {
        if (fileName == null) return false;
        String n = fileName.toLowerCase(java.util.Locale.US);
        return n.endsWith(".docx") || n.endsWith(".xlsx") || n.endsWith(".pptx")
                || n.endsWith(".txt") || n.endsWith(".md") || n.endsWith(".csv")
                || n.endsWith(".json") || n.endsWith(".log");
    }

    /** 抽出全文（不截断），失败抛异常由调用方转成给模型看的话。 */
    public static String extract(File f) throws Exception {
        String nm = f.getName().toLowerCase(java.util.Locale.US);
        String text;
        if (nm.endsWith(".docx")) {
            text = docx(f);
        } else if (nm.endsWith(".xlsx")) {
            text = xlsx(f);
        } else if (nm.endsWith(".pptx")) {
            text = pptx(f);
        } else if (supported(nm)) {
            text = plain(f);
        } else {
            throw new Exception("不支持的格式：" + nm);
        }
        if (text == null) return "";
        return text.replaceAll("[ \\t]+\\n", "\n").replaceAll("\\n{3,}", "\n\n").trim();
    }

    private static String plain(File f) throws Exception {
        InputStream in = new FileInputStream(f);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), "UTF-8");
        } finally {
            in.close();
        }
    }

    private static String docx(File f) throws Exception {
        String xml = entry(f, "word/document.xml");
        if (xml == null) throw new Exception("不是标准的 docx（缺 word/document.xml）");
        xml = xml.replace("</w:p></w:tc>", "</w:tc>");   // 单元格最后一段不留换行，否则表格每格都断行
        xml = xml.replace("</w:p>", "\n");
        xml = xml.replace("</w:tc>", "\t");             // 单元格之间留制表符，保住列关系
        xml = xml.replace("</w:tr>", "\n");             // 行尾换行
        xml = xml.replace("<w:tab/>", "\t");
        xml = xml.replace("<w:br/>", "\n");
        return texts(xml, "w:t");
    }

    private static String pptx(File f) throws Exception {
        StringBuilder sb = new StringBuilder();
        ZipFile z = new ZipFile(f);
        try {
            Enumeration<? extends ZipEntry> en = z.entries();
            TreeMap<String, String> slides = new TreeMap<String, String>();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                String n = e.getName();
                if (n.startsWith("ppt/slides/slide") && n.endsWith(".xml")) {
                    slides.put(n, read(z, e));
                }
            }
            int i = 1;
            for (String k : slides.keySet()) {
                String xml = slides.get(k).replace("</a:p>", "\n");
                sb.append("\n—— 第 ").append(i++).append(" 页 ——\n").append(texts(xml, "a:t"));
            }
        } finally {
            z.close();
        }
        return sb.toString();
    }

    private static String xlsx(File f) throws Exception {
        StringBuilder sb = new StringBuilder();
        ZipFile z = new ZipFile(f);
        try {
            String shared = entry(z, "xl/sharedStrings.xml");
            List<String> pool = new ArrayList<String>();
            if (shared != null) {
                Matcher m = Pattern.compile("<si>(.*?)</si>", Pattern.DOTALL).matcher(shared);
                while (m.find()) {
                    pool.add(texts(m.group(1), "t").replace("\n", " ").trim());
                }
            }
            Enumeration<? extends ZipEntry> en = z.entries();
            TreeMap<String, String> sheets = new TreeMap<String, String>();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                String n = e.getName();
                if (n.startsWith("xl/worksheets/sheet") && n.endsWith(".xml")) {
                    sheets.put(n, read(z, e));
                }
            }
            int idx = 1;
            for (String k : sheets.keySet()) {
                sb.append("\n—— 工作表 ").append(idx++).append(" ——\n");
                String xml = sheets.get(k);
                Matcher row = Pattern.compile("<row[^>]*>(.*?)</row>", Pattern.DOTALL).matcher(xml);
                while (row.find()) {
                    StringBuilder line = new StringBuilder();
                    Matcher cell = Pattern.compile("<c([^>]*?)(?:/>|>(.*?)</c>)", Pattern.DOTALL)
                            .matcher(row.group(1));
                    int col = 0;
                    while (cell.find()) {
                        String attrs = cell.group(1) == null ? "" : cell.group(1);
                        String inner = cell.group(2) == null ? "" : cell.group(2);
                        String type = attr(attrs, "t");
                        String ref = attr(attrs, "r");
                        int want = ref == null ? col : colIndex(ref);
                        while (col < want && col < 200) {
                            line.append('\t');
                            col++;
                        }
                        String v = firstTag(inner, "v");
                        String s = firstTag(inner, "t");
                        String val;
                        if ("s".equals(type) && v != null) {
                            try {
                                int i = Integer.parseInt(v.trim());
                                val = i >= 0 && i < pool.size() ? pool.get(i) : v;
                            } catch (Throwable t) {
                                val = v;
                            }
                        } else if (s != null) {
                            val = s;
                        } else {
                            val = v == null ? "" : v;
                        }
                        line.append(val.replace("\t", " ")).append('\t');
                        col++;
                    }
                    if (line.length() > 0) sb.append(line.toString().replaceAll("[\\t ]+$", "")).append('\n');
                }
            }
        } finally {
            z.close();
        }
        return sb.toString();
    }

    private static String firstTag(String xml, String tag) {
        Matcher m = Pattern.compile("<" + tag + "(?:\\s[^>]*)?>(.*?)</" + tag + ">", Pattern.DOTALL).matcher(xml);
        return m.find() ? m.group(1) : null;
    }

    /** 取标签属性值，例如 attr(" r=\"B3\" t=\"s\"", "t") → s。 */
    private static String attr(String attrs, String name) {
        Matcher m = Pattern.compile("\\b" + name + "=\"([^\"]*)\"").matcher(attrs);
        return m.find() ? m.group(1) : null;
    }

    /** 单元格坐标转列号：A→0，B→1，AA→26。 */
    private static int colIndex(String ref) {
        int n = 0, i = 0;
        while (i < ref.length()) {
            char ch = ref.charAt(i);
            if (ch >= 'A' && ch <= 'Z') n = n * 26 + (ch - 'A' + 1);
            else if (ch >= 'a' && ch <= 'z') n = n * 26 + (ch - 'a' + 1);
            else break;
            i++;
        }
        return Math.max(0, n - 1);
    }

    /**
     * 把某个标签里的文字全抽出来，段落之间补换行。
     *
     * 标签名后面必须紧跟空格或 '&gt;'，否则 &lt;w:t&gt; 会误吃 &lt;w:tc&gt;（表格单元格），
     * 把整段 XML 当成文字输出——这个坑是真跑测试时抓出来的。
     */
    private static String texts(String xml, String tag) {
        StringBuilder sb = new StringBuilder();
        Matcher m = Pattern.compile("<" + tag + "(?:\\s[^>]*)?>(.*?)</" + tag + ">", Pattern.DOTALL).matcher(xml);
        int last = 0;
        while (m.find()) {
            // 两个文字标签之间可能夹着段落结束（已换成换行）或单元格结束（已换成制表符），
            // 这些空白就是排版信息，必须原样吐出来，否则整段挤成一行、表格也看不出列。
            String gaps = xml.substring(last, m.start()).replaceAll("[^\\t\\n]", "");
            if (gaps.length() > 0) sb.append(gaps.replaceAll("\\n+", "\n"));
            sb.append(unescape(m.group(1)));
            last = m.end();
        }
        return sb.toString();
    }

    private static String unescape(String s) {
        return s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"")
                .replace("&apos;", "'").replace("&amp;", "&");
    }

    private static String entry(File f, String name) throws Exception {
        ZipFile z = new ZipFile(f);
        try {
            return entry(z, name);
        } finally {
            z.close();
        }
    }

    private static String entry(ZipFile z, String name) throws Exception {
        ZipEntry e = z.getEntry(name);
        return e == null ? null : read(z, e);
    }

    private static String read(ZipFile z, ZipEntry e) throws Exception {
        InputStream in = z.getInputStream(e);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), "UTF-8");
        } finally {
            in.close();
        }
    }
}
