package com.codeagent.local;

import android.content.Context;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * 音频前端：把任意容器（mp3/m4a/aac/wav/ogg/flac）解码成 whisper 要的 16kHz 单声道 float[]，
 * 另外提供录音（AudioRecord）和 WAV 落盘。
 */
public class AudioDecode {

    public static final int TARGET_RATE = 16000;

    public static class Result {
        public float[] pcm16k = new float[0];
        public int srcRate = 0;
        public int durationMs = 0;
        public String note = "";
    }

    /** 从 Uri 解码出 16k 单声道 float。上限按本机可用内存算，机器越大能一次吃的音频越长。 */
    public static Result decodeUri(Context ctx, Uri uri, int srcRateHint) throws Exception {
        return decodeUri(ctx, uri, srcRateHint, TARGET_RATE, -1);
    }

    /**
     * 目标采样率可指定：whisper 要 16k，Omni 的音频编码器要的是 mtmd 报的采样率，
     * 两者不一致时在这里一次重采样到位，别让模型自己吃错速率。
     */
    public static Result decodeUri(Context ctx, Uri uri, int srcRateHint, int targetRate) throws Exception {
        return decodeUri(ctx, uri, srcRateHint, targetRate, -1);
    }

    public static Result decodeUri(Context ctx, Uri uri, int srcRateHint, int targetRate, int maxSeconds) throws Exception {
        if (targetRate <= 0) targetRate = TARGET_RATE;
        if (maxSeconds <= 0) maxSeconds = dynamicMaxSeconds(ctx);
        Result r = new Result();
        MediaExtractor ex = new MediaExtractor();
        ex.setDataSource(ctx, uri, null);
        int track = -1;
        MediaFormat fmt = null;
        for (int i = 0; i < ex.getTrackCount(); i++) {
            MediaFormat f = ex.getTrackFormat(i);
            String mime = f.getString(MediaFormat.KEY_MIME);
            if (mime != null && mime.startsWith("audio/")) {
                track = i;
                fmt = f;
                break;
            }
        }
        if (track < 0) {
            ex.release();
            throw new Exception("文件里没有音频轨道");
        }
        ex.selectTrack(track);
        String mime = fmt.getString(MediaFormat.KEY_MIME);
        int srcRate = fmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)
                ? fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) : (srcRateHint > 0 ? srcRateHint : 44100);
        int channels = fmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)
                ? fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;
        r.srcRate = srcRate;

        MediaCodec codec = null;
        try {
            codec = MediaCodec.createDecoderByType(mime);
            codec.configure(fmt, null, null, 0);
            codec.start();

            short[] all = new short[targetRate * Math.min(maxSeconds, 120)];
            int allLen = 0;
            int outRate = srcRate;
            int outCh = channels;
            boolean truncated = false;
            boolean guardHit = false;

            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean inputDone = false, outputDone = false;
            long guard = System.currentTimeMillis() + 120000;
            while (!outputDone) {
                if (System.currentTimeMillis() > guard) {
                    // 真解不动了才停，并且把这件事写进结果，不静默截断
                    guardHit = true;
                    break;
                }
                if (!inputDone) {
                    int inIx = codec.dequeueInputBuffer(10000);
                    if (inIx >= 0) {
                        ByteBuffer buf = codec.getInputBuffer(inIx);
                        int n = ex.readSampleData(buf, 0);
                        if (n < 0) {
                            codec.queueInputBuffer(inIx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inputDone = true;
                        } else {
                            long t = ex.getSampleTime();
                            codec.queueInputBuffer(inIx, 0, n, t, 0);
                            ex.advance();
                        }
                    }
                }
                int outIx = codec.dequeueOutputBuffer(info, 10000);
                if (outIx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = codec.getOutputFormat();
                    if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE))
                        outRate = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT))
                        outCh = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                } else if (outIx >= 0) {
                    ByteBuffer ob = codec.getOutputBuffer(outIx);
                    if (ob != null && info.size > 0) {
                        ob.position(info.offset);
                        ob.limit(info.offset + info.size);
                        short[] tmp = new short[info.size / 2];
                        ob.order(ByteOrder.nativeOrder()).asShortBuffer().get(tmp);
                        // 多声道先混成单声道
                        if (outCh > 1) {
                            int frames = tmp.length / outCh;
                            short[] mono = new short[frames];
                            for (int i = 0; i < frames; i++) {
                                int s = 0;
                                for (int c = 0; c < outCh; c++) s += tmp[i * outCh + c];
                                mono[i] = (short) (s / outCh);
                            }
                            tmp = mono;
                        }
                        // 上限按「真实输出采样率 × 允许秒数」算：16k 与 48k 的音源不能用同一个帧数
                        int capNow = (int) Math.min(24000000L, (long) outRate * maxSeconds);
                        if (allLen >= capNow) {
                            truncated = true;
                            outputDone = true;
                        } else {
                            if (allLen + tmp.length > all.length) {
                                int want = Math.min(capNow, Math.max(allLen + tmp.length, all.length * 2));
                                short[] grow = new short[want];
                                System.arraycopy(all, 0, grow, 0, allLen);
                                all = grow;
                            }
                            int can = Math.min(tmp.length, Math.min(all.length - allLen, capNow - allLen));
                            System.arraycopy(tmp, 0, all, allLen, can);
                            allLen += can;
                            if (allLen >= capNow) {
                                truncated = true;
                                outputDone = true;
                            }
                        }
                    }
                    codec.releaseOutputBuffer(outIx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
                }
            }

            r.durationMs = (int) (allLen * 1000L / Math.max(1, outRate));
            float[] f = new float[allLen];
            for (int i = 0; i < allLen; i++) f[i] = all[i] / 32768f;
            if (outRate != targetRate) {
                f = resample(f, outRate, targetRate);
            }
            r.pcm16k = f;
            if (outRate != targetRate) r.note = (r.note.length() > 0 ? r.note + "；" : "")
                    + outRate + "Hz → " + targetRate + "Hz";
            if (truncated) r.note = (r.note.length() > 0 ? r.note + "；" : "")
                    + "音频超过 " + fmtMin(maxSeconds) + "，只保留前 " + fmtMin(maxSeconds);
            if (guardHit) r.note = (r.note.length() > 0 ? r.note + "；" : "")
                    + "解码超过 120 秒保护时限，只解到 " + (allLen * 1000L / Math.max(1, outRate) / 1000) + " 秒";
            return r;
        } finally {
            // 解码失败也要放掉解码器与解复用器：这两样是系统独占资源，
            // 反复失败不释放会让后面所有解码都失败（表现为“文件读不了”）。
            if (codec != null) {
                try {
                    codec.stop();
                } catch (Throwable ignored) {
                }
                try {
                    codec.release();
                } catch (Throwable ignored) {
                }
            }
            try {
                ex.release();
            } catch (Throwable ignored) {
            }
        }
    }

    /**
     * 一次能解多长，按可用内存算：16k 单声道 float 约 64KB/秒，最多占用可用内存的 25%，
     * 再给 1.5 倍峰值余量；下限 3 分钟，上限 60 分钟（再长就靠分段转写，不靠一口气吃下）。
     */
    static int dynamicMaxSeconds(Context ctx) {
        long availMb = new DeviceProfile(ctx).availMb;
        long bytes = availMb * 1024L * 1024L / 4;         // 25%
        int sec = (int) (bytes / (16000 * 4) / 1.5);      // float32
        return Math.max(180, Math.min(3600, sec));
    }

    static String fmtMin(int sec) {
        return (sec / 60) + " 分钟";
    }

    /** 线性插值重采样，够用且快（语音识别对这点误差不敏感）。 */
    public static float[] resample(float[] in, int from, int to) {
        if (from == to || in.length == 0) return in;
        int n = (int) ((long) in.length * to / from);
        float[] out = new float[n];
        double step = (double) from / to;
        for (int i = 0; i < n; i++) {
            double pos = i * step;
            int i0 = (int) pos;
            int i1 = Math.min(i0 + 1, in.length - 1);
            double frac = pos - i0;
            out[i] = (float) (in[Math.min(i0, in.length - 1)] * (1 - frac) + in[i1] * frac);
        }
        return out;
    }

    /** 16k float → 16bit WAV（给别的工具/回放用）。 */
    public static File writeWav(File f, float[] pcm) throws Exception {
        OutputStream out = new FileOutputStream(f);
        int dataLen = pcm.length * 2;
        byte[] h = new byte[44];
        int rate = TARGET_RATE;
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
        out.write(h);
        byte[] b = new byte[pcm.length * 2];
        for (int i = 0; i < pcm.length; i++) {
            int s = (int) (pcm[i] * 32767f);
            if (s > 32767) s = 32767;
            if (s < -32768) s = -32768;
            b[i * 2] = (byte) (s & 0xFF);
            b[i * 2 + 1] = (byte) ((s >> 8) & 0xFF);
        }
        out.write(b);
        out.close();
        return f;
    }

    private static void putInt(byte[] a, int off, int v) {
        a[off] = (byte) (v & 0xFF);
        a[off + 1] = (byte) ((v >> 8) & 0xFF);
        a[off + 2] = (byte) ((v >> 16) & 0xFF);
        a[off + 3] = (byte) ((v >> 24) & 0xFF);
    }
}
