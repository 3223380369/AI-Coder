package com.codeagent.local.tool;

import com.codeagent.local.*;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.Locale;

/**
 * 图片编辑：裁剪、缩放、旋转、转灰度、压字、转格式、调质量。
 * 全部在手机本地用系统图形能力做，不走网络，失败就说失败。
 */
public class ToolImageEdit implements Tool {

    public String name() {
        return "IMGEDIT";
    }

    public String help() {
        return "<<IMGEDIT: 源图片>> 后面跟 json 代码块 {\"op\":\"resize|crop|rotate|gray|watermark|convert\","
                + "\"w\":宽,\"h\":高,\"x\":0,\"y\":0,\"deg\":90,\"text\":\"水印字\",\"quality\":90,\"out\":\"输出名\"}；"
                + "修改已有图片就用它，别重新生成";
    }

    public int level() {
        return 2;
    }

    public String group() {
        return "媒体";
    }

    public String run(ToolCtx c, String arg, String body) throws Exception {
        JSONObject o = Tools.json(body);
        String src = arg != null && arg.trim().length() > 0 ? arg.trim() : o.optString("src", "");
        File f = c.path(src);
        if (f == null || !f.isFile()) return "[工具结果 · IMGEDIT]\n找不到源图片：" + src;

        String op = o.optString("op", "resize").toLowerCase(Locale.US);
        // 不认识的 op 以前会原样输出一张“成功”的图，等于假成功；这里先挡掉。
        if (!("crop".equals(op) || "rotate".equals(op) || "gray".equals(op)
                || "watermark".equals(op) || "resize".equals(op) || "convert".equals(op))) {
            return "[工具结果 · IMGEDIT]\n不认识的 op：" + op
                    + "。可用的是 crop / rotate / gray / watermark / resize / convert，没有做任何改动。";
        }
        Bitmap src0;
        if ("crop".equals(op)) {
            // 裁剪必须按原图坐标来，一旦预降采样坐标就全错了，所以这里不降采样。
            // 但像素数必须在解码之前量：等解完再判就晚了，六千万像素的图光解码就要两百多兆，先 OOM 再说。
            BitmapFactory.Options probe = new BitmapFactory.Options();
            probe.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getAbsolutePath(), probe);
            long px = (long) probe.outWidth * (long) probe.outHeight;
            if (px > 24000000L) {
                return "[工具结果 · IMGEDIT]\n这张图太大（" + probe.outWidth + "×" + probe.outHeight
                        + "，约 " + (px / 10000) + " 万像素），裁剪得按原图坐标做，"
                        + "请先用 resize 缩到两千万像素以内再裁。";
            }
            src0 = decode(f, 0, 0, 0);
        } else {
            // 以前这里写死 4096：小内存机器上 4096 也会 OOM，大内存机器上又白白降了分辨率。
            // 现在按这台机器真实的堆上限算一个能安全解码的最长边，不再固定数字。
            src0 = decode(f, o.optInt("w", 0), o.optInt("h", 0), autoMaxSide());
        }
        if (src0 == null) return "[工具结果 · IMGEDIT]\n这张图解不开（可能不是图片或已损坏）：" + src;

        Bitmap out;
        try {
            if ("crop".equals(op)) {
                int x = Math.max(0, o.optInt("x", 0));
                int y = Math.max(0, o.optInt("y", 0));
                int w = Math.min(o.optInt("w", src0.getWidth()), src0.getWidth() - x);
                int h = Math.min(o.optInt("h", src0.getHeight()), src0.getHeight() - y);
                if (w <= 0 || h <= 0) return "[工具结果 · IMGEDIT]\n裁剪区域不合法（x/y/w/h 超出图片范围）。";
                out = Bitmap.createBitmap(src0, x, y, w, h);
            } else if ("rotate".equals(op)) {
                float deg = (float) o.optDouble("deg", 90);
                Matrix m = new Matrix();
                m.postRotate(deg);
                out = Bitmap.createBitmap(src0, 0, 0, src0.getWidth(), src0.getHeight(), m, true);
            } else if ("gray".equals(op)) {
                out = Bitmap.createBitmap(src0.getWidth(), src0.getHeight(), Bitmap.Config.ARGB_8888);
                Canvas cv = new Canvas(out);
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                ColorMatrix cm = new ColorMatrix();
                cm.setSaturation(0f);
                p.setColorFilter(new ColorMatrixColorFilter(cm));
                cv.drawBitmap(src0, 0, 0, p);
            } else if ("watermark".equals(op)) {
                String text = o.optString("text", "");
                if (text.length() == 0) return "[工具结果 · IMGEDIT]\n加水印要给出 text。";
                out = Bitmap.createBitmap(src0.getWidth(), src0.getHeight(), Bitmap.Config.ARGB_8888);
                Canvas cv = new Canvas(out);
                cv.drawBitmap(src0, 0, 0, null);
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                p.setColor(0xCCFFFFFF);
                p.setTextSize(Math.max(18f, src0.getWidth() / 18f));
                p.setShadowLayer(4f, 2f, 2f, 0x99000000);
                float tw = p.measureText(text);
                cv.drawText(text, Math.max(12f, src0.getWidth() - tw - 24f),
                        src0.getHeight() - Math.max(24f, p.getTextSize()), p);
            } else if ("resize".equals(op)) {
                int w = o.optInt("w", src0.getWidth());
                int h = o.optInt("h", src0.getHeight());
                if (w <= 0 || h <= 0) return "[工具结果 · IMGEDIT]\n缩放要给正的 w 和 h。";
                out = Bitmap.createScaledBitmap(src0, w, h, true);
            } else {
                out = src0;
            }
        } catch (Throwable t) {
            return "[工具结果 · IMGEDIT 失败]\n" + t;
        }

        String dstName = o.optString("out", "");
        if (dstName.length() == 0) {
            String nm = f.getName();
            int dot = nm.lastIndexOf('.');
            String base = dot > 0 ? nm.substring(0, dot) : nm;
            String ext = "convert".equals(op) ? o.optString("format", "jpg") : (dot > 0 ? nm.substring(dot + 1) : "png");
            dstName = base + "_edited." + ext;
        }
        File dst = c.path(dstName);
        if (dst == null) return "[工具结果 · IMGEDIT]\n输出路径不合法：" + dstName;
        File parent = dst.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();

        String low = dst.getName().toLowerCase(Locale.US);
        Bitmap.CompressFormat fmt = low.endsWith(".png") ? Bitmap.CompressFormat.PNG
                : low.endsWith(".webp") ? Bitmap.CompressFormat.WEBP : Bitmap.CompressFormat.JPEG;
        int q = o.optInt("quality", 92);
        if (q < 1) q = 1;
        if (q > 100) q = 100;

        FileOutputStream os = new FileOutputStream(dst);
        boolean ok;
        try {
            ok = out.compress(fmt, q, os);
        } finally {
            os.close();
        }
        if (!ok) return "[工具结果 · IMGEDIT]\n编码失败（格式可能不被支持）：" + dstName;

        return "[工具结果 · IMGEDIT " + c.rel(dst) + "]\n已生成：" + c.rel(dst)
                + "（" + out.getWidth() + "×" + out.getHeight() + "，"
                + Math.max(1, dst.length() / 1024) + " KB，操作 " + op + "）";
    }

    /**
     * 按真实可用的堆内存算一个「最长边」上限，而不是写死 4096。
     * ARGB_8888 每像素 4 字节，取堆上限的 35% 给这张图，剩下的留给后续操作和编码。
     */
    private static int autoMaxSide() {
        long heap = Runtime.getRuntime().maxMemory();
        long budget = (long) (heap * 0.35);
        long px = Math.max(1, budget / 4);
        int side = (int) Math.sqrt((double) px);
        return Math.max(1024, side);
    }

    /**
     * 按目标尺寸（tw/th）或最长边（maxSide）粗降采样，避免大图直接 OOM。
     * maxSide 传 0 表示不限制——裁剪这种要精确坐标的操作必须拿原图。
     */
    private static Bitmap decode(File f, int tw, int th, int maxSide) {
        try {
            BitmapFactory.Options probe = new BitmapFactory.Options();
            probe.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getAbsolutePath(), probe);
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inPreferredConfig = Bitmap.Config.ARGB_8888;
            int s = 1;
            if (tw > 0 && th > 0 && probe.outWidth > 0) {
                while (probe.outWidth / (s * 2) >= tw && probe.outHeight / (s * 2) >= th) s *= 2;
            } else if (maxSide > 0 && probe.outWidth > 0) {
                int max = Math.max(probe.outWidth, probe.outHeight);
                while (max / (s * 2) >= maxSide) s *= 2;
            }
            o.inSampleSize = s;
            return BitmapFactory.decodeFile(f.getAbsolutePath(), o);
        } catch (Throwable t) {
            return null;
        }
    }
}
