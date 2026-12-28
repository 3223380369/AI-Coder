#!/bin/sh
LIB="{{LIB}}"
export PROOT_LOADER=$LIB/libproot_loader.so
export LD_LIBRARY_PATH=$LIB
export PROOT_TMP_DIR=/data/user/0/com.codeagent.local/files/linux/tmp
export PROOT_NO_SECCOMP=1
$LIB/libproot_exec.so -r /data/user/0/com.codeagent.local/files/linux/rootfs -0 --kill-on-exit /bin/sh -lc '
cd /usr/bin
touch zz1; echo TOUCH=$?
echo hi > zz2; echo WRITE=$?
mv zz2 zz3; echo RENAME=$?
ln -s zz1 zz4; echo SYMLINK=$?
ln zz1 zz5; echo HARDLINK=$?
ls -l zz*
'
