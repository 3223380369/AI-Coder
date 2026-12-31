package com.codeagent.local.tool;


import com.codeagent.local.Prefs;
import com.codeagent.local.*;

/**
 * 把「子智能体池」接到主循环上：主模型掌控全局，遇到需要专项能力的一段活，
 * 就派给对应角色的辅助模型去干，拿回结果再继续。
 *
 * 以前 ModelPool 只有自检和视频抽帧在调，reader / coder / planner 三个角色配了也没人用，
 * 等于空转。这个工具是那条链路的正式入口：主模型发一条 <<SUBAGENT: 角色 | 任务>>，
 * 系统就临时加载该角色的 gguf、跑完立刻卸载，把结果原样交回主模型。
 */
public class ToolSubAgent implements Tool {

    public String name() {
        return "SUBAGENT";
    }

    public String help() {
        return "<<SUBAGENT: 角色 | 任务说明>> 把一段细分任务交给专用小模型（reader 读长材料提炼 / "
                + "coder 写改代码 / planner 拆步骤 / vision 看画面）。只在自己干明显吃力时才派，简单问题别派。";
    }

    public int level() {
        return 1;
    }

    public String group() {
        return "协同";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        ModelPool pool = ModelPool.get(c.app);
        if (!pool.enabled()) {
            return "[工具结果 · SUBAGENT]\n设置页「子智能体池」的开关是关的，这次没有派活。"
                    + "要文字结果就自己回答，别告诉用户已经交给子模型了。";
        }
        String raw = arg == null ? "" : arg.trim();
        if (raw.length() == 0 && body != null) raw = body.trim();
        if (raw.length() == 0) return "[工具结果 · SUBAGENT]\n要写「角色 | 任务说明」。";

        String role = "";
        String task = raw;
        int sep = -1;
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if (ch == '|' || ch == '｜' || ch == ':' || ch == '：' || ch == ' ' || ch == '\n') {
                sep = i;
                break;
            }
        }
        if (sep > 0) {
            role = raw.substring(0, sep).trim().toLowerCase(java.util.Locale.US);
            task = raw.substring(sep + 1).trim();
        }
        if (body != null && body.trim().length() > 0 && !body.trim().equals(task)) {
            // 长材料一般写在代码块里，任务说明在指令行上：两个都要，顺序是先任务后材料
            task = task + "\n\n" + body.trim();
        }
        // 第三段是图片绝对路径：vision 角色必须带图才有意义，不带图直接告诉主模型别派
        String image = "";
        int bar = -1;
        for (int i = task.length() - 1; i >= 0; i--) {
            char ch = task.charAt(i);
            if (ch == '|' || ch == '｜') {
                bar = i;
                break;
            }
        }
        if (bar > 0) {
            String maybe = task.substring(bar + 1).trim();
            if (maybe.startsWith("/") || maybe.startsWith("file:")) {
                image = maybe.startsWith("file:") ? maybe.substring(5) : maybe;
                task = task.substring(0, bar).trim();
            }
        }
        if (!known(role)) {
            return "[工具结果 · SUBAGENT]\n角色必须是 reader / coder / planner / vision 之一，你给的是「"
                    + role + "」。";
        }
        if ("vision".equals(role) && image.length() == 0) {
            return "[工具结果 · SUBAGENT]\nvision 角色必须带图片路径，写法："
                    + "<<SUBAGENT: vision | 任务 | /绝对路径/图片.jpg>>。没有图片就别派 vision，自己回答。";
        }
        if (image.length() > 0 && !new java.io.File(image).isFile()) {
            return "[工具结果 · SUBAGENT]\n图片不存在或不可读：" + image;
        }
        String path = pool.pathFor(role);
        if (path == null || path.length() == 0) {
            return "[工具结果 · SUBAGENT]\n角色 " + role + " 还没有配模型（设置 → 子智能体池 里给它选一个 gguf）。"
                    + "这次没有派活，你自己回答，别说已经交给子模型。";
        }
        int maxTok = Math.max(64, c.prefs.i(Prefs.K_SUB_MAX_TOKENS, 512));
        c.note("🤖 " + role + " 子模型执行中…");
        String r = pool.runOnce(role, task, maxTok, "完成主模型派下来的这一项细分任务", image);
        return "[工具结果 · SUBAGENT]\n" + r;
    }

    private static boolean known(String role) {
        for (String r : ModelPool.ROLES) if (r.equals(role)) return true;
        return false;
    }
}
