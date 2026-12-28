'use strict';

// 引擎进程的共同定义。启动清理、看门进程和测试都从这里取，避免两处名单不一致。

const ENGINE_NAMES = ['llama-server.exe', 'audiocpp_cli.exe', 'audiocpp_server.exe', 'sd-cli.exe', 'sd-server.exe'];

function normalize(p) {
  return String(p || '').replace(/\//g, '\\').toLowerCase();
}

// 判断某个进程的可执行路径是否属于本程序的运行时目录
function belongsToRuntime(exePath, runtimeDirs) {
  const p = normalize(exePath);
  if (!p) return false;
  return (runtimeDirs || []).some(dir => {
    const d = normalize(dir).replace(/\\+$/, '');
    return Boolean(d) && p.startsWith(d + '\\');
  });
}

module.exports = { ENGINE_NAMES, normalize, belongsToRuntime };
