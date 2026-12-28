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

    private TextToSpeech tts;
    private boolean ok = false;
    private float rate = 1.0f;
    private boolean speaking = false;
    private String engineInfo = "";
    private State state;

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
                        }

                        @Override
                        public void onError(String id) {
                            speaking = false;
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
        String clean = stripForSpeech(text);
        if (clean.trim().length() == 0) return false;
        try {
            Bundle p = new Bundle();
            tts.speak(clean, TextToSpeech.QUEUE_FLUSH, p, "ai-coder-" + System.currentTimeMillis());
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
        if (t.length() > 1200) t = t.substring(0, 1200) + "……后面还有内容，请看屏幕。";
        return t;
    }
}
