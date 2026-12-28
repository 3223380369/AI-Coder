package com.codeagent.local;

import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * 录音：16kHz / 单声道 / 16bit，直接存成临时 WAV（whisper 要的就是这个采样率，省一次重采样）。
 * 录的时候把音量推给 UI，让人看得见"在听"。
 */
public class Recorder {

    public interface Level {
        void onLevel(float rms, int seconds);
    }

    private AudioRecord rec;
    private Thread thread;
    private volatile boolean running = false;
    private File outFile;
    private Level level;
    private int maxSeconds = 120;
    private volatile int seconds = 0;
    private volatile float lastRms = 0f;
    private String err = "";

    // 自动断句（免按键语音）：连续安静够久就自己收尾，不用用户再点一下。
    private volatile int silenceLimitMs = 0;
    private volatile float silenceThreshold = 0.012f;
    private volatile int silenceMs = 0;
    private volatile int voicedMs = 0;
    private volatile boolean silenceFired = false;
    private volatile Runnable onSilence;
    /** 录音线程不能自己 join 自己，所以「说完了」一律投回主线程再处理。 */
    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());

    /** 自动断句回调：真正判定「说完了」时在主线程外的录音线程里调一次，调用方自己切线程。 */
    public void setSilenceRule(int limitMs, float threshold, Runnable onAutoStop) {
        silenceLimitMs = Math.max(0, limitMs);
        silenceThreshold = threshold <= 0f ? 0.012f : threshold;
        silenceMs = 0;
        voicedMs = 0;
        silenceFired = false;
        onSilence = onAutoStop;
    }

    /** 这段时间里到底有没有人说话（用于判断「全是噪音，别送去识别」）。 */
    public boolean hadVoice() {
        return voicedMs >= 300;
    }

    public int voicedMs() {
        return voicedMs;
    }

    public boolean isRecording() {
        return running;
    }

    public int seconds() {
        return seconds;
    }

    public float lastRms() {
        return lastRms;
    }

    public File file() {
        return outFile;
    }

    public String lastError() {
        return err;
    }

    /** 开始录音；失败返回 false，原因见 lastError()。 */
    public boolean start(final File dest, int maxSec, Level l) {
        if (running) return true;
        err = "";
        // 以前压死在 600 秒（10 分钟），长会议根本录不下来。现在由调用方/设置给。
        maxSeconds = Math.max(5, maxSec);
        level = l;
        seconds = 0;
        lastRms = 0f;
        silenceMs = 0;
        voicedMs = 0;
        silenceFired = false;
        outFile = dest;
        final int minBuf = AudioRecord.getMinBufferSize(AudioDecode.TARGET_RATE,
                AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        if (minBuf <= 0) {
            err = "设备不支持 16kHz 单声道录音（minBuffer=" + minBuf + "）";
            return false;
        }
        try {
            rec = new AudioRecord(MediaRecorder.AudioSource.MIC, AudioDecode.TARGET_RATE,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
                    Math.max(minBuf * 2, 4096));
        } catch (Throwable t) {
            err = "录音器创建失败：" + t;
            return false;
        }
        if (rec == null || rec.getState() != AudioRecord.STATE_INITIALIZED) {
            err = "录音器初始化失败（可能被别的 App 占用或没给麦克风权限）";
            if (rec != null) rec.release();
            rec = null;
            return false;
        }
        running = true;
        thread = new Thread(new Runnable() {
            @Override
            public void run() {
                loop();
            }
        }, "recorder");
        thread.start();
        return true;
    }

    private void loop() {
        final int bufSamples = 1600;   // 100ms
        short[] buf = new short[bufSamples];
        long total = 0;
        OutputStream out = null;
        try {
            out = new FileOutputStream(outFile);
            out.write(wavHeader(0));
            rec.startRecording();
            int deadReads = 0;
            int tick = 0;
            while (running) {
                int n = rec.read(buf, 0, buf.length);
                if (n <= 0) {
                    // 设备被别的应用抢占、或耳机拔掉时 read 会一直返回负值。
                    // 这里不能 continue 空转，否则这颗线程会满负荷空跑（还一直占着麦克风）。
                    if (++deadReads > 20) {
                        err = "录音器读不到数据（可能被别的应用占用麦克风），已停止";
                        break;
                    }
                    try {
                        Thread.sleep(50);
                    } catch (InterruptedException ignored) {
                    }
                    continue;
                }
                deadReads = 0;
                byte[] b = new byte[n * 2];
                double sum = 0;
                for (int i = 0; i < n; i++) {
                    int s = buf[i];
                    sum += (double) s * s;
                    b[i * 2] = (byte) (s & 0xFF);
                    b[i * 2 + 1] = (byte) ((s >> 8) & 0xFF);
                }
                out.write(b);
                total += n;
                lastRms = (float) Math.sqrt(sum / Math.max(1, n)) / 32768f;
                // 自动断句：每 100 毫秒判一次「这一块是人声还是安静」
                int blockMs = (int) (n * 1000L / AudioDecode.TARGET_RATE);
                if (lastRms >= silenceThreshold) {
                    voicedMs += blockMs;
                    silenceMs = 0;
                } else if (voicedMs > 0) {
                    silenceMs += blockMs;
                }
                if (silenceLimitMs > 0 && !silenceFired && voicedMs >= 300
                        && silenceMs >= silenceLimitMs) {
                    silenceFired = true;
                    // 先停采集，再把回调投到主线程：回调里会调 stop()，不能在录音线程里自己等自己
                    running = false;
                    final Runnable cb = onSilence;
                    if (cb != null) {
                        main.post(new Runnable() {
                            @Override
                            public void run() {
                                cb.run();
                            }
                        });
                    }
                }
                int sec = (int) (total / AudioDecode.TARGET_RATE);
                if (sec != seconds) {
                    seconds = sec;
                }
                // 音量每 200 毫秒推一次，界面上的麦克风按钮才会跟着声音亮暗；
                // 太密会让主线程排队，太疏看着像没在录。
                if (++tick >= 2) {
                    tick = 0;
                    final Level l = level;
                    if (l != null) l.onLevel(lastRms, seconds);
                }
                if (seconds >= maxSeconds) break;
            }
        } catch (Throwable t) {
            err = "录音中断：" + t;
        } finally {
            try {
                if (out != null) out.close();
            } catch (Throwable ignored) {
            }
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
            running = false;
            patchHeader(outFile, (int) (total * 2));
            final Level l = level;
            if (l != null) l.onLevel(0f, seconds);
        }
    }

    /**
     * 停止录音。返回 true 表示录音线程在两次等待后仍然没退出——这时候文件可能还在被写，
     * 调用方不能立刻当作“录完了”去读它。以前 join 3 秒后不管线程死活都直接返回，
     * 长录音/系统卡顿时会出现「转写少一截」和「文件头长度对不上」。
     */
    public boolean stop() {
        running = false;
        Thread t = thread;
        if (t == null) return false;
        try {
            t.join(3000);
        } catch (InterruptedException ignored) {
        }
        if (t.isAlive()) {
            // 线程多半卡在 AudioRecord.read 里：把录音停掉让 read 立刻返回，再等一轮
            try {
                if (rec != null && rec.getRecordingState() == AudioRecord.RECORDSTATE_RECORDING) {
                    rec.stop();
                }
            } catch (Throwable ignored) {
            }
            try {
                t.join(3000);
            } catch (InterruptedException ignored) {
            }
        }
        boolean alive = t.isAlive();
        if (!alive) thread = null;
        else App.append("debug_audio.txt", "[录音] stop 后线程仍未退出，文件可能还在写：" + outFile);
        return alive;
    }

    private static byte[] wavHeader(int dataLen) {
        byte[] h = new byte[44];
        int rate = AudioDecode.TARGET_RATE;
        h[0] = 'R'; h[1] = 'I'; h[2] = 'F'; h[3] = 'F';
        putInt(h, 4, 36 + dataLen);
        h[8] = 'W'; h[9] = 'A'; h[10] = 'V'; h[11] = 'E';
        h[12] = 'f'; h[13] = 'm'; h[14] = 't'; h[15] = ' ';
        putInt(h, 16, 16);
        h[20] = 1; h[21] = 0;
        h[22] = 1; h[23] = 0;
        putInt(h, 24, rate);
        putInt(h, 28, rate * 2);
        h[32] = 2; h[33] = 0;
        h[34] = 16; h[35] = 0;
        h[36] = 'd'; h[37] = 'a'; h[38] = 't'; h[39] = 'a';
        putInt(h, 40, dataLen);
        return h;
    }

    private static void patchHeader(File f, int dataLen) {
        if (f == null || !f.exists()) return;
        try {
            java.io.RandomAccessFile raf = new java.io.RandomAccessFile(f, "rw");
            byte[] h = wavHeader(dataLen);
            raf.seek(0);
            raf.write(h);
            raf.setLength(Math.min(44L + dataLen, f.length()));
            raf.close();
        } catch (Throwable ignored) {
        }
    }

    private static void putInt(byte[] a, int off, int v) {
        a[off] = (byte) (v & 0xFF);
        a[off + 1] = (byte) ((v >> 8) & 0xFF);
        a[off + 2] = (byte) ((v >> 16) & 0xFF);
        a[off + 3] = (byte) ((v >> 24) & 0xFF);
    }
}
