# Distributed under the OSI-approved BSD 3-Clause License.  See accompanying
# file Copyright.txt or https://cmake.org/licensing for details.

cmake_minimum_required(VERSION 3.5)

function(check_file_hash has_hash hash_is_good)
  if("${has_hash}" STREQUAL "")
    message(FATAL_ERROR "has_hash Can't be empty")
  endif()

  if("${hash_is_good}" STREQUAL "")
    message(FATAL_ERROR "hash_is_good Can't be empty")
  endif()

  if("SHA256" STREQUAL "")
    # No check
    set("${has_hash}" FALSE PARENT_SCOPE)
    set("${hash_is_good}" FALSE PARENT_SCOPE)
    return()
  endif()

  set("${has_hash}" TRUE PARENT_SCOPE)

  message(STATUS "verifying file...
       file='D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar'")

  file("SHA256" "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar" actual_value)

  if(NOT "${actual_value}" STREQUAL "392f4801409aad9c4f1b77745f179952fd6264e4c8bd0fc1bc45dfa6807bf6d0")
    set("${hash_is_good}" FALSE PARENT_SCOPE)
    message(STATUS "SHA256 hash of
    D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar
  does not match expected value
    expected: '392f4801409aad9c4f1b77745f179952fd6264e4c8bd0fc1bc45dfa6807bf6d0'
      actual: '${actual_value}'")
  else()
    set("${hash_is_good}" TRUE PARENT_SCOPE)
  endif()
endfunction()

function(sleep_before_download attempt)
  if(attempt EQUAL 0)
    return()
  endif()

  if(attempt EQUAL 1)
    message(STATUS "Retrying...")
    return()
  endif()

  set(sleep_seconds 0)

  if(attempt EQUAL 2)
    set(sleep_seconds 5)
  elseif(attempt EQUAL 3)
    set(sleep_seconds 5)
  elseif(attempt EQUAL 4)
    set(sleep_seconds 15)
  elseif(attempt EQUAL 5)
    set(sleep_seconds 60)
  elseif(attempt EQUAL 6)
    set(sleep_seconds 90)
  elseif(attempt EQUAL 7)
    set(sleep_seconds 300)
  else()
    set(sleep_seconds 1200)
  endif()

  message(STATUS "Retry after ${sleep_seconds} seconds (attempt #${attempt}) ...")

  execute_process(COMMAND "${CMAKE_COMMAND}" -E sleep "${sleep_seconds}")
endfunction()

if("D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar" STREQUAL "")
  message(FATAL_ERROR "LOCAL can't be empty")
endif()

if("https://codeload.github.com/KhronosGroup/SPIRV-Headers/tar.gz/04fd3caa1e8267e4d95c806cad901181728e1006" STREQUAL "")
  message(FATAL_ERROR "REMOTE can't be empty")
endif()

if(EXISTS "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar")
  check_file_hash(has_hash hash_is_good)
  if(has_hash)
    if(hash_is_good)
      message(STATUS "File already exists and hash match (skip download):
  file='D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar'
  SHA256='392f4801409aad9c4f1b77745f179952fd6264e4c8bd0fc1bc45dfa6807bf6d0'"
      )
      return()
    else()
      message(STATUS "File already exists but hash mismatch. Removing...")
      file(REMOVE "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar")
    endif()
  else()
    message(STATUS "File already exists but no hash specified (use URL_HASH):
  file='D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar'
Old file will be removed and new file downloaded from URL."
    )
    file(REMOVE "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar")
  endif()
endif()

set(retry_number 5)

message(STATUS "Downloading...
   dst='D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar'
   timeout='none'
   inactivity timeout='none'"
)
set(download_retry_codes 7 6 8 15)
set(skip_url_list)
set(status_code)
foreach(i RANGE ${retry_number})
  if(status_code IN_LIST download_retry_codes)
    sleep_before_download(${i})
  endif()
  foreach(url https://codeload.github.com/KhronosGroup/SPIRV-Headers/tar.gz/04fd3caa1e8267e4d95c806cad901181728e1006)
    if(NOT url IN_LIST skip_url_list)
      message(STATUS "Using src='${url}'")

      
      
      
      

      file(
        DOWNLOAD
        "${url}" "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar"
        SHOW_PROGRESS
        # no TIMEOUT
        # no INACTIVITY_TIMEOUT
        STATUS status
        LOG log
        
        
        )

      list(GET status 0 status_code)
      list(GET status 1 status_string)

      if(status_code EQUAL 0)
        check_file_hash(has_hash hash_is_good)
        if(has_hash AND NOT hash_is_good)
          message(STATUS "Hash mismatch, removing...")
          file(REMOVE "D:/codeagent/build/shared-arm64/vk-shaderc/_deps/spirv-headers-subbuild/spirv-headers-populate-prefix/src/archive.tar")
        else()
          message(STATUS "Downloading... done")
          return()
        endif()
      else()
        string(APPEND logFailedURLs "error: downloading '${url}' failed
        status_code: ${status_code}
        status_string: ${status_string}
        log:
        --- LOG BEGIN ---
        ${log}
        --- LOG END ---
        "
        )
      if(NOT status_code IN_LIST download_retry_codes)
        list(APPEND skip_url_list "${url}")
        break()
      endif()
    endif()
  endif()
  endforeach()
endforeach()

message(FATAL_ERROR "Each download failed!
  ${logFailedURLs}
  "
)
