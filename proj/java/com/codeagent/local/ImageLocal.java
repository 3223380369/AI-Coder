package com.codeagent.local;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;

/**
 * 手机端本地出图：和电脑版同一套东西 —— stable-diffusion.cpp 的命令行引擎，
 * 直接从安装包的原生库目录执行，不经容器，不占额外空间。
 *
 * 按「机器不受性能限制」的路线写：步数、线程、尺寸、超时全部由用户填，代码里不设天花板，
 * 只把明显不合法的值挡掉（尺寸必须是 64 的倍数且大于 0，这是模型结构决定的，不是性能限制）。
 * 没有模型就如实说没有，不拿在线图冒充本地图。
 */
public class ImageLocal {

    /** 打包进安装包时用的名字：安卓只允许从原生库目录执行代码，所以它必须以 .so 结尾。 */
    public static final String BIN = "libsdcli.so";

    public static File binary() {
        android.content.Context c = App.ctx();
        if (c == null) return null;
        File f = new File(c.getApplicationInfo().nativeLibraryDir, BIN);
        return f.exists() ? f : null;
    }

    /** 用户填的模型；没填就按扩散模型的命名特征去找，不拿聊天模型凑数。 */
    public static File model(Prefs p) {
        String m = p.str(Prefs.K_IMAGE_LOCAL_MODEL, "").trim();
        if (m.length() > 0) {
            File f = new File(m);
            return f.isFile() ? f : null;
        }
        android.content.Context c = App.ctx();
        if (c == null) return null;
        // 专用目录优先：models/sd 里放的基本就是扩散模型，通用 models 里九成是聊天/向量模型
        List<File> dirs = new ArrayList<File>();
        dirs.add(new File(c.getFilesDir(), "models/sd"));
        dirs.add(new File(c.getExternalFilesDir(null), "models/sd"));
        dirs.add(new File(c.getFilesDir(), "models"));
        dirs.add(ModelDir.dir(c));
        dirs.add(new File(c.getExternalFilesDir(null), "models"));
        for (File d : dirs) {
            File hit = firstModel(d, false);
            if (hit != null) return hit;
        }
        // 通用目录里再按名字认一遍（sd/flux/diffusion/sdxl 之类），认不出就返回 null，
        // 让调用方如实说「没有扩散模型」——以前会把 qwen 之类的聊天 gguf 当成扩散模型去跑。
        for (File d : dirs) {
            File hit = firstModel(d, true);
            if (hit != null) return hit;
        }
        return null;
    }

    /** 名字像不像扩散模型（sd/flux/diffusion/sdxl/sd15/sd3/turbo…）。 */
    private static boolean looksDiffusion(String n) {
        return n.contains("sd") || n.contains("diffus") || n.contains("flux")
                || n.contains("sdxl") || n.contains("stable") || n.contains("turbo")
                || n.contains("v1-5") || n.contains("v2-1") || n.contains("juggernaut")
                || n.contains("dreamshaper");
    }

    private static File firstModel(File dir, boolean nameMustMatch) {
        if (dir == null || !dir.isDirectory()) return null;
        File[] fs = dir.listFiles();
        if (fs == null) return null;
        File best = null;
        for (File f : fs) {
            if (f.isDirectory()) {
                File sub = firstModel(f, nameMustMatch);
                if (sub != null) return sub;
                continue;
            }
            String n = f.getName().toLowerCase(Locale.US);
            if (!(n.endsWith(".safetensors") || n.endsWith(".ckpt") || n.endsWith(".gguf"))) continue;
            // 聊天/向量模型的 gguf 不能当扩散模型：名字里带这些的一律排除
            if (n.endsWith(".gguf") && !looksDiffusion(n)) continue;
            if (nameMustMatch && !looksDiffusion(n)) continue;
            if (best == null || f.length() > best.length()) best = f;
        }
        return best;
    }

    public static String ready(Prefs p) {
        if (binary() == null) return "本地引擎没在安装包里（这个包没带）";
        if (android.os.Build.VERSION.SDK_INT < 29) {
            return "本地出图要安卓 10 及以上（引擎用到系统较新的接口），这台系统版本偏低。低版本可以继续用在线通道";
        }
        File m = model(p);
        if (m == null) return "还没有扩散模型文件，把模型放进手机里，在下面填绝对路径或用默认目录";
        return "";
    }

    /**
     * 中文提示词 → 英文画面词。CLIP 的词表里没有汉字，中文进去等于噪声，
     * 出图就是一屏扭曲的假字（实测过）。这里按常见画面词逐条替换：
     * 长词优先（「海边落日」先于「海边」「落日」），替换不掉的中文和口语动词直接去掉，
     * 最后只留 ASCII 字母、数字和逗号——宁可少几个词，也不能让汉字进 CLIP。
     */
    public static String promptToEnglish(String zh) {
        return promptToEnglish(zh, null);
    }

    /**
     * 同上，但把「词典里没有、因此被丢掉」的中文片段回填进 note。
     *
     * <p>为什么要有这个：以前没覆盖的词静默消失，实测「一只戴帽子的猫坐在窗台上」转出来是
     * 「cat windowsill」——「戴帽子的」整句没了，用户看到的图和提示词不符，却不知道是转换丢词。
     * 现在既补词（帽子/颜色/动作/服饰），也把真没覆盖到的词明说给用户。
     */
    public static String promptToEnglish(String zh, StringBuilder note) {
        if (zh == null) return "";
        String s = zh.trim();
        if (s.length() == 0) return "";
        // 长词在前，保证「晨雾」不会被「雾」先吃掉
        String[][] dict = {
                {"摄影作品", "photograph"}, {"写实照片", "realistic photo"}, {"高清", "high resolution"},
                {"超清", "ultra detailed"}, {"细节丰富", "highly detailed"}, {"暗色调", "dark tone"},
                {"水彩画", "watercolor painting"}, {"油画", "oil painting"}, {"插画", "illustration"},
                {"动漫风", "anime style"}, {"赛博朋克", "cyberpunk"}, {"中国风", "chinese style"},
                {"水墨", "ink wash"}, {"素描", "pencil sketch"}, {"3d渲染", "3d render"},
                // 服饰：以前完全没有，戴帽子这类描述会被整段丢掉
                {"戴着帽子", "wearing a hat"}, {"戴帽子", "wearing a hat"}, {"带帽子", "wearing a hat"},
                {"帽子", "hat"}, {"戴着围巾", "wearing a scarf"}, {"围巾", "scarf"},
                {"戴着眼镜", "wearing glasses"}, {"眼镜", "glasses"}, {"连衣裙", "dress"},
                {"裙子", "skirt"}, {"外套", "jacket"}, {"夹克", "jacket"}, {"手套", "gloves"},
                {"皮鞋", "leather shoes"}, {"鞋子", "shoes"}, {"背包", "backpack"},
                // 颜色
                {"红色", "red"}, {"蓝色", "blue"}, {"绿色", "green"}, {"黄色", "yellow"},
                {"白色", "white"}, {"黑色", "black"}, {"灰色", "gray"}, {"紫色", "purple"},
                {"粉色", "pink"}, {"金色", "golden"}, {"棕色", "brown"}, {"咖啡色", "brown"},
                {"橘色", "orange"}, {"彩色", "colorful"},
                // 姿态与动作
                {"坐在", "sitting on"}, {"站在", "standing on"}, {"躺在", "lying on"},
                {"趴在", "lying on"}, {"坐着", "sitting"}, {"站着", "standing"}, {"躺着", "lying down"},
                {"趴着", "lying on its front"}, {"奔跑", "running"}, {"跳跃", "jumping"},
                {"飞行", "flying"}, {"回头看", "looking back"}, {"看向镜头", "looking at camera"},
                {"看镜头", "looking at camera"}, {"微笑", "smiling"}, {"睡觉", "sleeping"},
                {"吃东西", "eating"}, {"喝水", "drinking"},
                // 形态与质感
                {"毛茸茸", "fluffy"}, {"可爱", "cute"}, {"巨大", "huge"}, {"很小", "tiny"},
                {"特写", "close-up"}, {"背景虚化", "shallow depth of field"}, {"复古", "vintage"},
                {"极简", "minimalist"}, {"发光", "glowing"}, {"透明", "transparent"},
                {"光滑", "smooth"}, {"粗糙", "rough"},
                // 常见物件
                {"纸箱", "cardboard box"}, {"箱子", "box"}, {"毛线球", "ball of yarn"},
                {"牛奶", "milk"}, {"杯子", "cup"}, {"书本", "book"}, {"椅子", "chair"},
                {"床", "bed"}, {"地毯", "carpet"}, {"窗帘", "curtain"}, {"花瓶", "vase"},
                {"台灯", "lamp"}, {"键盘", "keyboard"}, {"手机", "phone"},
                // 场景
                {"阳台", "balcony"}, {"院子", "courtyard"}, {"公园", "park"},
                {"街角", "street corner"}, {"咖啡馆", "cafe"}, {"书店", "bookstore"},
                {"图书馆", "library"}, {"办公室", "office"}, {"卧室", "bedroom"},
                {"教室", "classroom"}, {"地铁", "subway"},
                {"橘猫", "orange tabby cat"}, {"窗台", "windowsill"}, {"暖光", "warm light"},
                {"沙发", "sofa"}, {"桌子", "table"}, {"窗户", "window"}, {"桥", "bridge"},
                {"小船", "small boat"}, {"烟花", "fireworks"}, {"灯笼", "lantern"},
                {"天空", "sky"}, {"云朵", "clouds"}, {"雨伞", "umbrella"}, {"花瓣", "petals"},
                {"森林晨雾", "forest in morning mist"}, {"晨雾", "morning mist"}, {"雾气", "mist"},
                {"森林", "forest"}, {"树林", "woods"}, {"松林", "pine forest"}, {"竹林", "bamboo forest"},
                {"海边落日", "sunset over the sea"}, {"海边日落", "sunset over the sea"},
                {"落日", "sunset"}, {"日落", "sunset"}, {"日出", "sunrise"}, {"夕阳", "golden hour"},
                {"海边", "seaside"}, {"海滩", "beach"}, {"沙滩", "sandy beach"}, {"大海", "ocean"},
                {"海浪", "waves"}, {"湖泊", "lake"}, {"河流", "river"}, {"小溪", "stream"},
                {"瀑布", "waterfall"}, {"雪山", "snow mountain"}, {"山峰", "mountain peak"},
                {"山脉", "mountains"}, {"草原", "grassland"}, {"沙漠", "desert"}, {"田野", "field"},
                {"田园", "pastoral countryside"}, {"乡村", "countryside"}, {"城市夜景", "city night view"},
                {"城市", "city"}, {"夜景", "night view"}, {"街道", "street"}, {"古镇", "ancient town"},
                {"建筑", "architecture"}, {"室内", "indoor"}, {"房间", "room"}, {"厨房", "kitchen"},
                {"咖啡", "coffee"}, {"花朵", "flowers"}, {"玫瑰", "rose"}, {"樱花", "cherry blossom"},
                {"草地", "grass"}, {"树叶", "leaves"}, {"秋天", "autumn"}, {"春天", "spring"},
                {"冬天", "winter"}, {"夏天", "summer"}, {"雪景", "snow scene"}, {"下雪", "snowing"},
                {"下雨", "rainy"}, {"晴天", "sunny day"}, {"星空", "starry sky"}, {"银河", "milky way"},
                {"月亮", "moon"}, {"阳光", "sunlight"}, {"黄昏", "dusk"}, {"清晨", "early morning"},
                {"猫", "cat"}, {"小猫", "kitten"}, {"狗", "dog"}, {"小狗", "puppy"}, {"兔子", "rabbit"},
                {"鸟", "bird"}, {"老虎", "tiger"}, {"狮子", "lion"}, {"大象", "elephant"},
                {"熊猫", "panda"}, {"狐狸", "fox"}, {"马", "horse"}, {"鱼", "fish"}, {"蝴蝶", "butterfly"},
                {"女孩", "girl"}, {"男孩", "boy"}, {"女人", "woman"}, {"男人", "man"}, {"老人", "elderly person"},
                {"孩子", "child"}, {"人物", "portrait of a person"}, {"肖像", "portrait"},
                {"机器人", "robot"}, {"飞船", "spaceship"}, {"宇宙", "outer space"}, {"未来", "futuristic"},
                {"汽车", "car"}, {"摩托车", "motorcycle"}, {"火车", "train"}, {"飞机", "airplane"},
                {"咖啡杯", "coffee cup"}, {"一本书", "a book"}, {"花束", "bouquet"},
                {"苹果", "apple"}, {"红苹果", "red apple"}, {"蛋糕", "cake"}, {"面包", "bread"},
                {"生成", ""}, {"帮我", ""}, {"给我", ""}, {"画一只", ""}, {"画一张", ""},
                {"画一幅", ""}, {"画一", ""}, {"画个", ""}, {"生成一张", ""}, {"生成图片", ""},
                {"绘制", ""}, {"一张", ""}, {"一幅", ""}, {"一个", ""}, {"一只", ""}, {"图片", ""},
                {"照片", ""}, {"图像", ""}, {"的", " "}, {"请", ""}, {"想要", ""}, {"来", ""},
                {"看看", ""}, {"在", " "}, {"上", " "}, {"里", " "}, {"着", " "}, {"了", " "},
                // 单字兜底：留着会变成丢词提示里那些莫名其妙的「只」「坐」
                {"只", " "}, {"坐", "sitting"}, {"站", "standing"}, {"躺", "lying"},
                // 量词：2027-01-01「画一张图片：海边落日，一只小船」实测，「一」被「画一」吃掉后
                // 剩个「张」，丢词提示就报「张」没英文对照，纯属噪声。量词没有画面含义，直接吃掉。
                {"张", " "}, {"幅", " "}, {"条", " "}, {"件", " "}, {"座", " "}, {"片", " "}
        };
        String low = s.toLowerCase(Locale.US);
        // 分两遍：先把两字以上的词换掉，再换单字。
        // 否则「熊猫」会先被单字的「猫」吃掉，变成 cat（这个坑实测踩过）。
        for (int pass = 0; pass < 2; pass++) {
            for (String[] kv : dict) {
                boolean single = kv[0].length() == 1;
                if ((pass == 0) == single) continue;
                // 用空格拼接，不要插逗号：插了会把「sitting on」「windowsill」「red」「scarf」
                // 这类本来该连读的短语切断（实测出来是「sitting on , windowsill , red , scarf」）。
                if (low.contains(kv[0])) low = low.replace(kv[0], " " + kv[1] + " ");
            }
        }
        // 剩下没被词典覆盖的汉字、全角标点、emoji 一律丢掉，别让它们进 CLIP。
        // 这里手写逐字符过滤，不用带 unicode 转义的正则——源码里那种写法会被预处理器吃掉。
        // 丢的时候把连续汉字片段记下来，最后如实告诉用户哪些词没转过去。
        StringBuilder sb = new StringBuilder();
        StringBuilder cn = new StringBuilder();
        java.util.List<String> dropped = new java.util.ArrayList<String>();
        for (int i = 0; i < low.length(); i++) {
            char c = low.charAt(i);
            boolean cjk = c >= '\u4e00' && c <= '\u9fff';
            if (cjk) {
                cn.append(c);
                continue;
            }
            if (cn.length() > 0) {
                String w = cn.toString();
                if (!dropped.contains(w)) dropped.add(w);
                cn.setLength(0);
            }
            boolean keep = (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || c == ',' || c == ' ' || c == '-';
            sb.append(keep ? c : ' ');
        }
        if (cn.length() > 0) {
            String w = cn.toString();
            if (!dropped.contains(w)) dropped.add(w);
        }
        String out = sb.toString().replaceAll("\\s+", " ").trim();
        out = out.replaceAll("(^\\s*,+)|(,+\\s*$)", "").replaceAll("(,\\s*){2,}", ", ").trim();
        if (note != null && dropped.size() > 0) {
            note.append("提示词里这些词没有英文对照、喂给 CLIP 会被丢掉：");
            for (int i = 0; i < dropped.size(); i++) {
                if (i > 0) note.append("、");
                note.append(dropped.get(i));
            }
            note.append("。要它们真出现在画面里，请直接写英文（例如 wearing a hat / red dress），或换个说法。");
        }
        if (!out.matches(".*[a-z].*")) return "";
        return out;
    }

    /** 有没有汉字。用来决定要不要先转英文。 */
    public static boolean hasCjk(String s) {
        if (s == null) return false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '\u4e00' && c <= '\u9fff') return true;
        }
        return false;
    }

    public static boolean available(Prefs p) {
        // 以前这里只判「有二进制 + 有模型」，不看系统版本，和 ready() 两套口径：
        // 界面上写着可用、点下去才因为安卓版本低失败。现在统一走 ready()。
        return ready(p).length() == 0;
    }

    /** 兼容一个真实存在的构造：SDXL / Flux 这类要分别给扩散主干、文本编码器、VAE。 */
    private static void addIfExists(List<String> cmd, String flag, String path) {
        if (path == null) return;
        String v = path.trim();
        if (v.length() == 0) return;
        if (!new File(v).isFile()) return;
        cmd.add(flag);
        cmd.add(v);
    }

    /** 扩散模型要求尺寸是 64 的倍数；只做对齐，不设上限。 */
    public static int align(int v, int def) {
        int x = v <= 0 ? def : v;
        x = Math.max(64, x);
        return (x / 64) * 64;
    }

    /**
     * 默认出图边长按这台机器的内存现算，不写死 512。
     * 实测这台 6 GB / 6 核的机器：512×512、20 步跑了 19 分钟还没出图，只能中途停掉；
     * 384×384 能在十几分钟内落盘（开着 --vae-tiling 不会被系统杀），256×256 两分钟出。
     * 写死 512 等于默认给用户一个跑不出结果的配置。
     */
    public static int defaultSize() {
        long gb = totalRamGb();
        if (gb >= 7.5) return 512;
        if (gb >= 5) return 384;
        return 320;
    }

    /** 把内存与推荐尺寸写成一句人话，设置页和出图前的提示都用它，避免文案写死。 */
    public static String sizeAdvice() {
        double gbExact = totalRamGbExact();
        long gb = totalRamGb();
        int s = defaultSize();
        String ram = gb >= 7.5 ? "8 GB 以上" : gb >= 5 ? "6 GB 级" : "4 GB 级";
        String est = s >= 512 ? "几分钟级" : s >= 384 ? "十几分钟级" : "几分钟级";
        return "本机内存约 " + String.format(java.util.Locale.US, "%.1f", gbExact) + " GB（" + ram
                + "），纯 CPU 出图推荐 " + s + "×" + s + "，耗时约" + est
                + "；实测 6 GB 机器上 512×512、20 步跑 19 分钟还没出图，别硬上。"
                + "想要几十秒出图，换 sd-turbo / LCM 这类 4 步模型并让步数填 4。";
    }

    private static double totalRamGbExact() {
        try {
            android.content.Context c = App.ctx();
            if (c == null) return 0;
            android.app.ActivityManager am = (android.app.ActivityManager)
                    c.getSystemService(android.content.Context.ACTIVITY_SERVICE);
            if (am == null) return 0;
            android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            return mi.totalMem / (1024.0 * 1024.0 * 1024.0);
        } catch (Throwable ignored) {
            return 0;
        }
    }

    private static long totalRamGb() {
        return (long) totalRamGbExact();
    }

    /**
     * 当前正在跑的扩散进程。
     *
     * <p>为什么要留一个静态引用：出图是提示词外面直通的（不走模型那套取消机制），
     * 2027-01-01 实测点界面上的「停止」之后，libsdcli.so 还在满 CPU 跑，
     * 用户干等十几分钟没法中断。停止必须真的能把这个子进程杀掉。</p>
     */
    private static volatile Process current;

    /** 上一轮是不是被用户点「停止」掐掉的。用来说明回执，别把它报成引擎故障。 */
    private static volatile boolean cancelled;

    /** 现在有没有在跑扩散（界面判断要不要提示「已停止」用）。 */
    public static boolean isRunning() {
        return current != null;
    }

    /** 停掉正在跑的出图进程（没有在跑就什么都不做）。 */
    public static void cancel() {
        Process p = current;
        if (p == null) return;
        cancelled = true;
        try {
            p.destroyForcibly();
        } catch (Throwable ignored) {
        }
    }

    public static ImageGen.Result generate(Workspace ws, Prefs p, String prompt) {
        ImageGen.Result r = new ImageGen.Result();
        cancelled = false;
        r.via = "local";
        File bin = binary();
        if (bin == null) {
            r.error = "这个安装包里没带本地出图引擎";
            return r;
        }
        File m = model(p);
        if (m == null) {
            r.error = "没有扩散模型文件：请把 .safetensors / .ckpt / .gguf 模型放进手机的 models 目录，或在设置里填绝对路径";
            return r;
        }
        String pt = prompt == null ? "" : prompt.trim();
        if (pt.length() == 0) {
            r.error = "提示词是空的";
            return r;
        }
        // sd-v1.5 / SDXL 的文本编码器（CLIP）只认英文词表：直接喂中文，扩散出来的是一团乱码。
        // 实测同一台机器、同样 384×384 / 20 步，英文「a small red apple…」出的是写实苹果，
        // 中文「生成一张森林晨雾的图片」出来是一屏扭曲的假字。所以这里先做中→英转换。
        String ptSd = pt;
        if (hasCjk(pt)) {
            StringBuilder lost = new StringBuilder();
            ptSd = promptToEnglish(pt, lost);
            if (ptSd.length() == 0) {
                ptSd = "a beautiful detailed scene, natural light, high quality";
                r.note = "这个扩散模型的文本编码器只认英文，中文没法直接转成画面词，"
                        + "这次按「一张细节丰富的场景照」泛化出图。想要精准画面，请用英文描述"
                        + "（例如 forest in morning mist），或换成 Qwen-Image 这类自带中文文本编码器的模型。";
            } else {
                r.note = "提示词已按词典转成英文再喂扩散模型（CLIP 不认中文）：" + ptSd;
            }
            if (lost.length() > 0) {
                // 丢词必须让用户看见：以前「戴帽子的」整段消失，图和描述不符却没人知道为什么
                r.note = (r.note == null ? "" : r.note + "\n") + "⚠️ " + lost.toString();
            }
            App.append("debug_pipeline.txt", "[出图] 中文提示词转英文：" + ptSd
                    + (lost.length() > 0 ? " | 丢词：" + lost : ""));
        }
        int w = align(p.i(Prefs.K_IMAGE_W, defaultSize()), 512);
        int h = align(p.i(Prefs.K_IMAGE_H, defaultSize()), 512);
        int steps = Math.max(1, p.i(Prefs.K_IMAGE_LOCAL_STEPS, 20));
        int threads = Math.max(0, p.i(Prefs.K_IMAGE_LOCAL_THREADS, 0));
        // 种子：设置里填了就用它（同提示词可复现），填 -1 或留空才随机。
        // 以前完全忽略设置、每次自己随机，和「同设置同结果」的承诺不符。
        int seedCfg = p.i(Prefs.K_IMAGE_LOCAL_SEED, -1);
        long seed = seedCfg >= 0 ? seedCfg : new Random().nextInt(2000000000);
        String neg = p.str(Prefs.K_IMAGE_LOCAL_NEGATIVE, "").trim();

        String stamp = new java.text.SimpleDateFormat("yyyyMMdd-HHmmss", Locale.CHINA)
                .format(new java.util.Date());
        String name = "image-" + stamp + ".png";
        File out = ws.resolve(name);
        if (out == null) {
            r.error = "文件名不合法";
            return r;
        }

        List<String> cmd = new ArrayList<String>();
        cmd.add(bin.getAbsolutePath());
        // SDXL / Flux 不能只传一个 --model：主权重、文本编码器、VAE 是分开的文件。
        // 用户在设置里填了这些就用它们；一个都没填才退回单文件模式。
        String diffusion = p.str(Prefs.K_IMAGE_LOCAL_DIFFUSION, "").trim();
        if (diffusion.length() > 0 && new File(diffusion).isFile()) {
            cmd.add("--diffusion-model");
            cmd.add(diffusion);
        } else {
            cmd.add("--model");
            cmd.add(m.getAbsolutePath());
        }
        addIfExists(cmd, "--clip_l", p.str(Prefs.K_IMAGE_LOCAL_CLIP_L, ""));
        addIfExists(cmd, "--clip_g", p.str(Prefs.K_IMAGE_LOCAL_CLIP_G, ""));
        addIfExists(cmd, "--t5xxl", p.str(Prefs.K_IMAGE_LOCAL_T5XXL, ""));
        // Z-Image / Qwen-Image / MOSS 这类 DiT 不用 CLIP+T5，而是用一个 LLM 当文本编码器（Qwen3-4B / Qwen3-VL）。
        addIfExists(cmd, "--llm", p.str(Prefs.K_IMAGE_LOCAL_LLM, ""));
        String loraDir = p.str(Prefs.K_IMAGE_LOCAL_LORA_DIR, "").trim();
        if (loraDir.length() > 0 && new File(loraDir).isDirectory()) {
            cmd.add("--lora-model-dir");
            cmd.add(loraDir);
        }
        String vae = p.str(Prefs.K_IMAGE_LOCAL_VAE, "").trim();
        if (vae.length() > 0) {
            cmd.add("--vae");
            cmd.add(vae);
        }
        cmd.add("--prompt");
        cmd.add(ptSd);
        if (neg.length() > 0) {
            cmd.add("--negative-prompt");
            cmd.add(neg);
        }
        cmd.add("--width");
        cmd.add(String.valueOf(w));
        cmd.add("--height");
        cmd.add(String.valueOf(h));
        cmd.add("--steps");
        cmd.add(String.valueOf(steps));
        cmd.add("--seed");
        cmd.add(String.valueOf(seed));
        String sampler = p.str(Prefs.K_IMAGE_LOCAL_SAMPLER, "").trim();
        if (sampler.length() > 0) {
            cmd.add("--sampling-method");
            cmd.add(sampler);
        }
        if (threads > 0) {
            cmd.add("--threads");
            cmd.add(String.valueOf(threads));
        }
        // VAE 解码是整条链里最吃内存的一步：512×512 在 6 GB 设备上会被系统直接杀掉
        // （实测：采样 779 s 跑完，VAE 阶段进程消失、没有产物）。分块解码后同样的图能出，
        // 384×384 全流程 658 s 落盘成功，所以这里固定开 tiling，用一点速度换「不会白跑」。
        cmd.add("--vae-tiling");
        cmd.add("-o");
        cmd.add(out.getAbsolutePath());

        Process proc = null;
        StringBuilder tail = new StringBuilder();
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.directory(ws.dir());
            pb.redirectErrorStream(true);
            pb.environment().put("LD_LIBRARY_PATH",
                    new File(bin.getAbsolutePath()).getParent());
            proc = pb.start();
            current = proc;
            try {
                proc.getOutputStream().close();
            } catch (Throwable ignored) {
            }
            final Process fp = proc;
            final StringBuilder sb = new StringBuilder();
            Thread t = new Thread(new Runnable() {
                public void run() {
                    try {
                        BufferedReader br = new BufferedReader(new InputStreamReader(fp.getInputStream()));
                        String ln;
                        while ((ln = br.readLine()) != null) {
                            synchronized (sb) {
                                sb.append(ln).append('\n');
                                if (sb.length() > 12000) sb.delete(0, sb.length() - 8000);
                            }
                        }
                    } catch (Throwable ignored) {
                    }
                }
            });
            t.setDaemon(true);
            t.start();
            int timeoutSec = Math.max(0, p.i(Prefs.K_IMAGE_LOCAL_TIMEOUT, 0));
            if (timeoutSec > 0) {
                boolean done = proc.waitFor(timeoutSec, java.util.concurrent.TimeUnit.SECONDS);
                if (!done) {
                    // 扩散引擎收到普通终止信号常常不退出，会留一个跑满 CPU 的进程。
                    proc.destroy();
                    proc.destroyForcibly();
                    synchronized (sb) {
                        tail = new StringBuilder(sb);
                    }
                    out.delete();
                    r.error = "本地出图超时（超过 " + timeoutSec + " 秒）。最后一段输出：\n" + lastLines(tail, 12);
                    return r;
                }
            } else {
                proc.waitFor();
            }
            t.join(1500);
            int code = proc.exitValue();
            synchronized (sb) {
                tail = new StringBuilder(sb);
            }
            if (code != 0) {
                out.delete();
                // 被用户点「停止」杀掉时退出码是 137（SIGKILL），不是引擎自己崩了：
                // 这两种情况要分开说，否则回执会写成「本地引擎退出码 137」，让人以为出图坏了。
                r.error = cancelled
                        ? "已按你的要求停止：扩散引擎被终止，这一轮没有产出图片（点一次重新发送就会重新跑）。"
                        : "本地引擎退出码 " + code + "。输出：\n" + lastLines(tail, 12);
                return r;
            }
            if (!out.isFile() || out.length() < 1024) {
                out.delete();
                r.error = "本地引擎跑完了但没有有效图片。输出：\n" + lastLines(tail, 12);
                return r;
            }
            r.ok = true;
            r.file = name;
            r.bytes = out.length();
            // 出图结果除了留在工作区，再往 Download/AI码匠 放一份：手机文件管理器、相册直接能看到，
            // 不用再进 App 的私有目录里翻。
            String pub = Util.exportPublic(out);
            String keep = r.note == null ? "" : r.note.trim();
            if (pub.length() > 0) {
                r.note = (keep.length() > 0 ? keep + "\n" : "") + "已另存到 " + pub;
            }
            return r;
        } catch (Throwable e) {
            if (proc != null) {
                try {
                    proc.destroy();
                } catch (Throwable ignored) {
                }
            }
            out.delete();
            r.error = "本地出图失败：" + e;
            return r;
        } finally {
            // 正常结束、超时被杀、或用户点了停止，都要把引用放掉：
            // 留着旧句柄，下一次「停止」就会去杀一个已经不在的进程。
            current = null;
        }
    }

    private static String lastLines(StringBuilder sb, int n) {
        String[] ls = sb.toString().trim().split("\n");
        int from = Math.max(0, ls.length - n);
        StringBuilder b = new StringBuilder();
        for (int i = from; i < ls.length; i++) {
            if (b.length() > 0) b.append('\n');
            b.append(ls[i]);
        }
        return b.toString();
    }
}
