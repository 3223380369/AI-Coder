cmake_minimum_required(VERSION 3.18)
project(llamajni CXX C)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(LLAMA_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src/llamacpp/llama.cpp-master)

set(BUILD_SHARED_LIBS       OFF CACHE BOOL "" FORCE)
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

add_subdirectory(${LLAMA_DIR} ${CMAKE_BINARY_DIR}/llama.cpp)

# 多模态：mtmd 是 llama.cpp 官方给「文本 + 图片」用的公共库，Ollama 的视觉能力也是它。
# 不编译视频那一路（依赖 ffmpeg 子进程），音频/视频支持关掉，只留图片 + 文本。
set(MTMD_VIDEO OFF CACHE BOOL "" FORCE)
add_subdirectory(${LLAMA_DIR}/tools/mtmd ${CMAKE_BINARY_DIR}/mtmd)

add_library(llamajni SHARED llama_jni.cpp)
target_include_directories(llamajni PRIVATE
        ${LLAMA_DIR}/include
        ${LLAMA_DIR}/ggml/include
        ${LLAMA_DIR}/tools/mtmd)
target_compile_options(llamajni PRIVATE -O3 -fexceptions)
target_link_libraries(llamajni PRIVATE llama mtmd ggml log android)

# 安卓 16KB 页设备（Android 15+ 部分机型）要求 so 段对齐到 16KB，否则加载失败。
# 这里显式指定，避免依赖 NDK 默认值。
target_link_options(llamajni PRIVATE
        "-Wl,-z,max-page-size=16384"
        "-Wl,-z,common-page-size=16384")