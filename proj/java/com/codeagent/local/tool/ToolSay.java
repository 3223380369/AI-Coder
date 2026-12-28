package com.codeagent.local.tool;

import com.codeagent.local.*;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.io.File;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * 把文字合成成音频文件存进工作区（用手机自带的语音引擎，离线可用）。
 * 这不是"念给你听"，是真的落一个音频文件，能发给别人。
 */
public class ToolSay implements Tool {

    public String name() {
        return "SAY";
    }

    public String help() {
        return "<<SAY: 要读的文字>> 合成一段语音文件存进工作区，例如 <<SAY: 今天的任务已经完成>>；"
                + "要改语速在设置页调，不要自己编文件名";
    }

    public int level() {
        return 2;
    }

    public String group() {
        return "媒体";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        if (!c.prefs.toolSayOn()) {
            return "[工具结果 · SAY 已被设置关掉]\n设置页「生成与媒体」里把「允许 AI 生成语音文件」关掉了，"
                    + "所以这次不合成。要文字就行，别提语音文件。";
        }
        String text = arg == null ? "" : arg.trim();
        if (text.length() == 0 && body != null) text = body.trim();
        if (text.length() == 0) return "[工具结果 · SAY]\n要给要读的文字。";

        // 一次能合成多少字不再写死 600：跟「朗读字数上限」同一个设置项，
        // 用户想让 AI 念长段就调大（0 表示不限），没人愿意被一刀切到 600 字。
        int max = c.prefs.i(Prefs.K_TTS_MAX_CHARS, 1200);
        if (max <= 0) max = Integer.MAX_VALUE;
        if (text.length() > max) {
            return "[工具结果 · SAY]\n一次最多合成 " + max + " 字（设置里「朗读字数上限」），你给了 "
                    + text.length() + " 字。请分段，或先把上限调大，或直接用文字回答。";
        }

        // 秒级时间戳会撞：同一秒合成两段，第二个把第一个覆盖掉，看起来像少生成了一个。
        File out = c.uniqueFile("语音_", ".wav");
        if (out == null) return "[工具结果 · SAY]\n输出路径不合法。";
        String name = c.rel(out);
        c.note("🔊 正在合成语音…");

        final CountDownLatch initLatch = new CountDownLatch(1);
        final CountDownLatch doneLatch = new CountDownLatch(1);
        final boolean[] inited = {false};
        final String[] err = {null};

        TextToSpeech tts = new TextToSpeech(c.app, new TextToSpeech.OnInitListener() {
            public void onInit(int status) {
                inited[0] = status == TextToSpeech.SUCCESS;
                initLatch.countDown();
            }
        });

        try {
            if (!initLatch.await(20, TimeUnit.SECONDS)) {
                return "[工具结果 · SAY 失败]\n语音引擎 20 秒内没准备好，这台机子可能没有可用的语音合成。";
            }
            if (!inited[0]) {
                return "[工具结果 · SAY 失败]\n手机没装可用的语音合成引擎（系统设置→无障碍→文字转语音 里装一个中文引擎）。";
            }

            try {
                int lr = tts.setLanguage(Locale.CHINA);
                if (lr == TextToSpeech.LANG_MISSING_DATA || lr == TextToSpeech.LANG_NOT_SUPPORTED) {
                    err[0] = "引擎没有中文语音包（系统设置→无障碍→文字转语音 里装一个中文引擎）";
                }
            } catch (Throwable ignored) {
            }
            if (err[0] != null) return "[工具结果 · SAY 失败]\n" + err[0];
            float rate = c.prefs.ttsRate();
            if (rate > 0) tts.setSpeechRate(rate);

            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                public void onStart(String id) {
                }

                public void onDone(String id) {
                    doneLatch.countDown();
                }

                @Deprecated
                public void onError(String id) {
                    err[0] = "引擎报错";
                    doneLatch.countDown();
                }

                public void onError(String id, int code) {
                    err[0] = "引擎报错（代码 " + code + "）";
                    doneLatch.countDown();
                }
            });

            android.os.Bundle params = new android.os.Bundle();
            params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, "codeagent_say");
            if (out.exists()) out.delete();   // 引擎不接受已存在的目标文件
            int r = tts.synthesizeToFile(text, params, out, "codeagent_say");
            if (r != TextToSpeech.SUCCESS) {
                return "[工具结果 · SAY 失败]\n引擎拒绝了这次合成（返回 " + r + "）。";
            }
            if (!doneLatch.await(90, TimeUnit.SECONDS)) {
                return "[工具结果 · SAY 失败]\n等了 90 秒还没合成完，已放弃。文字可以用，声音出不来。";
            }
            if (err[0] != null) return "[工具结果 · SAY 失败]\n" + err[0];
            if (!out.exists() || out.length() < 1000) {
                return "[工具结果 · SAY 失败]\n合成结束但文件是空的，这台机子的语音引擎可能只是个空壳。";
            }
            return "[工具结果 · SAY " + name + "]\n已生成语音文件：" + name
                    + "（" + Math.max(1, out.length() / 1024) + " KB，共 " + text.length() + " 字）。"
                    + "\n把文件名告诉用户，文件在工作区里可以试听或分享。";
        } finally {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Throwable ignored) {
            }
        }
    }
}
