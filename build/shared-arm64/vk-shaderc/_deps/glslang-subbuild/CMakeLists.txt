# Distributed under the OSI-approved BSD 3-Clause License.  See accompanying
# file Copyright.txt or https://cmake.org/licensing for details.

cmake_minimum_required(VERSION 3.22.1-g37088a8-dirty)

# We name the project and the target for the ExternalProject_Add() call
# to something that will highlight to the user what we are working on if
# something goes wrong and an error message is produced.

project(glslang-populate NONE)



include(ExternalProject)
ExternalProject_Add(glslang-populate
                     "UPDATE_DISCONNECTED" "False" "URL" "https://codeload.github.com/KhronosGroup/glslang/tar.gz/e1b562a8bed273a02f30b59b66a5d499793cede5" "URL_HASH" "SHA256=907174a24713c6202c146f164bf81783f1fbc79c8cb821a30f18f159eb980312" "SOURCE_SUBDIR" "unused"
                    SOURCE_DIR          "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/glslang-src"
                    BINARY_DIR          "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/glslang-build"
                    CONFIGURE_COMMAND   ""
                    BUILD_COMMAND       ""
                    INSTALL_COMMAND     ""
                    TEST_COMMAND        ""
                    USES_TERMINAL_DOWNLOAD  YES
                    USES_TERMINAL_UPDATE    YES
)


