# Distributed under the OSI-approved BSD 3-Clause License.  See accompanying
# file Copyright.txt or https://cmake.org/licensing for details.

cmake_minimum_required(VERSION 3.22.1-g37088a8-dirty)

# We name the project and the target for the ExternalProject_Add() call
# to something that will highlight to the user what we are working on if
# something goes wrong and an error message is produced.

project(spirv-headers-populate NONE)



include(ExternalProject)
ExternalProject_Add(spirv-headers-populate
                     "UPDATE_DISCONNECTED" "False" "URL" "https://codeload.github.com/KhronosGroup/SPIRV-Headers/tar.gz/04fd3caa1e8267e4d95c806cad901181728e1006" "URL_HASH" "SHA256=392f4801409aad9c4f1b77745f179952fd6264e4c8bd0fc1bc45dfa6807bf6d0" "SOURCE_SUBDIR" "unused"
                    SOURCE_DIR          "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-src"
                    BINARY_DIR          "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-build"
                    CONFIGURE_COMMAND   ""
                    BUILD_COMMAND       ""
                    INSTALL_COMMAND     ""
                    TEST_COMMAND        ""
                    USES_TERMINAL_DOWNLOAD  YES
                    USES_TERMINAL_UPDATE    YES
)


