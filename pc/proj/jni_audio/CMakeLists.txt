cmake_minimum_required(VERSION 3.22.1)
project(whisperjni CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(WHISPER_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src/whisper.cpp-master)

# whisper.cpp 的构建开关：只要库，不要示例/测试/服务端，也别让它自己开 OpenMP
set(BUILD_SHARED_LIBS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(WHISPER_BUILD_SERVER OFF CACHE BOOL "" FORCE)
set(WHISPER_CURL OFF CACHE BOOL "" FORCE)
set(GGML_OPENMP OFF CACHE BOOL "" FORCE)
set(GGML_LLAMAFILE OFF CACHE BOOL "" FORCE)

add_subdirectory(${WHISPER_DIR} ${CMAKE_CURRENT_BINARY_DIR}/whisper)

add_library(whisperjni SHARED whisper_jni.cpp)
target_include_directories(whisperjni PRIVATE
        ${WHISPER_DIR}/include
        ${WHISPER_DIR}/ggml/include)
target_link_libraries(whisperjni whisper log android)
target_compile_options(whisperjni PRIVATE -O3 -ffast-math -fno-finite-math-only)
# Android 15+ / 16KB 页设备要求所有 ELF 段按 16KB 对齐，否则系统直接弹「应用兼容性」警告。
# whisper 默认按 4KB 链接，这里显式抬到 16384。
target_link_options(whisperjni PRIVATE -Wl,-z,max-page-size=16384)
