package com.codeagent.local;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.media.audiofx.AcousticEchoCanceler;
import android.media.audiofx.NoiseSuppressor;

/**
 * 全双工监听：朗读的同时一直开着麦克风，检测到用户开口就立刻打断朗读。
 *
 * <p>半双工的做法是「念的时候不听，念完再听」，用户想插话只能等，等待感很明显。
 * 全双工的关键不是「同时开麦」——那样会把自己的声音录进去——而是三件事：
 * <ol>
 *   <li>用带回声消除的采集源（优先语音通信源，其次麦克风），并显式挂上系统回声消除；</li>
 *   <li>用「突然变响」而不是「比门限响」来判定人声：扬声器的稳定回声不会突然变响；</li>
 *   <li>连续命中一小段时间才认，单次咔哒声、桌子响都不算。</li>
 * </ol>
 *
 * <p>回声消除在不同机型上效果差别很大，所以门槛、倍数、持续时间都留了口子，
 * 界面上能调；效果最终以真机为准，不能只凭代码就写「可用」。
 */
public class Duplex {

    public interface BargeIn {
        /** 判定用户开口了（在主线程回调）。调用方负责停朗读、开录音。 */
        void onBargeIn();
    }

    private AudioRecord rec;
    private AcousticEchoCanceler aec;
    private NoiseSuppressor ns;
    private Thread thread;
    private volatile boolean running = false;
    private volatile String err = "";
    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());

    /** 当前是否在监听（朗读期间为 true）。 */
    public boolean isListening() {
        return running;
    }

    public String lastError() {
        return err == null ? "" : err;
    }

    /** 回声消除在当前机型上到底挂上没有：true / false，界面据此提示用户。 */
    public boolean aecOn() {
        return aec != null;
    }

    /**
     * 开始监听。
     *
     * @param threshold   人声门限（0–1 的均方根比），和录音用的是同一个档位换算
     * @param triggerMs   连续命中多久才认（默认 350 毫秒）
     * @param burstFactor 比最近底噪高多少倍才算「突然变响」（默认 2.2）
     * @param cb          判定成功后的回调
     */
    public boolean start(Context ctx, float threshold, int triggerMs, float burstFactor, BargeIn cb) {
        if (running) return true;
        err = "";
        final float thr = threshold <= 0f ? 0.012f : threshold;
        final int need = Math.max(120, triggerMs);
        final float burst = burstFactor <= 1f ? 2.2f : burstFactor;
        final BargeIn callback = cb;
        int rate = AudioDecode.TARGET_RATE;
        int minBuf;
        try {
            minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT);
        } catch (Throwable t) {
            err = "设备不支持 16k 单声道采集：" + t;
            return false;
        }
        if (minBuf <= 0) {
            err = "采集缓冲拿不到（minBuffer=" + minBuf + "）";
            return false;
        }
        // 先试语音通信源（多数机型这个源才带硬件回声消除），不行退回普通麦克风
        int[] sources = {MediaRecorder.AudioSource.VOICE_COMMUNICATION, MediaRecorder.AudioSource.MIC};
        for (int src : sources) {
            try {
                rec = new AudioRecord(src, rate, AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT, Math.max(minBuf * 2, 4096));
            } catch (Throwable t) {
                rec = null;
            }
            if (rec != null && rec.getState() == AudioRecord.STATE_INITIALIZED) break;
            if (rec != null) {
                try {
                    rec.release();
                } catch (Throwable ignored) {
                }
                rec = null;
            }
        }
        if (rec == null) {
            err = "麦克风被占用或没有权限，开不了全双工";
            return false;
        }
        int sid = 0;
        try {
            sid = rec.getAudioSessionId();
        } catch (Throwable ignored) {
        }
        try {
            if (AcousticEchoCanceler.isAvailable()) {
                aec = AcousticEchoCanceler.create(sid);
                if (aec != null) aec.setEnabled(true);
            }
        } catch (Throwable ignored) {
        }
        try {
            if (NoiseSuppressor.isAvailable()) {
                ns = NoiseSuppressor.create(sid);
                if (ns != null) ns.setEnabled(true);
            }
        } catch (Throwable ignored) {
        }
        running = true;
        thread = new Thread(new Runnable() {
            @Override
            public void run() {
                loop(thr, need, burst, callback);
            }
        }, "duplex-listen");
        thread.start();
        App.append("debug_audio.txt", "[全双工] 开听 · 门限 " + thr + " · 连续 " + need
                + "ms · 突变倍数 " + burst + " · 回声消除=" + (aec != null));
        return true;
    }

    private void loop(float thr, int need, float burst, BargeIn cb) {
        final int bufSamples = 1600;   // 100ms
        short[] buf = new short[bufSamples];
        // 底噪跟随：慢慢上升、快速下降，避免一直很吵的环境把门槛顶高
        float floor = 0.004f;
        int voiced = 0;
        try {
            rec.startRecording();
            int deadReads = 0;
            while (running) {
                int n = rec.read(buf, 0, buf.length);
                if (n <= 0) {
                    // 设备被抢占时 read 会一直返回负值，不能空转
                    if (++deadReads > 20) {
                        err = "监听读不到数据（麦克风被占用），已停止";
                        break;
                    }
                    try {
                        Thread.sleep(50);
                    } catch (InterruptedException ignored) {
                    }
                    continue;
                }
                deadReads = 0;
                double sum = 0;
                for (int i = 0; i < n; i++) {
                    double s = buf[i];
                    sum += s * s;
                }
                float rms = (float) (Math.sqrt(sum / Math.max(1, n)) / 32768.0);
                boolean loud = rms >= thr && rms >= floor * burst;
                if (rms < floor) {
                    // 环境变安静了：快速跟下来，门槛跟着降，小声说话也能被听见
                    floor = floor * 0.85f + rms * 0.15f;
                } else if (rms < floor * 1.8f) {
                    // 比底噪略高：环境噪声的自然波动，慢慢跟上去，
                    // 否则环境变吵之后门槛太低会一直误触发
                    floor = floor * 0.995f + rms * 0.005f;
                }
                // 明显高于底噪（真有人说话、或是朗读的余音）：一点都不跟。
                // 以前这里是无条件慢跟随，朗读持续几十秒就会把底噪慢慢顶到人声电平，
                // 于是「一开口就停下朗读」再也判不出来。
                if (floor < 0.002f) floor = 0.002f;
                if (loud) {
                    voiced += (int) (n * 1000L / AudioDecode.TARGET_RATE);
                } else {
                    // 允许中间有极短的断点，但整体要连续
                    voiced = Math.max(0, voiced - 60);
                }
                if (voiced >= need) {
                    voiced = 0;
                    running = false;
                    final BargeIn c = cb;
                    if (c != null) {
                        main.post(new Runnable() {
                            @Override
                            public void run() {
                                try {
                                    c.onBargeIn();
                                } catch (Throwable ignored) {
                                }
                            }
                        });
                    }
                    break;
                }
            }
        } catch (Throwable t) {
            err = "监听中断：" + t;
        } finally {
            release();
        }
    }

    public void stop() {
        running = false;
        Thread t = thread;
        thread = null;
        if (t != null) {
            try {
                t.join(1200);
            } catch (InterruptedException ignored) {
            }
            if (t.isAlive()) {
                // 线程还卡在底层读取里：这时候再去 release 正在用的录音器会直接把进程打崩。
                // 交给它自己的 finally 收尾，这里直接返回。
                return;
            }
        }
        release();
    }

    private void release() {
        running = false;
        try {
            if (aec != null) {
                aec.setEnabled(false);
                aec.release();
            }
        } catch (Throwable ignored) {
        }
        aec = null;
        try {
            if (ns != null) {
                ns.setEnabled(false);
                ns.release();
            }
        } catch (Throwable ignored) {
        }
        ns = null;
        try {
            if (rec != null && rec.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                rec.stop();
            }
        } catch (Throwable ignored) {
        }
        try {
            if (rec != null) rec.release();
        } catch (Throwable ignored) {
        }
        rec = null;
    }
}
