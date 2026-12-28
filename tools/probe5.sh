#!/bin/sh
LIB="{{LIB}}"
ROOT=/data/user/0/com.codeagent.local/files/linux/rootfs
export PROOT_LOADER=$LIB/libproot_loader.so
export LD_LIBRARY_PATH=$LIB
export PROOT_TMP_DIR=/data/user/0/com.codeagent.local/files/linux/tmp
export PROOT_NO_SECCOMP=1
$LIB/libproot_exec.so -r $ROOT -0 -l --kill-on-exit -b /data/user/0/com.codeagent.local/files/linux/tmp:/tmp -b /data/user/0/com.codeagent.local/files/workspace:/workspace /bin/sh -lc '
cd /workspace
cat > hello.c <<EOF
#include <stdio.h>
int main(){ printf("sandbox-ok %d\n", 6*7); return 0; }
EOF
gcc --version | head -1
gcc hello.c -o hello 2>&1; echo CC_EXIT=$?
./hello; echo RUN_EXIT=$?
'
