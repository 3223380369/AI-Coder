# Install script for directory: D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml

# Set the install prefix
if(NOT DEFINED CMAKE_INSTALL_PREFIX)
  set(CMAKE_INSTALL_PREFIX "C:/Program Files (x86)/stable-diffusion")
endif()
string(REGEX REPLACE "/$" "" CMAKE_INSTALL_PREFIX "${CMAKE_INSTALL_PREFIX}")

# Set the install configuration name.
if(NOT DEFINED CMAKE_INSTALL_CONFIG_NAME)
  if(BUILD_TYPE)
    string(REGEX REPLACE "^[^A-Za-z0-9_]+" ""
           CMAKE_INSTALL_CONFIG_NAME "${BUILD_TYPE}")
  else()
    set(CMAKE_INSTALL_CONFIG_NAME "Release")
  endif()
  message(STATUS "Install configuration: \"${CMAKE_INSTALL_CONFIG_NAME}\"")
endif()

# Set the component getting installed.
if(NOT CMAKE_INSTALL_COMPONENT)
  if(COMPONENT)
    message(STATUS "Install component: \"${COMPONENT}\"")
    set(CMAKE_INSTALL_COMPONENT "${COMPONENT}")
  else()
    set(CMAKE_INSTALL_COMPONENT)
  endif()
endif()

# Install shared libraries without execute permission?
if(NOT DEFINED CMAKE_INSTALL_SO_NO_EXE)
  set(CMAKE_INSTALL_SO_NO_EXE "0")
endif()

# Is this installation the result of a crosscompile?
if(NOT DEFINED CMAKE_CROSSCOMPILING)
  set(CMAKE_CROSSCOMPILING "TRUE")
endif()

# Set default install directory permissions.
if(NOT DEFINED CMAKE_OBJDUMP)
  set(CMAKE_OBJDUMP "D:/codeagent/sdk/ndk/27.2.12479018/toolchains/llvm/prebuilt/windows-x86_64/bin/llvm-objdump.exe")
endif()

if(NOT CMAKE_INSTALL_LOCAL_ONLY)
  # Include the install script for the subdirectory.
  include("D:/codeagent/src/build-android/ggml/src/cmake_install.cmake")
endif()

if("x${CMAKE_INSTALL_COMPONENT}x" STREQUAL "xUnspecifiedx" OR NOT CMAKE_INSTALL_COMPONENT)
  file(INSTALL DESTINATION "${CMAKE_INSTALL_PREFIX}/lib" TYPE STATIC_LIBRARY FILES "D:/codeagent/src/build-android/ggml/src/libggml.a")
endif()

if("x${CMAKE_INSTALL_COMPONENT}x" STREQUAL "xUnspecifiedx" OR NOT CMAKE_INSTALL_COMPONENT)
  file(INSTALL DESTINATION "${CMAKE_INSTALL_PREFIX}/include" TYPE FILE FILES
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-cpu.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-alloc.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-backend.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-ext.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-ext-metal.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-graph.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-ext-vulkan.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-blas.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-cann.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-cpp.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-cuda.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-opt.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-metal.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-rpc.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-virtgpu.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-sycl.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-vulkan.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-webgpu.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-zendnn.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/ggml-openvino.h"
    "D:/codeagent/src/sd/stable-diffusion.cpp-master/ggml/include/gguf.h"
    )
endif()

if("x${CMAKE_INSTALL_COMPONENT}x" STREQUAL "xUnspecifiedx" OR NOT CMAKE_INSTALL_COMPONENT)
  file(INSTALL DESTINATION "${CMAKE_INSTALL_PREFIX}/lib" TYPE STATIC_LIBRARY FILES "D:/codeagent/src/build-android/ggml/src/libggml-base.a")
endif()

if("x${CMAKE_INSTALL_COMPONENT}x" STREQUAL "xUnspecifiedx" OR NOT CMAKE_INSTALL_COMPONENT)
  file(INSTALL DESTINATION "${CMAKE_INSTALL_PREFIX}/lib/cmake/ggml" TYPE FILE FILES
    "D:/codeagent/src/build-android/ggml/ggml-config.cmake"
    "D:/codeagent/src/build-android/ggml/ggml-config-version.cmake"
    )
endif()

