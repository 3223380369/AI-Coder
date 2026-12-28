#!/bin/sh
LIB="{{LIB}}"
ROOT=/data/user/0/com.codeagent.local/files/linux/rootfs
export PROOT_LOADER=$LIB/libproot_loader.so
export LD_LIBRARY_PATH=$LIB
export PROOT_TMP_DIR=/data/user/0/com.codeagent.local/files/linux/tmp
export PROOT_NO_SECCOMP=1
$LIB/libproot_exec.so -r $ROOT -0 -l --kill-on-exit -b /data/user/0/com.codeagent.local/files/linux/tmp:/tmp -b /workspace /bin/sh -lc '
apk add --no-cache gcc musl-dev > /tmp/o.log 2> /tmp/e.log
echo APK_EXIT=$?
echo "=== STDERR ==="; cat /tmp/e.log
echo "=== STDOUT tail ==="; tail -8 /tmp/o.log
echo "=== which ==="; command -v gcc cc
'
