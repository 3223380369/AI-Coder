# 容器真机验收 · 已完成记录（2026-12-19）

## 结论
本机已经能用真实容器隔离执行命令，前端可见、有前台证据。

## 本机环境改造
1. 打开 Windows 的「适用于 Linux 的 Windows 子系统」与「虚拟机平台」，重启一次。
2. 安装 WSL2 内核更新包（`D:\codeagent\tmp\wsl_update_x64.msi`），`--set-default-version 2`。
3. 从清华镜像站下载 Ubuntu 22.04 根文件系统，用导入方式建发行版：
   - 发行版名 `Ubuntu-22.04`，装在 `D:\codeagent\wsl\Ubuntu-22.04`；
   - 导入时拉的文件在 `D:\codeagent\dl\wsl\ubuntu-22.04-rootfs.tar.gz`（验收完可删）。
4. 发行版里 `/etc/resolv.conf` 原本指向 systemd 的桩文件（本项目不启用 systemd），已改成真实公共 DNS 并在 `/etc/wsl.conf` 关掉自动生成。
5. 发行版内装 `docker.io`（29.1.3）、把 iptables 切到 legacy（WSL 内核缺 nft 的 addrtype 模块），手动启动 dockerd 并写日志到 `/var/log/dockerd.log`。
6. 不装 Docker Desktop。本机连不上 Docker Hub，改用已经下好的根文件系统 `docker import` 成镜像 `local/ubuntu:22.04`。

## 项目改动（0.3.71）
- `core/container.js`
  - 新增 WSL 后端探测：列出发行版，逐个用 `docker --version` + `docker version --format` 探测；守护进程没应答时自动 `nohup dockerd` 拉一次再探。
  - 新增 `winPathToWsl`：`D:\a\b` → `/mnt/d/a/b`，用于把工作区挂进容器。
  - 执行时后端是 `wsl-docker` 就走 `wsl -d <发行版> -u root -- docker run ...`，容器内仍是 `/ws`。
  - 后端选择：明确要 `docker` 时也接受 WSL 里的 docker；明确要 `wsl-docker` 时只认它。
- `main.js` 新增 `container:doctor` 通道；设置页新增「只用 WSL 里的 Docker」选项与「检测容器后端」按钮，按钮会列出每个后端的真实状态与结论。
- `test/container.test.js` 补 WSL 路径映射、发行版字段、指定后端不可用必须拒绝。

## 前台验收（打包版 0.3.71）
- 设置页检测按钮输出：`没装：docker`、`没装：podman`、`可用：WSL 里的 Docker（Ubuntu-22.04），服务版本 29.1.3`、结论“可以用容器执行，后端是 wsl-docker:Ubuntu-22.04，镜像 local/ubuntu:22.04”。
- 对话里真发一条命令任务，工具记录：`mode=container`、`backend=wsl-docker:Ubuntu-22.04`、`image=local/ubuntu:22.04`、`network=none`、退出码 0。
- 容器内写出的文件在宿主机工作区立刻可见；容器里 `/mnt` 为空，看不到别的盘。
- 关网模式只有回环网卡、域名解析失败；打开「容器内允许联网」后才有网卡且能解析。
- 把发行版整体重启后再跑，守护进程能被自动拉起，后端仍然可用。

## 使用须知
- 镜像要本机已有，不会自动联网拉；本机当前可用镜像是 `local/ubuntu:22.04`。
- WSL 发行版装在 D 盘；如果重装系统或换机，发行版与镜像需要重新导入。

## 0.3.72 · 换机自备（不依赖目标机先装 Docker）

诉求：EXE 拿到另一台机器上，运行就能用容器，不需要目标机事先装 Docker 或导入发行版。

做法：安装包里带三份资源（`container/` 目录随包）——
- 精简 Ubuntu 22.04 基础系统包（28MB，SHA256 与官方一致）；
- 免安装的容器引擎静态包（73MB，27.5.1）；
- 子系统内核更新包（16MB）。

设置页“准备容器环境”按钮触发流程：查资源与哈希 → 检查/申请开启 Windows 两个系统功能（需要一次重启，会弹一次管理员授权）→ 必要时装内核 → 导入发行版 `AICoder-Container` → 解包引擎到 `/opt/aicoder/docker` 并放进 `/usr/bin` → 起守护进程（iptables 不可用时自动关掉防火墙与网桥）→ 导入基础镜像 `aicoder/base:22.04` → 把镜像与“只用自带容器”写回设置。全程日志流式显示在按钮下方。

本机实跑结果：`ok:true`、`distro=AICoder-Container`、`image=aicoder/base:22.04`、`backend=wsl-docker:AICoder-Container`；随后用同一调用路径执行真命令，退出码 0，容器里是 Ubuntu 22.04.5，`/ws` 挂载正常，容器写出的文件宿主机立刻可见。

踩到的坑（重要）：从 Windows 往 WSL 传内联 `sh -c` 字符串时，字符串里的 `$变量` 会被吞掉（实测 `D=...; echo $D` 得到空值，但同一路径下的 `ls` 却能看到文件），表现为“复制命令没执行、`dockerd` 找不到”。解决办法不是改引号，而是把带变量的脚本先写成 `.sh` 文件（LF 换行），再用 `wsl ... sh /mnt/<盘>/.../脚本.sh` 执行。已按此改 `core/container-provision.js`。

选后端规则调整：自动模式优先本机原生 docker，其次优先自带发行版 `AICoder-Container`，再退其他 WSL 发行版；设置里写 `wsl-docker:<发行版>` 可精确指定。自备完成后设置写的是 `wsl-docker`，即“只用自带容器”。

## 0.3.72 补充修复（前台发现）

- 前台点“准备容器环境”时暴露一个真实缺陷：旧守护进程还在退出过程中就重启，新的 dockerd 看到 `/var/run/docker.pid` 里 PID 还活着，直接退出，界面报“容器守护进程没起来”。已改为：先看是否已在跑（在跑就直接过），否则先杀干净并等进程消失，删掉残留 pid 文件再重启；整体等待上限拉长到 240 秒。
- 修复后前台重跑按钮：日志走到“准备工作完成，可以用容器执行了”，镜像栏自动变成 `aicoder/base:22.04`；“检测容器后端”给出“可以用容器执行，后端是 wsl-docker:AICoder-Container，镜像 aicoder/base:22.04”。
- 前台真跑命令：运行记录 `mode=container`、`backend=wsl-docker:AICoder-Container`、`image=aicoder/base:22.04`、`network=none`、退出码 0、耗时 400ms，容器里报 Ubuntu 22.04.5。
- 另修：`test/ipc-contract.test.js` 原来只认 `webContents.send`，新增的流式日志用的是 `e.sender.send`，导致契约测试误报，已让两边都认。
