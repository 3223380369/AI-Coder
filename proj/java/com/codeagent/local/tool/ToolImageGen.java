package com.codeagent.local.tool;


import com.codeagent.local.Prefs;
import com.codeagent.local.*;

import org.json.JSONObject;

import java.io.File;

/**
 * 文生图：手机本地扩散（stable-diffusion.cpp）优先，本地跑不动才按设置走在线通道。
 *
 * <p>为什么要单独有这个工具：以前只有 {@link ToolImageEdit}（改已有图），
 * 「生成一张图」压根没有工具可用。模型面对这种请求只能说一句「我来为您生成一张…」，
 * 然后什么都没有——能力卡上还写着「本地出图 已就绪 · sd-v1-5…」，
 * 用户点下去既没有图、文件夹里也找不到。现在补上真链路：真跑引擎、真出文件、
 * 并把成品另存到相册（MediaStore 的 Pictures/AI码匠），回执照实说走了哪条路。</p>
 */
public class ToolImageGen implements Tool {

    public String name() {
        return "IMAGE";
    }

    public String help() {
        String what;
        try {
            android.content.Context ac = App.ctx();
            Prefs p = ac == null ? null : new Prefs(ac);
            File m = p == null ? null : ImageLocal.model(p);
            if (m != null && ImageLocal.available(p)) {
                what = "这台手机已装本地扩散模型 " + m.getName()
                        + "，发这条就在手机本地真跑（不联网），出图几十秒到几分钟";
            } else {
                String why = p == null ? "没有上下文" : ImageLocal.ready(p);
                what = "本机本地扩散现在不可用（" + why + "），会按设置里的出图引擎走在线通道";
            }
        } catch (Throwable t) {
            what = "按设置里的出图引擎跑";
        }
        return "<<IMAGE: 描述>> 生成一张图片，存进工作区并把成品另存到相册「AI码匠」。" + what + "。"
                + "描述里写清画面主体、环境、光线、风格、构图，例如「阴天废弃医院走廊，冷绿色灯光，颗粒感，恐怖氛围」；"
                + "要改尺寸可以在正文给 json {\"prompt\":\"…\",\"w\":768,\"h\":768}。"
                + "生成完只照回执说文件名、尺寸、走的哪条路，不要另编文件名或 pretending 画过。";
    }

    public int level() {
        return 2;
    }

    public String group() {
        return "媒体";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        // 出图会往磁盘写文件，跟「允许 AI 动文件」是同一道闸门，关掉就明确拒绝
        if (!c.prefs.b(Prefs.K_TOOL_WRITE, true)) {
            return "[工具结果 · IMAGE 已被设置关掉]\n设置页「生成与媒体」里把「允许 AI 动文件（写、改、移动、删除、生成图片）」"
                    + "关掉了，所以这次不生成图片。要文字方案可以直接讲。";
        }

        String prompt = arg == null ? "" : arg.trim();
        int w = 0;
        int h = 0;
        if (body != null && body.trim().startsWith("{")) {
            try {
                JSONObject j = Tools.json(body);
                if (j.has("prompt")) prompt = j.optString("prompt", prompt).trim();
                w = j.optInt("w", 0);
                h = j.optInt("h", 0);
            } catch (Throwable ignored) {
            }
        } else if (prompt.length() == 0 && body != null) {
            prompt = body.trim();
        }
        if (prompt.length() == 0) {
            return "[工具结果 · IMAGE]\n要给一段画面描述，例如「雨夜霓虹小巷，湿地面反光，电影感」。" ;
        }

        // 尺寸：用户没指定就用设置里的；指定了才临时套用（生成完还原，不污染设置）
        int oldW = c.prefs.i(Prefs.K_IMAGE_W, 0);
        int oldH = c.prefs.i(Prefs.K_IMAGE_H, 0);
        boolean restore = false;
        try {
            if (w > 0 || h > 0) {
                if (w > 0) c.prefs.setI(Prefs.K_IMAGE_W, ImageLocal.align(w, 512));
                if (h > 0) c.prefs.setI(Prefs.K_IMAGE_H, ImageLocal.align(h, 512));
                restore = true;
            }
            c.note("🖼 正在出图（本机能跑就跑本地扩散，跑不动才走在线通道，慢一点别急）…");
            ImageGen.Result r = ImageGen.generate(c.ws, c.prefs, prompt);
            if (r == null) {
                return "[工具结果 · IMAGE 失败]\n出图没有返回结果。";
            }
            if (!r.ok) {
                return "[工具结果 · IMAGE 失败]\n这次没有生成图片。原因："
                        + (r.error == null || r.error.length() == 0 ? "引擎没有给出原因" : r.error)
                        + "\n（本地扩散要模型文件就位；在线通道要联网。改设置后再说一次就行。）";
            }
            File f = c.ws.resolve(r.file);
            String kb = String.valueOf(Math.max(1, (f == null ? r.bytes : f.length()) / 1024));
            String pub = "";
            if (f != null && f.isFile()) {
                pub = Util.exportPublic(f);
            }
            String where = "local".equals(r.via) ? "手机本地扩散模型（sd.cpp）" : "在线出图通道";
            StringBuilder sb = new StringBuilder();
            sb.append("[工具结果 · IMAGE ").append(c.rel(f)).append("]\n")
                    .append("已生成图片：").append(r.file).append('\n')
                    .append("走的是：").append(where).append('\n')
                    .append("文件 ").append(kb).append(" KB");
            if (r.note != null && r.note.length() > 0) sb.append(" · ").append(r.note);
            sb.append('\n');
            if (pub.length() > 0) {
                sb.append("另存到相册/文件管理器可见的位置：").append(pub).append('\n');
            } else {
                sb.append("注意：这次没能另存到相册（可能系统存储满了或媒体库拒绝写入），")
                        .append("图片仍在 App 工作区里，可在「代码」页看到。\n");
            }
            sb.append("描述：").append(prompt).append('\n')
                    .append("说明：这是真的生成了文件，文件名和体积照抄即可，不要另外编。");
            return sb.toString();
        } finally {
            if (restore) {
                c.prefs.setI(Prefs.K_IMAGE_W, oldW);
                c.prefs.setI(Prefs.K_IMAGE_H, oldH);
            }
        }
    }
}
