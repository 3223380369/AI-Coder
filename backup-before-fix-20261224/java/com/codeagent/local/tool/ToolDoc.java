package com.codeagent.local.tool;

import com.codeagent.local.*;

import java.io.File;

/**
 * 文档提取工具：把 Word / Excel / PowerPoint 里的文字交给模型看。
 * 真正的解析在 DocText 里（纯 Java，电脑上也能直接测）。
 *
 * PDF 不在范围内：它没有可靠文字层，硬抽出来都是乱码，宁可不做也不骗人。
 */
public class ToolDoc implements Tool {

    private static final int MAX_CHARS = 12000;

    public String name() {
        return "DOC";
    }

    public String help() {
        return "<<DOC: 文件名>> 抽取 Word/Excel/PowerPoint 里的文字与表格内容；PDF 不支持，请先另存为 docx 或 txt";
    }

    public int level() {
        return 1;
    }

    public String group() {
        return "文档";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        File f = c.path(arg);
        if (f == null) return "[工具结果 · DOC]\n路径不合法：" + arg;
        if (!f.isFile()) return "[工具结果 · DOC]\n文件不存在：" + arg + "\n用 FIND 找一下它在哪。";

        String nm = f.getName().toLowerCase(java.util.Locale.US);
        if (nm.endsWith(".pdf")) {
            return "[工具结果 · DOC]\nPDF 没法可靠地抽文字（它内部通常没有文字层），这里不硬抽，免得出乱码。"
                    + "请让用户在电脑上另存为 docx 或 txt 再放进来。";
        }
        if (!DocText.supported(nm)) {
            return "[工具结果 · DOC]\n这种格式暂时不支持：" + nm
                    + "\n支持：docx、xlsx、pptx、txt、md、csv、json、log。";
        }

        String text;
        try {
            text = DocText.extract(f);
        } catch (Throwable t) {
            return "[工具结果 · DOC 失败]\n读 " + nm + " 时出错：" + t;
        }

        if (text == null || text.length() == 0) {
            return "[工具结果 · DOC]\n文件是空的（或者里面只有图片）：" + arg;
        }

        boolean cut = text.length() > MAX_CHARS;
        String out = cut ? text.substring(0, MAX_CHARS) : text;
        return "[工具结果 · DOC " + arg + "]\n共 " + text.length() + " 字符"
                + (cut ? "，下面只给前 " + MAX_CHARS + " 字符" : "") + "：\n" + out;
    }
}
