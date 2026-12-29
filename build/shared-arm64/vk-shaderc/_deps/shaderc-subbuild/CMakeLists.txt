# Distributed under the OSI-approved BSD 3-Clause License.  See accompanying
# file Copyright.txt or https://cmake.org/licensing for details.

cmake_minimum_required(VERSION 3.22.1-g37088a8-dirty)

# We name the project and the target for the ExternalProject_Add() call
# to something that will highlight to the user what we are working on if
# something goes wrong and an error message is produced.

project(shaderc-populate NONE)



include(ExternalProject)
ExternalProject_Add(shaderc-populate
                     "UPDATE_DISCONNECTED" "False" "URL" "https://codeload.github.com/google/shaderc/tar.gz/b64fd42c4a2a9d501c47aca5d3571f7673a5e9cc" "URL_HASH" "SHA256=b0f73c2f50df5f24e78fae6d04f1e95131c65ea3ea13fd8998a317a5d632a51f" "SOURCE_SUBDIR" "unused"
                    SOURCE_DIR          "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/shaderc-src"
                    BINARY_DIR          "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/shaderc-build"
                    CONFIGURE_COMMAND   ""
                    BUILD_COMMAND       ""
                    INSTALL_COMMAND     ""
                    TEST_COMMAND        ""
                    USES_TERMINAL_DOWNLOAD  YES
                    USES_TERMINAL_UPDATE    YES
)


