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

s = load('AgentProbe.java')

# ---------- 54. 视觉自检的超时跟着设置走 ----------
s = rep(s,
'''        long idleLimit = 150000L;   // 纯 CPU 上图片编码 + 预填常常 30–90s，30s 就掐会误判成“没输出”
        long totalLimit = 240000L;''',
'''        // 以前写死「空闲 150 秒 / 总量 240 秒」。慢机型上图片编码 + 预填本来就要几分钟，
        // 一到点就判「没输出」，把能用的设备误判成坏。
        // 现在跟设置里的生成超时走；那里是 0（不设上限）时给一个兜底值，并在日志里写明。
        int setMs = tuning.genTimeoutMs();
        long totalLimit = setMs > 0 ? setMs : 600000L;
        long idleLimit = totalLimit;''', 'probe-vision-timeout')
s = rep(s,
'''                log.append("结论：240s 还没跑完，已中止（换更小的图或关掉视觉）\\n");''',
'''                log.append("结论：").append(totalLimit / 1000)
                        .append("s 还没跑完，已中止（换更小的图、关掉视觉，或把设置里的生成超时调大）\\n");''', 'probe-total-msg')
s = rep(s,
'''                log.append("结论：150s 内没有任何新 token（图片编码可能卡住或内存不足）\\n");''',
'''                log.append("结论：").append(totalLimit / 1000)
                        .append("s 内没有等到新 token（图片编码可能卡住或内存不足；慢机器可以把生成超时调大再试）\\n");''', 'probe-idle-msg')

# ---------- 55. 视频逐帧描述也别用写死的 120 秒 ----------
s = rep(s,
'''                        long deadline = t + 120000L;''',
'''                        long deadline = t + (tuning.genTimeoutMs() > 0 ? tuning.genTimeoutMs() : 300000L);''', 'probe-video-timeout')
save('AgentProbe.java', s)
print('done-part16')
