package com.codeagent.local;

import android.content.Context;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * 视频线（纯本地，不依赖 ffmpeg）：
 * 1. 读时长/分辨率/码率；
 * 2. 按时间轴均匀抽帧，存成 JPEG，交给视觉模型看；
 * 3. 音轨交给 AudioDecode → whisper 转写，得到「说了什么」。
 *
 * 抽帧数量不写死：按视频长度和当前可用内存推导，机器越好抽得越多。
 */
public final class MediaVideo {

    public static class Info {
        public long durationMs;
        public int width, height, rotation;
        public String err = "";
    }

    public static Info probe(Context ctx, File f) {
        Info i = new Info();
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath());
            i.durationMs = parseLong(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION));
            i.width = (int) parseLong(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH));
            i.height = (int) parseLong(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
            i.rotation = (int) parseLong(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION));
        } catch (Throwable t) {
            i.err = String.valueOf(t.getMessage());
        } finally {
            try {
                r.release();
            } catch (Throwable ignored) {
            }
        }
        return i;
    }

    /**
     * 抽帧：maxFrames<=0 时按「时长 + 可用内存」自动决定。
     * 取帧用 OPTION_CLOSEST（真正的这一时刻那一帧），不再只用关键帧：关键帧间隔大的视频
     * 会连着抽到同一帧，时间轴写着 10 秒、画面还是片头。先试精确帧，失败再退回关键帧。
     * 单帧失败也会记进 err，不再静默少返回几张。
     */
    public static List<File> frames(Context ctx, File video, Info info, int maxFrames, File outDir) {
        List<File> out = new ArrayList<File>();
        if (info == null || info.durationMs <= 0) return out;
        int auto;
        if (maxFrames > 0) {
            auto = maxFrames;
        } else {
            long sec = info.durationMs / 1000;
            int byLen = (int) Math.min(12, 2 + sec / 15);         // 长视频多抽几帧
            int byMem = (int) Math.max(2, new DeviceProfile(ctx).availMb / 1500);
            auto = Math.max(2, Math.min(byLen, byMem));
        }
        if (!outDir.exists()) outDir.mkdirs();
        cleanupOld(outDir);
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(video.getAbsolutePath());
            for (int k = 0; k < auto; k++) {
                long t = info.durationMs * (k + 1) / (auto + 1);
                Bitmap bm = null;
                try {
                    bm = r.getFrameAtTime(t * 1000L, MediaMetadataRetriever.OPTION_CLOSEST);
                } catch (Throwable ignored) {
                }
                if (bm == null) {
                    try {
                        bm = r.getFrameAtTime(t * 1000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    } catch (Throwable ignored) {
                    }
                }
                if (bm == null) {
                    info.err = (info.err.length() > 0 ? info.err + "；" : "")
                            + "第 " + (k + 1) + " 帧（" + hms(t) + "）解不出来";
                    continue;
                }
                // 视觉编码器输入不需要原分辨率：长边压到 768 省内存也更快
                int longSide = Math.max(bm.getWidth(), bm.getHeight());
                if (longSide > 768) {
                    float s = 768f / longSide;
                    Bitmap sc = Bitmap.createScaledBitmap(bm,
                            Math.max(1, (int) (bm.getWidth() * s)), Math.max(1, (int) (bm.getHeight() * s)), true);
                    if (sc != bm) bm.recycle();
                    bm = sc;
                }
                File f = new File(outDir, "frame_" + (k + 1) + ".jpg");
                FileOutputStream fos = new FileOutputStream(f);
                bm.compress(Bitmap.CompressFormat.JPEG, 82, fos);
                fos.close();
                bm.recycle();
                out.add(f);
            }
        } catch (Throwable t) {
            info.err = (info.err.length() > 0 ? info.err + "；" : "") + String.valueOf(t.getMessage());
        } finally {
            try {
                r.release();
            } catch (Throwable ignored) {
            }
        }
        return out;
    }

    /** 抽帧目录只留最近的：超过 24 小时或超过 300 张的文件直接删，避免缓存无限膨胀。 */
    private static void cleanupOld(File dir) {
        File[] fs = dir.listFiles();
        if (fs == null || fs.length <= 12) return;
        long now = System.currentTimeMillis();
        java.util.Arrays.sort(fs, new java.util.Comparator<File>() {
            public int compare(File a, File b) {
                return Long.compare(b.lastModified(), a.lastModified());
            }
        });
        for (int i = 0; i < fs.length; i++) {
            File f = fs[i];
            boolean tooOld = now - f.lastModified() > 24L * 3600 * 1000;
            if (tooOld || i >= 300) {
                try {
                    f.delete();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    private static long parseLong(String s) {
        try {
            return s == null ? 0 : Long.parseLong(s.trim());
        } catch (Throwable t) {
            return 0;
        }
    }

    public static String hms(long ms) {
        long s = ms / 1000;
        return String.format(java.util.Locale.US, "%d:%02d", s / 60, s % 60);
    }
}
