package com.codeagent.local;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.View.OnClickListener;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * 设置页的控件工厂：页面里反复出现的"分组标题 / 说明文字 / 勾选框 / 输入框 / 按钮 / 保存条"统一在这里造，
 * 样式只写一遍。
 *
 * 单独成类的好处是：以后把某个设置页拆成独立文件时，构建代码可以直接拿这套控件，不用再依赖设置页本体。
 */
final class UiKit {

    private final Context ctx;

    UiKit(Context c) {
        this.ctx = c;
    }

    Context ctx() {
        return ctx;
    }

    /** 页面容器：上下留白，底部多留一点，免得最后一个控件贴着屏幕边。 */
    LinearLayout newBody() {
        LinearLayout body = new LinearLayout(ctx);
        body.setOrientation(LinearLayout.VERTICAL);
        int p = Util.dp(ctx, 14);
        body.setPadding(p, Util.dp(ctx, 6), p, Util.dp(ctx, 28));
        return body;
    }

    ScrollView wrapPage(LinearLayout body) {
        ScrollView sv = new ScrollView(ctx);
        sv.setFillViewport(true);
        sv.setClipToPadding(false);
        sv.addView(body, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));
        return sv;
    }

    /** 分组小标题：小字号 + 加字距，靠这个拉开层级，不用大标题堆。 */
    TextView groupLabel(String s) {
        TextView tv = new TextView(ctx);
        tv.setText(s);
        tv.setTextColor(ctx.getResources().getColor(R.color.sub));
        tv.setTextSize(11.5f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setLetterSpacing(0.12f);
        tv.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 16), 0, Util.dp(ctx, 6));
        return tv;
    }

    TextView hint(String s) {
        TextView tv = new TextView(ctx);
        tv.setText(s);
        tv.setTextColor(ctx.getResources().getColor(R.color.sub));
        tv.setTextSize(11.5f);
        tv.setLineSpacing(Util.dp(ctx, 2), 1f);
        tv.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 4), Util.dp(ctx, 4), Util.dp(ctx, 4));
        return tv;
    }

    CheckBox check(String label, boolean on) {
        CheckBox cb = new CheckBox(ctx);
        cb.setText(label);
        cb.setTextColor(ctx.getResources().getColor(R.color.text));
        cb.setTextSize(13.5f);
        cb.setChecked(on);
        cb.setPadding(0, Util.dp(ctx, 2), 0, Util.dp(ctx, 2));
        return cb;
    }

    TextView button(String label, OnClickListener l) {
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextSize(12.5f);
        tv.setTextColor(ctx.getResources().getColor(R.color.accent));
        tv.setPadding(Util.dp(ctx, 12), Util.dp(ctx, 9), Util.dp(ctx, 12), Util.dp(ctx, 9));
        tv.setBackground(roundFill(ctx.getResources().getColor(R.color.card), 14, true));
        tv.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = Util.dp(ctx, 6);
        tv.setLayoutParams(lp);
        return tv;
    }

    /** 底部「保存本页设置」大按钮；点下去做什么由调用方决定。 */
    TextView saveButton(final Runnable onSave) {
        TextView save = new TextView(ctx);
        save.setText("保存本页设置");
        save.setGravity(Gravity.CENTER);
        save.setTextColor(0xFFFFFFFF);
        save.setTypeface(Typeface.DEFAULT_BOLD);
        save.setTextSize(14f);
        save.setPadding(0, Util.dp(ctx, 13), 0, Util.dp(ctx, 13));
        save.setBackground(roundFill(ctx.getResources().getColor(R.color.accent), 20, true));
        LinearLayout.LayoutParams slp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        slp.topMargin = Util.dp(ctx, 20);
        save.setLayoutParams(slp);
        save.setOnClickListener(new OnClickListener() {
            @Override
            public void onClick(View v) {
                if (onSave != null) onSave.run();
            }
        });
        return save;
    }

    /** 一个带标题的输入框，返回输入控件本身，调用方自己存字段。 */
    EditText fieldGroup(LinearLayout parent, String label, String value, int inputType) {
        LinearLayout box = new LinearLayout(ctx);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(Util.dp(ctx, 4), Util.dp(ctx, 6), Util.dp(ctx, 4), Util.dp(ctx, 2));
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextColor(ctx.getResources().getColor(R.color.sub));
        tv.setTextSize(11.5f);
        box.addView(tv);
        EditText et = new EditText(ctx);
        et.setText(value);
        et.setTextColor(ctx.getResources().getColor(R.color.text));
        et.setTextSize(13f);
        et.setInputType(inputType);
        et.setSingleLine(inputType != (InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE));
        et.setBackground(roundFill(ctx.getResources().getColor(R.color.card), 14, false));
        et.setPadding(Util.dp(ctx, 12), Util.dp(ctx, 8), Util.dp(ctx, 12), Util.dp(ctx, 8));
        box.addView(et);
        parent.addView(box);
        return et;
    }

    TextView pill(String label, OnClickListener l) {
        TextView tv = new TextView(ctx);
        tv.setText(label);
        tv.setTextSize(13f);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setGravity(Gravity.CENTER);
        tv.setPadding(Util.dp(ctx, 18), Util.dp(ctx, 10), Util.dp(ctx, 18), Util.dp(ctx, 10));
        tv.setOnClickListener(l);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = Util.dp(ctx, 8);
        tv.setLayoutParams(lp);
        return tv;
    }

    /** 一排三格数据（值大、标签小），用来在顶部一眼看状态。 */
    TextView statCell(LinearLayout parent, String label, String value) {
        LinearLayout col = new LinearLayout(ctx);
        col.setOrientation(LinearLayout.VERTICAL);
        parent.addView(col, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        TextView v = new TextView(ctx);
        v.setText(value);
        v.setTextSize(16f);
        v.setTypeface(Typeface.DEFAULT_BOLD);
        v.setTextColor(ctx.getResources().getColor(R.color.text));
        col.addView(v);
        TextView l = new TextView(ctx);
        l.setText(label);
        l.setTextSize(10.5f);
        l.setTextColor(ctx.getResources().getColor(R.color.sub));
        col.addView(l);
        return v;
    }

    void stylePill(TextView tv, boolean on) {
        tv.setBackground(roundFill(ctx.getResources().getColor(on ? R.color.accent : R.color.card), 18, true));
        tv.setTextColor(ctx.getResources().getColor(on ? R.color.bg : R.color.sub));
    }

    /** 大圆角填充 + 可选水波纹（"按下有反应"就靠这一层）。 */
    Drawable roundFill(int color, int radiusDp, boolean ripple) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(Util.dp(ctx, radiusDp));
        if (!ripple) return g;
        return new RippleDrawable(ColorStateList.valueOf(0x33FFFFFF), g, null);
    }
}
