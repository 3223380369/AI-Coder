#!/bin/sh
LIB="{{LIB}}"
export PROOT_LOADER=$LIB/libproot_loader.so
export LD_LIBRARY_PATH=$LIB
export PROOT_TMP_DIR=/data/user/0/com.codeagent.local/files/linux/tmp
export PROOT_NO_SECCOMP=1
echo "--- with -l (link2symlink)"
$LIB/libproot_exec.so -r /data/user/0/com.codeagent.local/files/linux/rootfs -0 -l --kill-on-exit /bin/sh -lc 'cd /usr/bin; ln zz1 zz6; echo HARD2=$?; ls -l zz6'
echo "--- apk add gcc with -l"
$LIB/libproot_exec.so -r /data/user/0/com.codeagent.local/files/linux/rootfs -0 -l --kill-on-exit /bin/sh -lc 'apk add --no-cache gcc > /tmp/apk2.log 2>&1; echo APK_EXIT=$?; tail -6 /tmp/apk2.log; gcc --version 2>&1 | head -2'
