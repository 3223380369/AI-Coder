; 安装前的自检：临时目录所在磁盘空间不够时，直接说人话拦下来。
; 原因是实测发现：C 盘只剩 2GB 时，安装包照样报“成功”，但实际只写进去一部分文件，
; 装完点图标直接闪退，用户完全看不出是空间问题。
!include "FileFunc.nsh"

!macro customInit
  ${GetRoot} "$TEMP" $R9
  ${DriveSpace} "$R9\" "/D=F /S=M" $R8
  ${If} $R8 < 3200
    IfSilent +2
    MessageBox MB_OK|MB_ICONSTOP "装不下：安装过程要先把程序解到临时目录，大约需要 3GB 空闲空间。$\r$\n$\r$\n当前临时目录 $TEMP 所在的 $R9 盘只剩 $R8 MB。$\r$\n$\r$\n请先清理这个盘，或者把系统临时目录换到空间大的盘（比 D 盘），再重新运行安装包。"
    Abort
  ${EndIf}
!macroend
