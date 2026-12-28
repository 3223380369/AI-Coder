// 完整 jinja 对话模板渲染：直接把上游 llama.cpp 的 common/jinja 编进来用。
//
// 背景：本地 llama.cpp 的 llama_chat_apply_template 只支持一小撮模板写法，
// 遇到 tools-jinja（raise_exception、| default()、namespace、宏）会返回 <0，
// 上层只能退回 chatml；对 K2-Horizon、Spark 这类自定义词表的模型，chatml 的
// <|im_start|> 根本不在词表里，提示词整个错掉，输出变成乱码。
//
// 这里不做任何「猜模板」，完全按 GGUF 里 tokenizer.chat_template 的原文渲染。

#include "chat_jinja.h"

#include "json.h"          // common_json（common/ 目录下，nlohmann 的薄封装）
#include "jinja/lexer.h"
#include "jinja/parser.h"
#include "jinja/runtime.h"
#include "jinja/value.h"

#include <nlohmann/json.hpp>

#include <exception>
#include <string>
#include <vector>

std::string chat_jinja_render(const std::string & tmpl,
                              const std::vector<std::string> & roles,
                              const std::vector<std::string> & contents,
                              bool add_assistant,
                              const std::string & bos,
                              const std::string & eos,
                              bool enable_thinking,
                              bool strip_bos,
                              std::string & err) {
    err.clear();
    if (tmpl.empty()) {
        err = "模型没有自带对话模板";
        return std::string();
    }
    try {
        // 1) 编译模板（每次调用编一次；43KB 的模板也就几毫秒，比不上一次推理）
        jinja::lexer lexer;
        jinja::lexer_result lr = lexer.tokenize(tmpl);
        jinja::program prog = jinja::parse_from_tokens(lr);

        // 2) 准备变量：messages / bos_token / eos_token / enable_thinking / add_generation_prompt
        //    不塞 tools —— 模板里都是 `if tools is defined` 或 `if tools`，未定义就是「没有工具」，
        //    正是我们要的（本机工具由外层提示词描述，不走模型的 tool_call 协议）。
        nlohmann::json inp;
        inp["messages"] = nlohmann::json::array();
        const size_t n = roles.size() < contents.size() ? roles.size() : contents.size();
        for (size_t i = 0; i < n; i++) {
            nlohmann::json m;
            m["role"]    = roles[i];
            m["content"] = contents[i];
            inp["messages"].push_back(std::move(m));
        }
        inp["bos_token"]       = bos;
        inp["eos_token"]       = eos;
        inp["enable_thinking"] = enable_thinking;
        if (add_assistant) inp["add_generation_prompt"] = true;

        const common_json vars = common_json::parse(inp.dump());

        // 3) 渲染
        jinja::context ctx(lr.source);
        jinja::global_from_json(ctx, vars, 0);
        ctx.set_val("bos_token", jinja::mk_val<jinja::value_string>(bos));
        ctx.set_val("eos_token", jinja::mk_val<jinja::value_string>(eos));

        jinja::runtime rt(ctx);
        const jinja::value results = rt.execute(prog);
        std::string out = jinja::runtime::gather_string_parts(results)->as_string().str();

        // 4) 模板里的 {{bos_token}} 已经拼进开头，而分词时 add_special 会再加上一个 BOS，
        //    去掉重复的那个（与上游 common_chat_template_direct_apply 的处理一致）。
        if (strip_bos && !bos.empty() && out.size() >= bos.size() && out.compare(0, bos.size(), bos) == 0) {
            out.erase(0, bos.size());
        }
        if (out.empty()) {
            err = "模板渲染结果为空";
            return std::string();
        }
        return out;
    } catch (const std::exception & ex) {
        err = ex.what();
        return std::string();
    } catch (...) {
        err = "模板渲染抛出未知异常";
        return std::string();
    }
}
