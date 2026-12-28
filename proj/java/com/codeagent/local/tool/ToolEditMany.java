package com.codeagent.local.tool;

import com.codeagent.local.*;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;

/**
 * 多文件批量改：一次提交多处修改，任何一处不成立就整批不写。
 *
 * 为什么必须整批失败：跨文件重构时，改了一半是最糟的状态——代码看似改过，
 * 实际引用已经不匹配，比没改更难排查。
 */
public class ToolEditMany implements Tool {

    public String name() {
        return "EDITALL";
    }

    public String help() {
        return "<<EDITALL>> 后面跟一个 json 数组代码块，每项形如 "
                + "{\"path\":\"文件\",\"old\":\"原文\",\"new\":\"新内容\"}；任一处不成立整批不写盘";
    }

    public int level() {
        return 2;
    }

    public String group() {
        return "文件";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        JSONArray arr = Tools.jsonArray(body);
        if (arr.length() == 0) return "[工具结果 · EDITALL]\n没有给出任何修改项，什么都没做。";

        LinkedHashMap<String, String> content = new LinkedHashMap<String, String>();
        LinkedHashMap<String, String> rels = new LinkedHashMap<String, String>();
        List<String> bad = new ArrayList<String>();
        List<String> touched = new ArrayList<String>();

        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) {
                bad.add("第 " + (i + 1) + " 项不是对象");
                continue;
            }
            String path = o.optString("path", "");
            String oldS = o.optString("old", "");
            String newS = o.optString("new", "");
            if (oldS.length() == 0) {
                bad.add("第 " + (i + 1) + " 项缺 old");
                continue;
            }
            File f = c.path(path);
            if (f == null) {
                bad.add("第 " + (i + 1) + " 项路径不合法：" + path);
                continue;
            }
            if (!f.isFile()) {
                bad.add("第 " + (i + 1) + " 项文件不存在：" + path);
                continue;
            }
            String key = c.rel(f);
            String text = content.get(key);
            if (text == null) {
                text = ToolCtx.readText(f);
                if (text == null) {
                    bad.add("第 " + (i + 1) + " 项读不出：" + path);
                    continue;
                }
                content.put(key, text);
                rels.put(key, path);
            }
            int n = Tools.countOf(text, oldS);
            if (n == 0) {
                bad.add("第 " + (i + 1) + " 项（" + key + "）找不到 old");
                continue;
            }
            if (n > 1) {
                bad.add("第 " + (i + 1) + " 项（" + key + "）old 出现 " + n + " 次，不唯一");
                continue;
            }
            content.put(key, text.replace(oldS, newS));
            if (!touched.contains(key)) touched.add(key);
        }

        if (!bad.isEmpty()) {
            StringBuilder sb = new StringBuilder("[工具结果 · EDITALL 未写入]\n整批放弃，"
                    + bad.size() + " 处不成立，一个文件都没改：\n");
            for (int i = 0; i < bad.size() && i < 8; i++) sb.append("· ").append(bad.get(i)).append('\n');
            sb.append("请先用 READ 确认原文，把 old 改成与文件完全一致后再提交。");
            return sb.toString();
        }

        List<String> failed = new ArrayList<String>();
        for (String key : touched) {
            File f = c.path(key);
            if (f == null || !ToolCtx.writeText(f, content.get(key))) failed.add(key);
        }
        if (!failed.isEmpty()) {
            return "[工具结果 · EDITALL 部分失败]\n这些文件没写成功：" + failed
                    + "\n其余文件已写入，请用 READ 核对后再决定是否重试。";
        }

        StringBuilder sb = new StringBuilder("[工具结果 · EDITALL]\n已成功修改 " + touched.size() + " 个文件、"
                + arr.length() + " 处：\n");
        for (String key : touched) sb.append("· ").append(key).append('\n');
        sb.append("改动已落盘，建议用 GREP 复查引用有没有漏改。");
        return sb.toString();
    }
}
