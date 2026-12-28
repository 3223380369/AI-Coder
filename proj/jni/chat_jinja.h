#pragma once

#include <string>
#include <vector>

// 用 llama.cpp 仓库自带的完整 jinja 渲染器（common/jinja）渲染模型自带对话模板。
//
// 为什么不用 llama_chat_apply_template：
//   它只认一小撮固定写法，遇到 tools-jinja 这类模板（raise_exception / | default(...) /
//   namespace / 宏 / set 表达式）直接返回 <0，调用方只能退回 chatml。可这些模型的词表
//   根本不认 <|im_start|>，提示词一错，输出就是乱码（K2-Horizon、Spark 实测如此）。
//
// 失败时返回空串并把原因写进 err，调用方据此回退旧路径，不影响已有模型。
std::string chat_jinja_render(const std::string & tmpl,
                              const std::vector<std::string> & roles,
                              const std::vector<std::string> & contents,
                              bool add_assistant,
                              const std::string & bos,
                              const std::string & eos,
                              bool enable_thinking,
                              bool strip_bos,
                              std::string & err);
