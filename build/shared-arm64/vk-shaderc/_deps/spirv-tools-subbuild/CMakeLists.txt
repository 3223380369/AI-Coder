# Distributed under the OSI-approved BSD 3-Clause License.  See accompanying
# file Copyright.txt or https://cmake.org/licensing for details.

cmake_minimum_required(VERSION 3.22.1-g37088a8-dirty)

# We name the project and the target for the ExternalProject_Add() call
# to something that will highlight to the user what we are working on if
# something goes wrong and an error message is produced.

project(spirv-tools-populate NONE)



include(ExternalProject)
ExternalProject_Add(spirv-tools-populate
                     "UPDATE_DISCONNECTED" "False" "URL" "https://codeload.github.com/KhronosGroup/SPIRV-Tools/tar.gz/ef96ed763b43b59b33b31b362f09a02b729fa1c9" "URL_HASH" "SHA256=82c62146083fd558735a3171cf97cfc47903ca7d368482e87f94bd44883c0f00" "SOURCE_SUBDIR" "unused"
                    SOURCE_DIR          "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-tools-src"
                    BINARY_DIR          "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-tools-build"
                    CONFIGURE_COMMAND   ""
                    BUILD_COMMAND       ""
                    INSTALL_COMMAND     ""
                    TEST_COMMAND        ""
                    USES_TERMINAL_DOWNLOAD  YES
                    USES_TERMINAL_UPDATE    YES
)


