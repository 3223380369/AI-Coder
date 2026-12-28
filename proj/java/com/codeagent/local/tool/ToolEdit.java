package com.codeagent.local.tool;

import com.codeagent.local.*;

import org.json.JSONObject;

import java.io.File;

/**
 * 局部改文件：只替换一小段，不整文件重写。
 *
 * 关键约束：old 必须在文件里唯一出现。出现 0 次说明模型记错了原文（不能凭想象改），
 * 出现多次说明这段太短、可能改错地方——两种情况都不写盘，把真实情况报回去让它修正。
 */
public class ToolEdit implements Tool {

    public String name() {
        return "EDIT";
    }

    public String help() {
        return "<<EDIT: 相对路径>> 后面跟一个 json 代码块 {\"old\":\"要替换的原文\",\"new\":\"替换后的内容\"}；"
                + "old 必须与文件里的原文完全一致且只出现一次，只改一小段时用它，别整文件重写";
    }

    public int level() {
        return 2;
    }

    public String group() {
        return "文件";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        File f = c.path(arg);
        if (f == null) return "[工具结果 · EDIT]\n路径不合法（不能为空、不能带 .. 或盘符）：" + arg;
        if (!f.isFile()) return "[工具结果 · EDIT]\n文件不存在：" + arg + "\n先用 LIST 看清工作区里有哪些文件。";

        JSONObject o = Tools.json(body);
        String oldS = o.optString("old", "");
        String newS = o.optString("new", "");
        if (oldS.length() == 0) {
            return "[工具结果 · EDIT]\n参数里缺少 old（要替换的原文）。格式：{\"old\":\"原文\",\"new\":\"新内容\"}";
        }

        String text = ToolCtx.readText(f);
        if (text == null) return "[工具结果 · EDIT]\n读不出这个文件（可能不是文本文件）：" + arg;

        int n = Tools.countOf(text, oldS);
        if (n == 0) {
            return "[工具结果 · EDIT 未写入]\n文件里找不到你给的 old 片段，一个字都没改。\n"
                    + "原因通常是原文记错（空格、缩进、标点、中文全角半角不一致）。"
                    + "请先用 READ 读到要改的那几行，原样复制过来再改。\n文件：" + arg
                    + "（" + text.length() + " 字符）";
        }
        if (n > 1) {
            return "[工具结果 · EDIT 未写入]\n你给的 old 片段在文件里出现了 " + n + " 次（第 "
                    + Tools.linesOf(text, oldS, 8) + " 行），无法确定改哪一处，所以没有写盘。\n"
                    + "请把 old 加长到唯一（多带上一两行上下文，或带上前后的函数名）。";
        }

        String out = text.replace(oldS, newS);
        if (!ToolCtx.writeText(f, out)) return "[工具结果 · EDIT]\n写入失败：" + arg;

        int line = 1 + Tools.countOf(text.substring(0, text.indexOf(oldS)), "\n");
        return "[工具结果 · EDIT " + arg + "]\n已替换第 " + line + " 行附近的一处，"
                + "文件从 " + text.length() + " 字符变成 " + out.length() + " 字符。";
    }
}
