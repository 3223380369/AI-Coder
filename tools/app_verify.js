'use strict';

// 电脑端程序验收：真的把 EXE 拉起来，抓窗口截图，发按键，看它是不是真在跑。
// 手机端有安装包核验，电脑端对应就是这一项：不光看文件在不在，要看窗口出不出来、画面是什么、按键有没有反应。

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { inside, run } = require('./_common');
const winproc = require('../core/winproc');

const VK = {
  SPACE: 0x20, ENTER: 0x0D, ESC: 0x1B, ESCAPE: 0x1B, TAB: 0x09, BACKSPACE: 0x08,
  UP: 0x26, DOWN: 0x28, LEFT: 0x25, RIGHT: 0x27,
  F1: 0x70, F2: 0x71, F3: 0x72, F4: 0x73, F5: 0x74, F6: 0x75,
};

function vkOf(name) {
  const k = String(name || '').trim().toUpperCase();
  if (!k) return 0;
  if (VK[k]) return VK[k];
  if (/^[A-Z]$/.test(k)) return k.charCodeAt(0);
  if (/^[0-9]$/.test(k)) return k.charCodeAt(0);
  if (/^0X[0-9A-F]+$/.test(k)) return parseInt(k, 16);
  return 0;
}

function parseKeys(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(/[,;、\s]+/);
  return arr.map(vkOf).filter((v) => v > 0).slice(0, 24);
}

// 用户/模型经常只给个名字（"贪吃蛇.exe"）或只给目录，这里自己把它解析成真实路径。
function resolveExe(ws, raw) {
  const s = String(raw || '').trim();
  const cand = s ? (path.isAbsolute(s) ? s : path.join(ws, s)) : ws;
  try {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  } catch (_) {}
  const isDir = (() => { try { return fs.existsSync(cand) && fs.statSync(cand).isDirectory(); } catch (_) { return false; } })();
  const baseDir = isDir ? cand : ws;
  const needle = isDir ? '' : path.basename(s).toLowerCase();
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 4) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/\.exe$/i.test(e.name)) found.push(p);
    }
  };
  walk(baseDir, 0);
  if (!found.length) return '';
  let pool = found;
  if (needle) {
    const bare = needle.replace(/\.exe$/, '');
    const hit = found.filter((p) => {
      const n = path.basename(p).toLowerCase();
      return n === needle || n.replace(/\.exe$/, '') === bare || n.includes(bare);
    });
    if (hit.length) pool = hit;
  }
  pool.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return pool[0];
}

// 全 ASCII 脚本体，靠 -EncodedCommand 传进来，避免中文被按本地代码页误读。
function buildPsScript(pid, pname, shot1, shot2, keys, settleMs) {
  return [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Drawing',
    '$sig = @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public struct RECTA { public int L; public int T; public int R; public int B; }',
    'public class AVW {',
    ' [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECTA r);',
    ' [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
    ' [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    ' [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool alt);',
    ' [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);',
    ' [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);',
    ' [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, IntPtr extra);',
    ' [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint type);',
    ' [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
    '}',
    '"@',
    'Add-Type -TypeDefinition $sig',
    '$procId = ' + pid,
    "$pname = '" + pname.replace(/'/g, "''") + "'",
    '$h = [IntPtr]::Zero',
    '$p = $null',
    'for ($i = 0; $i -lt 90; $i++) {',
    '  try { $p = Get-Process -Id $procId -ErrorAction Stop } catch { $p = $null }',
    '  if ($p -and $p.MainWindowHandle -ne 0) { $h = $p.MainWindowHandle; break }',
    // 单文件打包的程序会先解压再拉起子进程，真正的窗口在子进程里，按进程名兜底找。
    '  $sib = @()',
    '  try { $sib = Get-Process -Name $pname -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } } catch { $sib = @() }',
    '  if ($sib.Count -gt 0) { $p = $sib[0]; $h = $p.MainWindowHandle; break }',
    '  Start-Sleep -Milliseconds 400',
    '}',
    'if ($h -eq [IntPtr]::Zero) { Write-Output \'{"ok":false,"error":"no-window"}\'; exit 0 }',
    '$title = [string]$p.MainWindowTitle',
    '$r = New-Object RECTA',
    '[AVW]::GetWindowRect($h, [ref]$r) | Out-Null',
    '$w = $r.R - $r.L; $ht = $r.B - $r.T',
    '[AVW]::SetWindowPos($h, [IntPtr](-1), $r.L, $r.T, $w, $ht, 0x0040) | Out-Null',
    // 后台进程直接调 SetForegroundWindow 会被系统拒绝，先按一下 Alt 解锁，再切换并校验。
    'function TryFront() {',
    '  [AVW]::keybd_event(0x12, 0, 0, [IntPtr]::Zero)',
    '  [AVW]::keybd_event(0x12, 0, 2, [IntPtr]::Zero)',
    '  Start-Sleep -Milliseconds 120',
    '  [AVW]::SwitchToThisWindow($h, $true)',
    '  [AVW]::BringWindowToTop($h) | Out-Null',
    '  [AVW]::SetForegroundWindow($h) | Out-Null',
    '  Start-Sleep -Milliseconds 250',
    '  for ($k = 0; $k -lt 6; $k++) {',
    '    if ([AVW]::GetForegroundWindow() -eq $h) { return $true }',
    '    Start-Sleep -Milliseconds 200',
    '    [AVW]::SwitchToThisWindow($h, $true)',
    '    [AVW]::SetForegroundWindow($h) | Out-Null',
    '    Start-Sleep -Milliseconds 200',
    '  }',
    '  return ([AVW]::GetForegroundWindow() -eq $h)',
    '}',
    '$fgOk = TryFront',
    'Start-Sleep -Milliseconds 700',
    'function Shot([string]$file) {',
    '  $r2 = New-Object RECTA',
    '  [AVW]::GetWindowRect($h, [ref]$r2) | Out-Null',
    '  $ww = $r2.R - $r2.L; $hh = $r2.B - $r2.T',
    '  if ($ww -le 0 -or $hh -le 0) { return 0 }',
    '  $bmp = New-Object System.Drawing.Bitmap $ww, $hh',
    '  $g = [System.Drawing.Graphics]::FromImage($bmp)',
    '  $g.CopyFromScreen((New-Object System.Drawing.Point $r2.L, $r2.T), [System.Drawing.Point]::Empty, (New-Object System.Drawing.Size $ww, $hh))',
    '  $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)',
    '  $g.Dispose(); $bmp.Dispose()',
    '  return (Get-Item -LiteralPath $file).Length',
    '}',
    "$size1 = Shot('" + shot1 + "')",
    '$size2 = 0',
    '$keys = @(' + keys.join(',') + ')',
    'if ($keys.Count -gt 0) {',
    '  $fgOk2 = TryFront',
    '  Start-Sleep -Milliseconds 300',
    '  foreach ($vk in $keys) {',
    '    $scan = [AVW]::MapVirtualKey([uint32]$vk, 0)',
    '    [AVW]::keybd_event([byte]$vk, [byte]$scan, 0, [IntPtr]::Zero)',
    '    Start-Sleep -Milliseconds 90',
    '    [AVW]::keybd_event([byte]$vk, [byte]$scan, 2, [IntPtr]::Zero)',
    '    Start-Sleep -Milliseconds ' + settleMs,
    '  }',
    '  Start-Sleep -Milliseconds 500',
    "  $size2 = Shot('" + shot2 + "')",
    '}',
    '$alive = $false',
    'try { if ($p -and -not $p.HasExited) { $alive = $true } } catch { $alive = $false }',
    '$vis = [AVW]::IsWindowVisible($h)',
    '$fgEnd = ([AVW]::GetForegroundWindow() -eq $h)',
    "$out = [ordered]@{ ok = $true; title = $title; width = $w; height = $ht; shot1 = '" + shot1 + "'; size1 = $size1; shot2 = '" + shot2 + "'; size2 = $size2; keys = $keys.Count; alive = $alive; visible = $vis; front = $fgOk; front_before_keys = $fgEnd }",
    'Write-Output ($out | ConvertTo-Json -Compress)',
  ].join('\r\n');
}

module.exports = {
  name: 'app_verify',
  description: '验收电脑端程序（EXE）：真的把它启动起来，等窗口出现，截下窗口画面，按你给的按键（比如空格开始、方向键、R 重开），再截一张，最后回报窗口标题、尺寸、程序有没有崩、画面存在哪个文件。交付电脑版之前必须跑这一步，不能只说"打包好了"。',
  parameters: {
    type: 'object',
    properties: {
      exe: { type: 'string', description: '可执行文件路径（工作区内相对路径或绝对路径）' },
      keys: { type: 'string', description: '要按的键，用逗号分隔，例如 SPACE,RIGHT,DOWN 或 ESC；不填就只启动截图不按键' },
      args: { type: 'string', description: '启动参数，可留空' },
      keep: { type: 'boolean', description: '验收完是否保留程序运行，默认 false（自动关掉，不留后台进程）' },
      wait_ms: { type: 'integer', description: '启动后等多久再动手，默认 6000 毫秒' },
    },
    required: ['exe'],
  },
  async run(args, ctx) {
    const ws = ctx.workspace || process.cwd();
    let exe = String(args.exe || '').trim();
    if (!path.isAbsolute(exe)) exe = resolveExe(ws, exe);
    if (!exe) return { ok: false, output: '在工作区里没找到这个程序：' + (args.exe || '(未指定)') };
    if (process.platform !== 'win32') return { ok: false, output: '电脑程序验收目前只支持 Windows' };
    const keys = parseKeys(args.keys);
    const waitMs = Math.max(800, Math.min(60000, Number(args.wait_ms) || 6000));
    const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
    const dir = path.join(ws, 'shots', 'app-verify');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.basename(exe).replace(/\.[^.]+$/, '');
    const shot1 = path.join(dir, base + '-' + stamp + '-启动.png');
    const shot2 = path.join(dir, base + '-' + stamp + '-按键后.png');

    let child = null;
    try {
      child = spawn(exe, args.args ? String(args.args).split(/\s+/).filter(Boolean) : [], {
        cwd: path.dirname(exe),
        detached: false,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.on('error', () => {});
    } catch (e) {
      return { ok: false, output: '启动失败：' + e.message };
    }
    const pid = child.pid;
    if (!pid) return { ok: false, output: '启动失败：拿不到进程号' };

    await new Promise((r) => setTimeout(r, waitMs));
    const ps = buildPsScript(pid, base, shot1, shot2, keys, 320);
    const b64 = Buffer.from(ps, 'utf16le').toString('base64');
    const r = await run(winproc.powershellExe(), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', b64], { timeout: 180, cap: 20000 });
    let parsed = null;
    try {
      const line = String(r.stdout || '').split(/\r?\n/).filter((l) => l.trim().startsWith('{')).pop();
      parsed = JSON.parse(line);
    } catch (_) {}

    const keep = !!args.keep;
    if (!keep) winproc.killTree(pid);

    if (!parsed || !parsed.ok) {
      const raw = (parsed && parsed.error) || String(r.stderr || r.stdout || '').trim().slice(-400) || '未知原因';
      const msg = raw === 'no-window' ? '程序启动了，但一直没出现窗口' : raw;
      return { ok: false, output: '程序能被拉起，但没有正常出现窗口：' + msg + '\n（已' + (keep ? '保留运行' : '清理进程') + '）' };
    }
    const lines = [];
    lines.push('程序: ' + path.basename(exe));
    lines.push('窗口标题: ' + (parsed.title || '(空)'));
    lines.push('窗口尺寸: ' + parsed.width + ' x ' + parsed.height);
    lines.push('启动后画面: ' + parsed.shot1 + ' (' + parsed.size1 + ' 字节)');
    if (parsed.keys > 0) {
      lines.push('发送按键: ' + parsed.keys + ' 次');
      lines.push('按键后画面: ' + parsed.shot2 + ' (' + parsed.size2 + ' 字节)');
    }
    lines.push('进程存活: ' + (parsed.alive ? '是（没有崩）' : '否（已退出或崩溃）'));
    lines.push('窗口可见: ' + (parsed.visible ? '是' : '否'));
    const shotOk = Number(parsed.size1) > 2000 && (!parsed.keys || Number(parsed.size2) > 2000);
    lines.push(shotOk && parsed.alive ? '结论：程序真的跑起来了，窗口画面正常，可以交付' : '结论：能启动但画面或进程状态异常，需要排查');
    return { ok: shotOk && parsed.alive, output: lines.join('\n') };
  },
};
