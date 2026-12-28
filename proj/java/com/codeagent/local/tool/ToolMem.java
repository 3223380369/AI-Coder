package com.codeagent.local.tool;

import com.codeagent.local.*;

/**
 * 长期记忆做成工具。
 *
 * 以前每轮都把 top-4 记忆无条件塞进提示词，而且插在预算之外：
 * 问题跟记忆无关时，这几段纯属白占窗口。现在改成模型自己查。
 */
public class ToolMem implements Tool {

    public String name() {
        return "MEM";
    }

    public String help() {
        return "<<MEM: 关键词>> 查长期记忆（用户以前说过的偏好、事实、结论、约定）。"
                + "涉及「我之前说过/按我的习惯/上次那件事」这类问题时用它，普通问题不用查。"
                + "返回带 M 编号的条目，引用时写 M1 这种编号。";
    }

    public int level() {
        return 1;
    }

    public String group() {
        return "知识";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        String q = arg == null ? "" : arg.trim();
        if (body != null && body.trim().length() > 0) q = q.length() == 0 ? body.trim() : q;
        if (q.length() == 0) {
            return "[MEM 用法不对] 缺少关键词。请写成 <<MEM: 关键词>>。";
        }
        java.util.List<Memory.Item> hits;
        try {
            hits = Memory.recall(c.app, q, 6);
        } catch (Throwable t) {
            return "[MEM 失败] " + t;
        }
        if (hits == null || hits.isEmpty()) {
            return "[MEM] 「" + q + "」没有相关记忆。可以让用户现在告诉你，之后会被记住。";
        }
        return "[工具结果 · MEM " + q + "]\n" + Memory.block(hits);
    }
}
