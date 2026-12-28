cmake_minimum_required(VERSION 3.18)
project(llamajni CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(LLAMA_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src/llamacpp/llama.cpp-1.2.0)

# 单包适配全网的开关：ON 时 llama/ggml 全部编成共享库，并由 ggml 的 DL 机制
# 生成多份 libggml-cpu-*.so（armv8-a / +dotprod / +i8mm / +sve ...），
# 运行时由 ggml_backend_load_all_from_path 按设备实际指令集自动挑最优的一份。
# OFF 时退回原来的全静态单 .so（老行为，兼容旧打包流程）。
option(CODEAGENT_DYNAMIC_BACKENDS "共享库 + 多档 CPU 后端按需加载" OFF)
if (CODEAGENT_DYNAMIC_BACKENDS)
    set(BUILD_SHARED_LIBS ON  CACHE BOOL "" FORCE)
else()
    set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
endif()
set(LLAMA_BUILD_TESTS       OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES    OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_TOOLS       OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER      OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_COMMON      OFF CACHE BOOL "" FORCE)
set(LLAMA_CURL              OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_TESTS        OFF CACHE BOOL "" FORCE)
set(GGML_BUILD_EXAMPLES     OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP             OFF CACHE BOOL "" FORCE)
set(GGML_CCACHE             OFF CACHE BOOL "" FORCE)

# 安卓 16KB 页设备（Android 15+ 部分机型）要求 so 段对齐到 16KB，否则加载失败。
# 全局设置：共享库模式下 llama/ggml/各后端 .so 也要满足，不能只给 llamajni 加。
add_link_options("-Wl,-z,max-page-size=16384" "-Wl,-z,common-page-size=16384")

add_subdirectory(${LLAMA_DIR} ${CMAKE_BINARY_DIR}/llama.cpp)

# 多模态：mtmd 是 llama.cpp 官方给「文本 + 图片」用的公共库，Ollama 的视觉能力也是它。
# 不编译视频那一路（依赖 ffmpeg 子进程），音频/视频支持关掉，只留图片 + 文本。
set(MTMD_VIDEO OFF CACHE BOOL "" FORCE)
add_subdirectory(${LLAMA_DIR}/tools/mtmd ${CMAKE_BINARY_DIR}/mtmd)

# 完整 jinja 模板渲染：把上游 common/jinja 编进来（只有这几个 .cpp 有实际依赖）。
# 没有它，tools-jinja 类模板只能退回 chatml，模型特殊 token 全错，输出是乱码。
set(JINJA_DIR ${LLAMA_DIR}/common)

add_library(llamajni SHARED
        llama_jni.cpp
        chat_jinja.cpp
        ${JINJA_DIR}/jinja/value.cpp
        ${JINJA_DIR}/jinja/runtime.cpp
        ${JINJA_DIR}/jinja/lexer.cpp
        ${JINJA_DIR}/jinja/parser.cpp
        ${JINJA_DIR}/jinja/string.cpp
        ${JINJA_DIR}/json.cpp
        ${JINJA_DIR}/unicode.cpp)
target_include_directories(llamajni PRIVATE
        ${LLAMA_DIR}/include
        ${LLAMA_DIR}/ggml/include
        ${LLAMA_DIR}/tools/mtmd
        ${JINJA_DIR}
        ${LLAMA_DIR}/vendor)
target_compile_options(llamajni PRIVATE -O3 -fexceptions)
target_link_libraries(llamajni PRIVATE llama mtmd ggml log android dl)

# 安卓 16KB 页设备（Android 15+ 部分机型）要求 so 段对齐到 16KB，否则加载失败。
# 这里显式指定，避免依赖 NDK 默认值。
target_link_options(llamajni PRIVATE
        "-Wl,-z,max-page-size=16384"
        "-Wl,-z,common-page-size=16384")