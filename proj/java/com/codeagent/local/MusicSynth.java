package com.codeagent.local;

import java.io.ByteArrayOutputStream;
import java.util.Random;

/**
 * 本地音乐合成引擎。
 *
 * 手机端要能真出音乐，又不可能把扩散音频大模型塞进 16G 手机里跑：
 * 这条路走的是「规则作曲 + 波形合成」——按提示词里的情绪、速度、风格选调式与和弦走向，
 * 生成旋律、贝斯、铺底与鼓组，再逐样本合成 44.1kHz 立体声 PCM。
 *
 * 特点：
 *  - 纯 Java，不依赖安卓 API，也不依赖任何模型文件（电脑上可直接跑单测）；
 *  - 同一个提示词 + 同一个种子 = 同一首曲子（可复现）；
 *  - 时长、速度、调性都能从提示词里读，也能被参数覆盖。
 *
 * 这不是神经网络生成，别把它说成"AI 作曲大模型"：它是把乐理规则和合成器算法写死在这里，
 * 出的是真能听的音频文件，风格上限取决于这里的规则库。
 */
public final class MusicSynth {

    /** 一次生成的全部参数。 */
    public static final class Spec {
        public int sampleRate = 44100;
        public double seconds = 12.0;
        public long seed = 1L;
        public int bpm = 100;
        public boolean minor = false;
        public int rootMidi = 60;          // C4
        public int style = STYLE_POP;      // 曲风
        public boolean drums = true;
        public boolean arp = false;        // B 段是否加琶音
        public String mood = "平稳";

        public Spec copy() {
            Spec s = new Spec();
            s.sampleRate = sampleRate;
            s.seconds = seconds;
            s.seed = seed;
            s.bpm = bpm;
            s.minor = minor;
            s.rootMidi = rootMidi;
            s.style = style;
            s.drums = drums;
            s.arp = arp;
            s.mood = mood;
            return s;
        }
    }

    public static final int STYLE_POP = 0;      // 流行：四四拍，鼓点稳
    public static final int STYLE_AMBIENT = 1;  // 氛围：慢，铺底为主，无鼓或少鼓
    public static final int STYLE_ELECTRONIC = 2; // 电子：快，琶音，四踩
    public static final int STYLE_PIANO = 3;    // 钢琴/抒情：分解和弦，无鼓
    public static final int STYLE_ROCK = 4;     // 摇滚：强拍重鼓，失真感
    public static final int STYLE_8BIT = 5;     // 8-bit：方波，跳跃

    private MusicSynth() {
    }

    /** 从中文提示词读出调式、速度、曲风；读不到就给稳健的默认值。 */
    public static Spec fromPrompt(String prompt, int seconds, long seed) {
        Spec s = new Spec();
        s.seed = seed;
        String p = prompt == null ? "" : prompt.trim();
        String q = p.toLowerCase(java.util.Locale.US);

        // 时长：调用方给优先，没给就 12 秒
        s.seconds = seconds > 0 ? seconds : 12.0;

        // 情绪与调式
        boolean sad = has(q, "忧伤", "悲伤", "难过", "孤独", "思念", "哀", "小调", "sad", "melancholy", "emotional");
        boolean happy = has(q, "轻快", "欢快", "明亮", "开心", "愉快", "活泼", "阳光", "希望", "happy", "bright", "cheerful");
        s.minor = sad && !happy;
        s.mood = s.minor ? "柔和偏暗" : (happy ? "明亮" : "平稳");

        // 速度
        int bpm = 100;
        if (has(q, "慢", "舒缓", "安静", "冥想", "摇篮", "slow", "calm", "ambient", "lo-fi", "lofi")) bpm = 72;
        if (has(q, "中速", "轻快", "流行", "民谣", "pop")) bpm = 104;
        if (has(q, "快", "热烈", "激动", "激昂", "舞曲", "电子", "摇滚", "燃", "fast", "dance", "edm", "rock")) bpm = 138;
        s.bpm = bpm;

        // 曲风
        if (has(q, "氛围", "冥想", "环境", "空灵", "ambient", "pad")) s.style = STYLE_AMBIENT;
        else if (has(q, "电子", "edm", "舞曲", "合成器", "techno", "synth", "电音")) s.style = STYLE_ELECTRONIC;
        else if (has(q, "钢琴", "抒情", "纯音乐", "piano", "ballad")) s.style = STYLE_PIANO;
        else if (has(q, "摇滚", "rock", "金属", "鼓点强")) s.style = STYLE_ROCK;
        else if (has(q, "8bit", "8-bit", "芯片", "游戏", "chiptune", "像素")) s.style = STYLE_8BIT;
        else s.style = STYLE_POP;

        // 曲风对速度、鼓、琶音的默认修正
        if (s.style == STYLE_AMBIENT) {
            if (!has(q, "快")) s.bpm = Math.min(s.bpm, 70);
            s.drums = has(q, "鼓", "节奏", "drum");
            s.arp = true;
        } else if (s.style == STYLE_ELECTRONIC) {
            if (s.bpm < 120) s.bpm = 126;
            s.drums = true;
            s.arp = true;
        } else if (s.style == STYLE_PIANO) {
            s.drums = false;
            s.arp = true;
        } else if (s.style == STYLE_8BIT) {
            if (s.bpm < 120) s.bpm = 132;
            s.drums = true;
        } else if (s.style == STYLE_ROCK) {
            if (s.bpm < 110) s.bpm = 120;
            s.drums = true;
        } else {
            s.drums = true;
        }
        if (has(q, "无鼓", "不要鼓", "不要鼓点", "纯钢琴", "no drum")) s.drums = false;

        // 调性：提示词里写了音名就用它
        int root = 60;
        String[] names = {"c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"};
        for (int i = 0; i < names.length; i++) {
            if (q.contains(names[i] + "调") || q.contains("key of " + names[i])
                    || q.contains(names[i] + " major") || q.contains(names[i] + " minor")) {
                root = 60 + i;
                break;
            }
        }
        s.rootMidi = root;
        return s;
    }

    private static boolean has(String t, String... words) {
        for (int i = 0; i < words.length; i++) {
            if (t.contains(words[i])) return true;
        }
        return false;
    }

    /** 渲染成完整的 WAV 文件字节（16 位 PCM、立体声）。 */
    public static byte[] wav(Spec sp) {
        Render r = render(sp);
        return wavOf(r, sp.sampleRate);
    }

    /** 把已渲染好的样本打包成 WAV，避免为了拿统计数再算一遍。 */
    public static byte[] wavOf(Render r, int sampleRate) {
        return toWav(r.left, r.right, sampleRate);
    }

    /** 渲染结果：左右声道样本（-1..1）。 */
    public static final class Render {
        public float[] left;
        public float[] right;
        public double peak;
        public double rms;
        public int bars;
        public int beats;
    }

    public static Render render(Spec sp) {
        if (sp == null) sp = new Spec();
        int sr = Math.max(8000, sp.sampleRate);
        double sec = Math.max(1.0, Math.min(600.0, sp.seconds));
        int n = (int) Math.round(sec * sr);
        double[] L = new double[n];
        double[] R = new double[n];

        Random rnd = new Random(sp.seed);
        int bpm = Math.max(40, Math.min(200, sp.bpm));
        double beatSec = 60.0 / bpm;
        double barSec = beatSec * 4.0;
        int bars = Math.max(1, (int) Math.floor(sec / barSec));

        int[] scale = sp.minor
                ? new int[]{0, 2, 3, 5, 7, 8, 10}
                : new int[]{0, 2, 4, 5, 7, 9, 11};
        int[] prog = sp.minor
                ? new int[]{0, 5, 2, 6}
                : new int[]{0, 4, 5, 3};

        int root = sp.rootMidi;
        // 铺底音量按曲风定
        double padAmp = sp.style == STYLE_AMBIENT ? 0.20 : (sp.style == STYLE_PIANO ? 0.10 : 0.12);
        double leadAmp = sp.style == STYLE_8BIT ? 0.16 : 0.14;
        double bassAmp = sp.style == STYLE_AMBIENT ? 0.16 : 0.22;

        for (int b = 0; b < bars; b++) {
            int startSample = (int) Math.round(b * barSec * sr);
            int barLen = (int) Math.round(barSec * sr);
            int degree = prog[b % prog.length];
            // 段落：头两小节只铺底，尾一小节收尾，中间 A/B 交替
            boolean intro = b < 2 && bars > 4;
            boolean outro = b == bars - 1 && bars > 4;
            boolean sectionB = ((b / 4) % 2) == 1;

            int[] chord = triad(scale, degree, root);

            // 1) 铺底：整小节和弦
            for (int k = 0; k < chord.length; k++) {
                pad(L, R, sr, startSample, (int) (barLen * 1.02), midi(chord[k] + 12),
                        padAmp / chord.length, (k - 1) * 0.35);
            }

            if (intro || outro) {
                // 收尾加一个高八度的长音，避免突然断掉
                if (outro) {
                    pad(L, R, sr, startSample, barLen, midi(chord[0] + 24), padAmp * 0.5, 0.2);
                }
                continue;
            }

            // 2) 贝斯：一小节 2~3 个音
            int bassNote = chord[0] - 24;
            bassNote = Math.max(28, bassNote);
            double[] bassPattern = sp.style == STYLE_ELECTRONIC
                    ? new double[]{0, 1.5, 2, 3.5}
                    : (sp.style == STYLE_AMBIENT ? new double[]{0, 2.5} : new double[]{0, 2, 3.5});
            for (int i = 0; i < bassPattern.length; i++) {
                int at = startSample + (int) Math.round(bassPattern[i] * beatSec * sr);
                double f = midi(i % 2 == 0 ? bassNote : bassNote + 7);
                bass(L, R, sr, at, (int) (beatSec * sr * 0.9), f, bassAmp, sp.style == STYLE_ROCK ? 1 : 0);
            }

            // 3) 旋律/琶音
            if (sp.arp) {
                // 琶音：每个八分音符一个和弦音，上下行
                int steps = 8;
                for (int i = 0; i < steps; i++) {
                    int at = startSample + (int) Math.round(i * (barLen / (double) steps));
                    int note = chord[i % chord.length] + (i >= chord.length ? 12 : 0) + 12;
                    pluck(L, R, sr, at, (int) (barLen / (double) steps * 1.6), midi(note),
                            leadAmp * (i % 2 == 0 ? 0.85 : 0.6), sp.style, (i % 2 == 0 ? -0.3 : 0.3));
                }
            }
            if (!outro) {
                melody(L, R, sr, startSample, barLen, beatSec, scale, root, chord, leadAmp,
                        sp.style, sectionB, rnd);
            }

            // 4) 鼓
            if (sp.drums && sp.style != STYLE_PIANO) {
                drums(L, R, sr, startSample, barLen, beatSec, sp.style, sectionB && (b % 4 == 3), rnd);
            }
        }

        // 5) 简单回声（3/16 拍），给空间感
        int delay = (int) Math.round(beatSec * 0.75 * sr);
        if (delay > 64 && delay < n / 3) {
            double fb = 0.22;
            for (int i = delay; i < n; i++) {
                L[i] += L[i - delay] * fb;
                R[i] += R[i - delay] * fb * 0.9;
            }
        }

        // 6) 淡入淡出 + 软限幅 + 归一化
        int fade = Math.min((int) (0.04 * sr), n / 4);
        double peak = 0;
        for (int i = 0; i < n; i++) {
            double g = 1.0;
            if (i < fade) g = i / (double) fade;
            if (i > n - fade && n - fade > 0) g = Math.min(g, (n - i) / (double) fade);
            double l = softClip(L[i] * g);
            double r = softClip(R[i] * g);
            L[i] = l;
            R[i] = r;
            double a = Math.max(Math.abs(l), Math.abs(r));
            if (a > peak) peak = a;
        }
        double gain = peak > 0.0001 ? 0.89 / peak : 0;
        double sum = 0;
        for (int i = 0; i < n; i++) {
            L[i] *= gain;
            R[i] *= gain;
            sum += L[i] * L[i] + R[i] * R[i];
        }

        Render out = new Render();
        out.left = toFloat(L);
        out.right = toFloat(R);
        out.peak = peak * gain;
        out.rms = n > 0 ? Math.sqrt(sum / (2.0 * n)) : 0;
        out.bars = bars;
        out.beats = bars * 4;
        return out;
    }

    // ------------------------------------------------------------------ 乐理

    private static int[] triad(int[] scale, int degree, int root) {
        int a = scale[degree % 7] + 12 * (degree / 7);
        int b = scale[(degree + 2) % 7] + 12 * ((degree + 2) / 7);
        int c = scale[(degree + 4) % 7] + 12 * ((degree + 4) / 7);
        return new int[]{root + a, root + b, root + c};
    }

    private static double midi(int m) {
        return 440.0 * Math.pow(2.0, (m - 69) / 12.0);
    }

    // ------------------------------------------------------------------ 合成

    /** 铺底：三个正弦分音 + 慢起慢落，左右轻微失谐做宽度。 */
    private static void pad(double[] L, double[] R, int sr, int start, int len,
                            double freq, double amp, double pan) {
        if (len <= 0) return;
        double gl = pan <= 0 ? 1.0 : 1.0 - pan;
        double gr = pan >= 0 ? 1.0 : 1.0 + pan;
        double detune = 1.0 + (pan * 0.0015);
        double w1 = 2 * Math.PI * freq / sr * detune;
        double w2 = 2 * Math.PI * freq * 2.0 / sr;
        double w3 = 2 * Math.PI * freq * 3.0 / sr;
        int attack = Math.min(len / 3, (int) (0.35 * sr));
        int release = Math.min(len / 3, (int) (0.6 * sr));
        for (int i = 0; i < len; i++) {
            double env;
            if (i < attack) env = i / (double) Math.max(1, attack);
            else if (i > len - release) env = (len - i) / (double) Math.max(1, release);
            else env = 1.0;
            double t = i;
            double s = Math.sin(w1 * t) + 0.28 * Math.sin(w2 * t) + 0.12 * Math.sin(w3 * t);
            double v = s * env * amp;
            int idx = start + i;
            if (idx >= 0 && idx < L.length) {
                L[idx] += v * gl;
                R[idx] += v * gr;
            }
        }
    }

    /** 拨弦/主旋律音：锯齿波过一阶低通，指数衰减。 */
    private static void pluck(double[] L, double[] R, int sr, int start, int len,
                              double freq, double amp, int style, double pan) {
        if (len <= 0) return;
        double gl = pan < 0 ? 1.0 : 1.0 - pan;
        double gr = pan > 0 ? 1.0 : 1.0 + pan;
        double w = 2 * Math.PI * freq / sr;
        double cutoff = style == STYLE_8BIT ? 0.9 : (style == STYLE_AMBIENT ? 0.12 : 0.35);
        double y = 0;
        int n = Math.min(len, L.length - start);
        for (int i = 0; i < n; i++) {
            int idx = start + i;
            if (idx < 0 || idx >= L.length) continue;
            double t = i;
            double raw;
            if (style == STYLE_8BIT) {
                raw = Math.sin(w * t) >= 0 ? 1.0 : -1.0;   // 方波
            } else {
                double ph = (freq * t / sr) % 1.0;
                raw = 2.0 * ph - 1.0;                       // 锯齿
            }
            y += cutoff * (raw - y);
            double env = Math.exp(-3.2 * i / (double) Math.max(1, len));
            double v = y * env * amp;
            L[idx] += v * gl;
            R[idx] += v * gr;
        }
    }

    /** 贝斯：正弦 + 少量方波，短促。 */
    private static void bass(double[] L, double[] R, int sr, int start, int len,
                             double freq, double amp, int grit) {
        int n = Math.min(len, L.length - start);
        double w = 2 * Math.PI * freq / sr;
        double y = 0;
        for (int i = 0; i < n; i++) {
            int idx = start + i;
            if (idx < 0 || idx >= L.length) continue;
            double t = i;
            double s = Math.sin(w * t);
            if (grit > 0) {
                double sq = Math.sin(w * t) >= 0 ? 0.25 : -0.25;
                s = s * 0.8 + sq;
            }
            y += 0.25 * (s - y);
            double env = Math.min(1.0, i / (0.008 * sr)) * Math.exp(-2.2 * i / (double) Math.max(1, len));
            double v = y * env * amp;
            L[idx] += v * 0.9;
            R[idx] += v * 0.9;
        }
    }

    /** 旋律：以和弦音为骨架做级进，四小节一个动机，B 段变化重复。 */
    private static void melody(double[] L, double[] R, int sr, int barStart, int barLen,
                               double beatSec, int[] scale, int root, int[] chord,
                               double amp, int style, boolean sectionB, Random rnd) {
        // 八分音符栅格，留出休止
        int steps = 8;
        int stepLen = Math.max(1, barLen / steps);
        // 动机：4 个音高（相对音级），A/B 段共享，B 段升八度
        int base = 12 + (sectionB ? 12 : 0);
        int[] motif = new int[steps];
        for (int i = 0; i < steps; i++) motif[i] = -1;   // -1 表示休止
        int[] degrees = new int[]{0, 2, 4, 1};
        for (int i = 0; i < degrees.length; i++) {
            int pos = i * 2 + (rnd.nextInt(4) == 0 ? 1 : 0);
            if (pos >= 0 && pos < steps) motif[pos] = degrees[i];
        }
        for (int i = 0; i < steps; i++) {
            if (motif[i] < 0) continue;
            // 旋律音在五度圈里取，落在和弦音附近
            int deg = (motif[i] + (sectionB ? 1 : 0)) % 7;
            int midiNote = root + base + scale[deg];
            if (i >= 4) midiNote += 2;
            double f = midi(midiNote + 12);
            int at = barStart + i * stepLen;
            int dur = (int) (stepLen * (style == STYLE_AMBIENT ? 2.2 : 1.35));
            double a = amp * (i % 2 == 0 ? 1.0 : 0.72);
            pluck(L, R, sr, at, dur, f, a, style, (i % 2 == 0 ? -0.35 : 0.35));
        }
        // 强拍上补一个和弦音，让旋律与和声咬住
        pluck(L, R, sr, barStart, (int) (beatSec * sr * 1.5), midi(chord[2] + 12),
                amp * 0.5, style, 0.0);
    }

    /** 鼓组：底鼓、军鼓、踩镲，全部用振荡器与噪声合成。 */
    private static void drums(double[] L, double[] R, int sr, int barStart, int barLen,
                              double beatSec, int style, boolean fill, Random rnd) {
        int beat = (int) Math.round(beatSec * sr);
        // 四踩或 1/3 踩
        boolean four = style == STYLE_ELECTRONIC;
        if (four) {
            for (int i = 0; i < 4; i++) kick(L, R, sr, barStart + i * beat, style);
        } else {
            kick(L, R, sr, barStart, style);
            kick(L, R, sr, barStart + 2 * beat, style);
            if (style == STYLE_ROCK) kick(L, R, sr, barStart + 3 * beat + beat / 2, style);
        }
        snare(L, R, sr, barStart + beat, style, rnd);
        snare(L, R, sr, barStart + 3 * beat, style, rnd);
        if (fill) {
            snare(L, R, sr, barStart + 3 * beat + beat / 2, style, rnd);
            snare(L, R, sr, barStart + 3 * beat + 3 * beat / 4, style, rnd);
        }
        int eighths = 8;
        for (int i = 0; i < eighths; i++) {
            hat(L, R, sr, barStart + (int) (i * (barLen / (double) eighths)),
                    style, i % 2 == 0 ? 1.0 : 0.6, rnd);
        }
    }

    private static void kick(double[] L, double[] R, int sr, int start, int style) {
        int len = (int) (0.22 * sr);
        int n = Math.min(len, Math.min(L.length - start, R.length - start));
        if (n <= 0) return;
        double phase = 0;
        for (int i = 0; i < n; i++) {
            int idx = start + i;
            double t = i / (double) sr;
            double f = 118.0 * Math.exp(-18.0 * t) + 44.0;   // 从 118Hz 滑到 44Hz
            phase += 2 * Math.PI * f / sr;
            double env = Math.exp(-9.0 * t);
            double v = Math.sin(phase) * env * (style == STYLE_ROCK ? 0.55 : 0.45);
            if (idx >= 0 && idx < L.length) {
                L[idx] += v;
                R[idx] += v;
            }
        }
    }

    private static void snare(double[] L, double[] R, int sr, int start, int style, Random rnd) {
        int len = (int) (0.16 * sr);
        int n = Math.min(len, Math.min(L.length - start, R.length - start));
        if (n <= 0) return;
        double hp = 0;
        double prev = 0;
        for (int i = 0; i < n; i++) {
            int idx = start + i;
            double t = i / (double) sr;
            double noise = rnd.nextDouble() * 2.0 - 1.0;
            // 一阶高通，把低频噪声滤掉，听起来像军鼓而不是白噪
            hp = 0.86 * (hp + noise - prev);
            prev = noise;
            double env = Math.exp(-16.0 * t);
            double tone = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-26.0 * t) * 0.35;
            double v = (hp * 0.5 + tone) * env * (style == STYLE_ROCK ? 0.42 : 0.32);
            if (idx >= 0 && idx < L.length) {
                L[idx] += v * 0.95;
                R[idx] += v;
            }
        }
    }

    private static void hat(double[] L, double[] R, int sr, int start, int style, double amp, Random rnd) {
        int len = (int) (0.05 * sr);
        int n = Math.min(len, Math.min(L.length - start, R.length - start));
        if (n <= 0) return;
        double hp = 0;
        double prev = 0;
        for (int i = 0; i < n; i++) {
            int idx = start + i;
            double t = i / (double) sr;
            double noise = rnd.nextDouble() * 2.0 - 1.0;
            hp = 0.5 * (hp + noise - prev);
            prev = noise;
            double env = Math.exp(-55.0 * t);
            double v = hp * env * amp * (style == STYLE_ELECTRONIC ? 0.16 : 0.10);
            if (idx >= 0 && idx < L.length) {
                L[idx] += v * 0.7;
                R[idx] += v * 0.7;
            }
        }
    }

    // ------------------------------------------------------------------ 工具

    private static double softClip(double x) {
        // tanh 近似：x / (1 + |x|) 把瞬态软压下来，听感比直接截断自然
        return x / (1.0 + Math.abs(x));
    }

    private static float[] toFloat(double[] src) {
        float[] out = new float[src.length];
        for (int i = 0; i < src.length; i++) out[i] = (float) src[i];
        return out;
    }

    private static byte[] toWav(float[] left, float[] right, int sampleRate) {
        int n = Math.min(left.length, right.length);
        int dataBytes = n * 2 * 2;
        ByteArrayOutputStream bos = new ByteArrayOutputStream(44 + dataBytes);
        writeAscii(bos, "RIFF");
        writeInt(bos, 36 + dataBytes);
        writeAscii(bos, "WAVE");
        writeAscii(bos, "fmt ");
        writeInt(bos, 16);
        writeShort(bos, 1);              // PCM
        writeShort(bos, 2);              // 立体声
        writeInt(bos, sampleRate);
        writeInt(bos, sampleRate * 2 * 2);
        writeShort(bos, 4);              // 每帧字节
        writeShort(bos, 16);             // 位深
        writeAscii(bos, "data");
        writeInt(bos, dataBytes);
        for (int i = 0; i < n; i++) {
            writeShort(bos, pcm16(left[i]));
            writeShort(bos, pcm16(right[i]));
        }
        return bos.toByteArray();
    }

    private static int pcm16(float v) {
        double x = v;
        if (x > 1.0) x = 1.0;
        if (x < -1.0) x = -1.0;
        int s = (int) Math.round(x * 32767.0);
        if (s > 32767) s = 32767;
        if (s < -32768) s = -32768;
        return s;
    }

    private static void writeAscii(ByteArrayOutputStream b, String s) {
        for (int i = 0; i < s.length(); i++) b.write(s.charAt(i) & 0xFF);
    }

    private static void writeInt(ByteArrayOutputStream b, int v) {
        b.write(v & 0xFF);
        b.write((v >>> 8) & 0xFF);
        b.write((v >>> 16) & 0xFF);
        b.write((v >>> 24) & 0xFF);
    }

    private static void writeShort(ByteArrayOutputStream b, int v) {
        b.write(v & 0xFF);
        b.write((v >>> 8) & 0xFF);
    }
}
