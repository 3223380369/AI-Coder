package com.codeagent.local;

import android.content.Context;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.Locale;

/**
 * 本地朗读：用系统 TTS 引擎（大多机型自带离线中文语音包，不需要再塞模型）。
 * 设置里能开关、调语速，换 32G 机器也一样用，不绑硬件。
 */
public class Tts {

    public interface State {
        void onTtsReady(boolean ok, String engineInfo);
    }

    /** 一段话念完（或出错停下）时回调，免按键对话靠它接下一轮。 */
    public interface OnDone {
        void onSpeakDone();
    }

    private TextToSpeech tts;
    // 这两个字段会被 TTS 引擎的回调线程写、被界面线程读，必须让改动立即可见；
    // 不加的话可能出现「嘴里已经在念了，界面还以为没开始」，全双工监听就起不来。
    private volatile boolean ok = false;
    private float rate = 1.0f;
    private volatile boolean speaking = false;
    private String engineInfo = "";
    private State state;
    private volatile OnDone done;
    private volatile int maxChars = 1200;
    private final android.os.Handler ui =
            new android.os.Handler(android.os.Looper.getMainLooper());

    public void setOnDone(OnDone d) {
        done = d;
    }

    /** 朗读字数上限：0 表示不截断（长答案全念）。 */
    public void setMaxChars(int n) {
        maxChars = Math.max(0, n);
    }

    public Tts(Context ctx, State s) {
        this.state = s;
        tts = new TextToSpeech(ctx.getApplicationContext(), new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                ok = status == TextToSpeech.SUCCESS;
                if (ok) {
                    try {
                        int r = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) {
                            tts.setLanguage(Locale.getDefault());
                        }
                        tts.setSpeechRate(rate);
                    } catch (Throwable ignored) {
                    }
                    try {
                        String e = tts.getDefaultEngine();
                        engineInfo = "引擎：" + (e == null ? "系统默认" : e) + " · 中文" + (isChinese() ? "可用" : "可能缺语音包");
                    } catch (Throwable t) {
                        engineInfo = "引擎信息不可读";
                    }
                } else {
                    engineInfo = "TTS 初始化失败（status=" + status + "）";
                }
                try {
                    tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                        @Override
                        public void onStart(String id) {
                            speaking = true;
                        }

                        @Override
                        public void onDone(String id) {
                            speaking = false;
                            fireDone();
                        }

                        @Override
                        public void onError(String id) {
                            speaking = false;
                            fireDone();
                        }
                    });
                } catch (Throwable ignored) {
                }
                State st = state;
                if (st != null) st.onTtsReady(ok, engineInfo);
            }
        });
    }

    private boolean isChinese() {
        try {
            return tts != null && tts.isLanguageAvailable(Locale.SIMPLIFIED_CHINESE)
                    >= TextToSpeech.LANG_AVAILABLE;
        } catch (Throwable t) {
            return false;
        }
    }

    public boolean isReady() {
        return ok && tts != null;
    }

    public String info() {
        return engineInfo;
    }

    public boolean isSpeaking() {
        return speaking;
    }

    /** 念完通知一律回主线程，调用方可以直接改界面。 */
    private void fireDone() {
        final OnDone d = done;
        if (d == null) return;
        ui.post(new Runnable() {
            @Override
            public void run() {
                try {
                    d.onSpeakDone();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    public void setRate(float r) {
        rate = Math.max(0.5f, Math.min(2.5f, r));
        if (tts != null) {
            try {
                tts.setSpeechRate(rate);
            } catch (Throwable ignored) {
            }
        }
    }

    public float rate() {
        return rate;
    }

    /** 朗读；返回 false 表示没念（未就绪/空文本）。 */
    public boolean speak(String text) {
        if (!isReady() || text == null) return false;
        String clean = stripForSpeech(text, maxChars);
        if (clean.trim().length() == 0) return false;
        try {
            Bundle p = new Bundle();
            int rc = tts.speak(clean, TextToSpeech.QUEUE_FLUSH, p,
                    "ai-coder-" + System.currentTimeMillis());
            if (rc != TextToSpeech.SUCCESS) return false;
            // 立刻标成“正在念”：引擎的 onStart 是异步回调，晚几十毫秒才来。
            // 不先置位的话，调用方紧接着判断「现在是不是在念」会拿到 false，
            // 全双工监听就永远开不起来（说话打断等于没做）。
            speaking = true;
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public void stop() {
        if (tts != null) {
            try {
                tts.stop();
            } catch (Throwable ignored) {
            }
        }
        speaking = false;
    }

    public void shutdown() {
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Throwable ignored) {
            }
            tts = null;
        }
        ok = false;
    }

    /** 念之前把 Markdown 噪音去掉：代码块、表格分隔、链接括号，念出来才不别扭。 */
    static String stripForSpeech(String s) {
        return stripForSpeech(s, 1200);
    }

    /** maxChars = 0 表示不截断；否则念到上限就收尾并提示看屏幕。 */
    static String stripForSpeech(String s, int maxChars) {
        String t = s;
        t = t.replaceAll("```[\\s\\S]*?```", " 代码块略过。 ");
        t = t.replaceAll("`[^`]*`", "");
        t = t.replaceAll("!\\[[^\\]]*\\]\\([^)]*\\)", "");
        t = t.replaceAll("\\[([^\\]]*)\\]\\([^)]*\\)", "$1");
        t = t.replaceAll("(?m)^#{1,6}\\s*", "");
        t = t.replaceAll("(?m)^\\s*[-*+]\\s+", "");
        t = t.replaceAll("(?m)^\\s*\\d+\\.\\s+", "");
        t = t.replaceAll("\\*\\*", "");
        t = t.replaceAll("[|]{2,}", "，");
        t = t.replaceAll("\\n{3,}", "\n\n");
        if (maxChars > 0 && t.length() > maxChars) t = t.substring(0, maxChars) + "……后面还有内容，请看屏幕。";
        return t;
    }
}
