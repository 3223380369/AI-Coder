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
        return "<<DOC: 文件名>> 抽取 Word/Excel/PowerPoint 里的文字与表格内容；PDF 不在本工具里抽，PDF 请直接用对话框的附件功能发（会渲成图片交给视觉模型）";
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
            return "[工具结果 · DOC]\nPDF 不在这个工具里抽文字（没有文字层的扫描件会抽出乱码）。"
                    + "正确做法：让用户在对话框点附件直接发这个 PDF，程序会把前几页渲成图片交给视觉模型看。";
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
