package com.codeagent.local.tool;

import com.codeagent.local.*;

/**
 * 一条指令 = 一个工具。
 *
 * 以前所有指令都挤在主循环的一大串条件判断里，加一个能力就要动主类、且越加越乱。
 * 从这一版起：新能力各自写成一个类，实现本接口后在 Tools 里登记一行，
 * 主循环只负责查表分发，不再关心具体是谁。
 *
 * run 的约定：
 *  - arg 是指令冒号后面那截（一行内），可能为空；
 *  - body 是指令后面第一个代码块里的正文（已剥掉 ``` 标记），可能为 null；
 *  - 返回值直接作为工具结果喂回模型，必须写清成功/失败与真实数据，不许编造；
 *  - 抛异常会被主循环接住并原样告知模型，不要用返回值假装成功。
 */
public interface Tool {

    /** 指令名，大写，例如 EDIT。 */
    String name();

    /** 给系统提示词用的一行说明：什么时候该用、参数怎么写。 */
    String help();

    String run(ToolCtx c, String arg, String body) throws Exception;
}
