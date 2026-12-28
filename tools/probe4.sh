#!/bin/sh
LIB="{{LIB}}"
ROOT=/data/user/0/com.codeagent.local/files/linux/rootfs
export PROOT_LOADER=$LIB/libproot_loader.so
export LD_LIBRARY_PATH=$LIB
export PROOT_TMP_DIR=/data/user/0/com.codeagent.local/files/linux/tmp
export PROOT_NO_SECCOMP=1
$LIB/libproot_exec.so -r $ROOT -0 -l --kill-on-exit -b /data/user/0/com.codeagent.local/files/linux/tmp:/tmp /bin/sh -lc '
echo "=== info ==="; apk info gcc 2>&1 | head -4
echo "=== del ==="; apk del gcc 2>&1 | tail -4
echo "=== add -v ==="; apk add -v --no-cache gcc 2>&1 | tail -40
echo "APK_EXIT=$?"
echo "=== which ==="; command -v gcc || echo NOGCC
'
