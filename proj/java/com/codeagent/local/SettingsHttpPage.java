package com.codeagent.local;

import android.content.Context;
import android.text.InputType;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * 设置里的「本地 API」整页：把手机上的模型开成接口给别的程序调。
 *
 * <p>带输入框的页面，搬的时候连保存逻辑一起搬——这是拆设置页最容易埋雷的地方：
 * 只搬界面、把保存留在原处，点保存会静默少存几项，而且不报错。
 * 所以这里自己持有端口、令牌、局域网开关三个控件，也自己负责把它们写回设置。
 */
final class SettingsHttpPage {

    interface Host {
        String httpCard();

        void onSave();
    }

    private final Context ctx;
    private final UiKit ui;
    private final Prefs prefs;
    private final Host host;

    private TextView httpCardView;
    private CheckBox httpCb;
    private EditText httpPortEt;
    private CheckBox httpLanCb;
    private EditText httpTokenEt;
    private TextView httpStatusTv;
    private EditText pcUrlEt;
    private EditText pcTokenEt;
    private TextView pcStatusTv;

    SettingsHttpPage(Context ctx, UiKit ui, Prefs prefs, Host host) {
        this.ctx = ctx;
        this.ui = ui;
        this.prefs = prefs;
        this.host = host;
    }

    /** 把这一页的控件值写回设置。界面没建过就什么都不写，避免拿空值覆盖用户原配置。 */
    void save() {
        if (httpCb != null) prefs.setB(Prefs.K_HTTP_ON, httpCb.isChecked());
        if (httpPortEt != null) prefs.setI(Prefs.K_HTTP_PORT, SettingRule.in(SettingsView.raw(httpPortEt), 11434, 1024, 65535));
        if (httpLanCb != null) prefs.setB(Prefs.K_HTTP_LAN, httpLanCb.isChecked());
        if (httpTokenEt != null) prefs.setStr(Prefs.K_HTTP_TOKEN, httpTokenEt.getText().toString().trim());
        if (pcUrlEt != null) prefs.setStr(Prefs.K_PC_URL, pcUrlEt.getText().toString().trim());
        if (pcTokenEt != null) prefs.setStr(Prefs.K_PC_TOKEN, pcTokenEt.getText().toString().trim());
    }
    LinearLayout build() {
        LinearLayout body = ui.newBody();
        body.addView(ui.groupLabel("本地 API 服务"));
        body.addView(ui.hint("把手机上的 GGUF 开成接口，别的程序（电脑、脚本、其他 App）就能直接调。"
                + "默认只监听 127.0.0.1；勾选下面的「允许局域网访问」后才对同网段开放，建议同时设访问令牌。"));
        httpCb = ui.check("启用 API 服务", prefs.b(Prefs.K_HTTP_ON, false));
        body.addView(httpCb);
        httpPortEt = ui.fieldGroup(body, "端口（Ollama 默认 11434）",
                String.valueOf(prefs.i(Prefs.K_HTTP_PORT, 11434)), InputType.TYPE_CLASS_NUMBER);
        httpLanCb = ui.check("允许局域网访问（0.0.0.0；令牌为空时外部请求一律拒绝）", prefs.b(Prefs.K_HTTP_LAN, false));
        body.addView(httpLanCb);
        httpTokenEt = ui.fieldGroup(body, "访问令牌（本机回环可留空；开放局域网时必须填，否则全拒）",
                prefs.str(Prefs.K_HTTP_TOKEN, ""), InputType.TYPE_CLASS_TEXT);
        body.addView(ui.hint("带 token 时：请求头加 Authorization: Bearer <token>，或在 URL 后加 ?token=<token>。"));
        LinearLayout tokRow = new LinearLayout(ctx);
        tokRow.setOrientation(LinearLayout.HORIZONTAL);
        tokRow.addView(ui.button("生成随机令牌", new OnClickListener() {
            @Override
            public void onClick(View v) {
                byte[] b = new byte[12];
                new java.security.SecureRandom().nextBytes(b);
                StringBuilder sb = new StringBuilder();
                for (byte x : b) sb.append(String.format("%02x", x));
                if (httpTokenEt != null) httpTokenEt.setText(sb.toString());
                Toast.makeText(ctx, "已生成，记得点底部保存", Toast.LENGTH_SHORT).show();
            }
        }));
        tokRow.addView(ui.button("复制令牌", new OnClickListener() {
            @Override
            public void onClick(View v) {
                String t = httpTokenEt == null ? "" : httpTokenEt.getText().toString().trim();
                if (t.length() == 0) {
                    Toast.makeText(ctx, "令牌是空的，先生成或填一个", Toast.LENGTH_SHORT).show();
                    return;
                }
                android.content.ClipboardManager cm =
                        (android.content.ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(android.content.ClipData.newPlainText("api_token", t));
                Toast.makeText(ctx, "令牌已复制到剪贴板", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(tokRow);
        httpStatusTv = ui.hint("当前状态：读取中…");
        body.addView(httpStatusTv);

        body.addView(ui.groupLabel("兼容的接口"));
        body.addView(ui.hint("GET  /api/tags · /api/version · /v1/models\n"
                + "POST /api/chat · /api/generate\n"
                + "POST /v1/chat/completions（OpenAI 格式）\n"
                + "请求会复用同一份已加载模型；App 内正在对话时会返回 503，不会两个请求抢一块内存。"));
        body.addView(ui.hint("电脑上验证：adb forward tcp:11434 tcp:11434，然后 curl http://127.0.0.1:11434/api/tags 。"
                + "日志在 files/debug_http.txt。"));

        body.addView(ui.groupLabel("连接卡（复制到别的设备上用）"));
        httpCardView = ui.hint(host.httpCard());
        body.addView(httpCardView);
        LinearLayout cardRow = new LinearLayout(ctx);
        cardRow.setOrientation(LinearLayout.HORIZONTAL);
        cardRow.addView(ui.button("刷新", new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (httpCardView != null) httpCardView.setText(host.httpCard());
            }
        }));
        cardRow.addView(ui.button("复制连接卡", new OnClickListener() {
            @Override
            public void onClick(View v) {
                String card = host.httpCard();
                android.content.ClipboardManager cm =
                        (android.content.ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(android.content.ClipData.newPlainText("ai_coder_card", card));
                Toast.makeText(ctx, "连接卡已复制，贴到电脑上的脚本或客户端里即可", Toast.LENGTH_LONG).show();
            }
        }));
        body.addView(cardRow);
        body.addView(ui.hint("令牌为空时，只要开了局域网监听，外部请求一律被拒——这是故意的：宁可连不上，"
                + "也不让同网段的人随便用你的模型。改完端口或令牌记得点底部保存，服务会按新配置重启。"));

        // ---------------------------------------------------------------- 电脑端
        body.addView(ui.groupLabel("电脑端（手机派视频任务给它）"));
        body.addView(ui.hint("手机本地只合成音乐；视频要让电脑出片。在电脑上：设置 → API 服务 → 启用，"
                + "勾选允许局域网、设一个令牌，然后把「电脑的 IP:端口」和令牌填到这里。"
                + "两边要在同一个 Wi-Fi 下，地址形如 http://192.168.1.20:11434。"));
        pcUrlEt = ui.fieldGroup(body, "电脑地址（形如 http://192.168.1.20:11434）",
                prefs.str(Prefs.K_PC_URL, ""), InputType.TYPE_TEXT_VARIATION_URI);
        pcTokenEt = ui.fieldGroup(body, "电脑访问令牌（和电脑上设的一致；没设就留空）",
                prefs.str(Prefs.K_PC_TOKEN, ""), InputType.TYPE_CLASS_TEXT);
        LinearLayout pcRow = new LinearLayout(ctx);
        pcRow.setOrientation(LinearLayout.HORIZONTAL);
        pcRow.addView(ui.button("🔌 测试电脑连接", new OnClickListener() {
            @Override
            public void onClick(View v) {
                testPc();
            }
        }));
        pcRow.addView(ui.button("把地址存下来", new OnClickListener() {
            @Override
            public void onClick(View v) {
                save();
                Toast.makeText(ctx, "已保存，接着点上面的「测试电脑连接」验证一下", Toast.LENGTH_SHORT).show();
            }
        }));
        body.addView(pcRow);
        pcStatusTv = ui.hint("还没测过。点上面的按钮，会真的去问一次电脑在不在。");
        body.addView(pcStatusTv);

        body.addView(ui.saveButton(new Runnable() { public void run() { host.onSave(); } }));
        return body;
    }

    /** 真的去问一次电脑：连得上、令牌对不对、能不能派视频任务，一次说清。 */
    private void testPc() {
        if (pcStatusTv == null) return;
        save();
        final String url = trimUrl(prefs.str(Prefs.K_PC_URL, ""));
        final String token = prefs.str(Prefs.K_PC_TOKEN, "");
        if (url.length() == 0) {
            pcStatusTv.setText("先填电脑地址，例如 http://192.168.1.20:11434");
            return;
        }
        pcStatusTv.setText("正在连 " + url + " …");
        new Thread(new Runnable() {
            @Override
            public void run() {
                String out;
                java.net.HttpURLConnection conn = null;
                try {
                    conn = (java.net.HttpURLConnection) new java.net.URL(url + "/health").openConnection();
                    conn.setConnectTimeout(6000);
                    conn.setReadTimeout(8000);
                    if (token != null && token.length() > 0) {
                        conn.setRequestProperty("Authorization", "Bearer " + token);
                    }
                    int code = conn.getResponseCode();
                    if (code == 401) {
                        out = "电脑在，但令牌不对（返回 401）。把电脑上「访问令牌」原样填到这里。";
                    } else if (code >= 400) {
                        out = "电脑在，但接口回了 HTTP " + code + "。确认电脑上装的是 AI 码匠并且开了 API 服务。";
                    } else {
                        out = "连上了。电脑的 API 服务可用，现在可以派视频任务（对话里说「生成一段视频…」）。"
                                + "视频会先在电脑上算，算完自动传回手机工作区。";
                    }
                } catch (Throwable t) {
                    String m = t.getMessage();
                    out = "连不上：" + (m == null ? t.toString() : m)
                            + "\n检查：电脑和手机是否同一个 Wi-Fi、电脑防火墙是否放行该端口、地址端口是否填对。";
                } finally {
                    if (conn != null) conn.disconnect();
                }
                final String text = out;
                pcStatusTv.post(new Runnable() {
                    @Override
                    public void run() {
                        pcStatusTv.setText(text);
                    }
                });
            }
        }, "pc-test").start();
    }

    private static String trimUrl(String s) {
        String t = s == null ? "" : s.trim();
        while (t.endsWith("/")) t = t.substring(0, t.length() - 1);
        if (t.length() > 0 && !t.startsWith("http://") && !t.startsWith("https://")) t = "http://" + t;
        return t;
    }

    /** Activity 启停服务后回填状态，让用户一眼看到「到底在不在跑」。 */
    void setStatus(String s) {
        if (httpStatusTv != null) httpStatusTv.setText("当前状态：" + s);
    }
}
