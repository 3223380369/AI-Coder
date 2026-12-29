# -*- coding: utf-8 -*-
import io, sys, os
BASE = r'D:\codeagent\proj\java\com\codeagent\local'
def load(n):
    with io.open(os.path.join(BASE, n), 'r', encoding='utf-8') as f:
        return f.read()
def save(n, s):
    with io.open(os.path.join(BASE, n), 'w', encoding='utf-8', newline='') as f:
        f.write(s)
def rep(s, old, new, tag):
    c = s.count(old)
    if c != 1:
        print('FAIL[%s] count=%d' % (tag, c)); sys.exit(1)
    print('OK  [%s]' % tag)
    return s.replace(old, new)

# ---------- 20. 云端：不污染调用方数组；服务端不按流式回时要能兜住，不能静默返回空 ----------
s = load('RemoteClient.java')
s = rep(s,
'''                              float temp, int maxTokens, Sink sink) throws Exception {
        String url = base;''',
'''                              float temp, int maxTokens, Sink sink) throws Exception {
        // 复制一份再改：下面体积超限会 remove 最早的消息，以前直接动的是调用方传进来的数组，
        // 调用方后面再用这个数组就会莫名其妙少几条。
        messages = new JSONArray(messages == null ? "[]" : messages.toString());
        String url = base;''', 'remote-copy')

s = rep(s,
'''                StringBuilder sb = new StringBuilder();
                BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"));
                String line;
                long last = 0;
                while ((line = br.readLine()) != null) {
                    line = line.trim();
                    if (line.length() == 0) continue;
                    if (!line.startsWith("data:")) continue;''',
'''                StringBuilder sb = new StringBuilder();
                StringBuilder raw = new StringBuilder();
                int dataLines = 0;
                BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"));
                String line;
                long last = 0;
                while ((line = br.readLine()) != null) {
                    line = line.trim();
                    if (line.length() == 0) continue;
                    if (!line.startsWith("data:")) {
                        // 有些网关会忽略 stream 参数，直接回一整段普通 JSON。
                        // 以前这些行全被丢掉，最后返回空字符串，上层当成「模型没说话」，
                        // 用户看到的是空白回答，还查不出原因。
                        if (raw.length() < 200000) raw.append(line).append('\\n');
                        continue;
                    }
                    dataLines++;''', 'remote-raw')

s = rep(s,
'''                br.close();
                sink.onDelta(sb.toString());
                return sb.toString();''',
'''                br.close();
                if (sb.length() == 0) {
                    // 没收到任何增量：先试着把原始响应当普通 JSON 解析一次
                    String body = raw.length() > 0 ? raw.toString() : "{}";
                    try {
                        JSONObject o = new JSONObject(body);
                        JSONArray ch = o.optJSONArray("choices");
                        if (ch != null && ch.length() > 0) {
                            JSONObject c0 = ch.getJSONObject(0);
                            JSONObject msg = c0.optJSONObject("message");
                            String content = msg != null ? msg.optString("content", "")
                                    : c0.optString("text", "");
                            if (content.length() > 0) sb.append(content);
                        }
                    } catch (Throwable ignored) {
                    }
                    if (sb.length() == 0 && dataLines == 0) {
                        throw new Exception("网关既没按流式返回，也没给出可用的答案正文："
                                + Util.truncate(body, 200));
                    }
                }
                sink.onDelta(sb.toString());
                return sb.toString();''', 'remote-fallback')
save('RemoteClient.java', s)
print('done-part5b')
