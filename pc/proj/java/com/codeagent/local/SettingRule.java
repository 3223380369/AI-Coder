package com.codeagent.local;

/**
 * 保存设置时的取值规则：先取输入框里的文字，取不到就用已存值，再按该字段自己的上下限夹一次。
 *
 * 只有纯计算、不碰界面，所以能在电脑上直接跑用例验证。
 * 规则集中在这里，改某个字段的上下限不用再翻遍设置页四十多处 Math.max/Math.min。
 *
 * 三条铁律：
 * 1. 输入框还没建（懒加载时页面没打开过）→ 用已存值，绝不能拿写死的默认值把调好的参数冲掉；
 * 2. 输入框在但填的不是数字（清空了、写错了）→ 也用已存值，不因为手滑把配置清零；
 * 3. 上下限只保证落在合法区间，不按机型加天花板，性能参数由用户自己定。
 */
public final class SettingRule {

    private SettingRule() {
    }

    /** 文字 → 整数：空白或非数字回落 stored，再夹到 [min, max]。 */
    public static int in(String raw, int stored, int min, int max) {
        int v = stored;
        if (raw != null) {
            String t = raw.trim();
            if (t.length() > 0) {
                try {
                    v = Integer.parseInt(t);
                } catch (Throwable ignore) {
                    v = stored;
                }
            }
        }
        if (v < min) v = min;
        if (v > max) v = max;
        return v;
    }

    /** 文字 → 小数：空白或非数字回落 stored，再夹到 [min, max]。 */
    public static float fl(String raw, float stored, float min, float max) {
        float v = stored;
        if (raw != null) {
            String t = raw.trim();
            if (t.length() > 0) {
                try {
                    v = Float.parseFloat(t);
                } catch (Throwable ignore) {
                    v = stored;
                }
            }
        }
        if (v < min) v = min;
        if (v > max) v = max;
        return v;
    }
}
