package com.codeagent.local.tool;

import com.codeagent.local.*;

/**
 * 工具目录接口（相当于 Anthropic tool search 的客户端实现）。
 *
 * 系统提示词里只保留核心工具的完整说明，其余工具只列「名字（一句话用途）」。
 * 模型要用某个没展开的工具时，先调本工具取回它的完整写法，再按写法调用。
 * 这样新增工具不会让每轮固定成本跟着涨——这是把工具说明从「常驻文本」变成「可检索接口」。
 */
public class ToolCatalog implements Tool {

    public String name() {
        return "TOOLS";
    }

    public String help() {
        return "<<TOOLS: 名字>> 取某个工具的完整说明。系统提示里只列了参数写法的直接用；"
                + "想细看某个工具怎么用，先发这个。";
    }

    public int level() {
        return 1;
    }

    public String group() {
        return "通用";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        String q = arg == null ? "" : arg.trim();
        if (body != null && body.trim().length() > 0) q = q.length() == 0 ? body.trim() : q;
        if (q.length() == 0) {
            return "[TOOLS 用法不对] 缺关键词。写成 <<TOOLS: RENDER>> 或 <<TOOLS: 截图>>。";
        }
        String low = q.toLowerCase(java.util.Locale.US);
        StringBuilder sb = new StringBuilder();
        StringBuilder names = new StringBuilder();
        for (String n : Tools.names()) {
            if (names.length() > 0) names.append("、");
            names.append(n);
            Tool t = Tools.get(n);
            if (t == null) continue;
            boolean hit = n.equalsIgnoreCase(q)
                    || t.name().equalsIgnoreCase(q)
                    || t.group().contains(q)
                    || t.help().toLowerCase(java.util.Locale.US).contains(low)
                    || Tools.brief(n).contains(q);
            if (hit) sb.append(t.help()).append('\n');
        }
        if (sb.length() == 0) {
            return "[TOOLS] 没有匹配「" + q + "」的工具。现有工具：" + names + "。"
                    + "换成工具名（大写）或用途词再试。";
        }
        return "[工具写法]\n" + sb
                + "照着上面的格式发指令；一次只发一条，等结果回来再下一步。";
    }
}
