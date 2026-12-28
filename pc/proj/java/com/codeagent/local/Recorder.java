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
        maxSeconds = Math.max(5, Math.min(600, maxSec));
        level = l;
        seconds = 0;
        lastRms = 0f;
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
            while (running) {
                int n = rec.read(buf, 0, buf.length);
                if (n <= 0) continue;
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
                int sec = (int) (total / AudioDecode.TARGET_RATE);
                if (sec != seconds) {
                    seconds = sec;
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

    public void stop() {
        running = false;
        if (thread != null) {
            try {
                thread.join(3000);
            } catch (InterruptedException ignored) {
            }
            thread = null;
        }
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
