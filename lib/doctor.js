'use strict';

const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { version } = require('../package.json');
const { probeSessionCapabilities } = require('./capability');

const TOOLS_BY_PLATFORM = {
  linux: [
    ['shutdown', 'schedule power-off / reboot (shutdown -h/-r/+mins, -c to cancel)'],
    ['systemctl', 'suspend / hibernate / hybrid-sleep'],
    ['systemd-run', 'delayed suspend/hibernate timers'],
    ['loginctl', 'lock-session / logoff / Can* capability probe'],
    ['systemd-inhibit', 'caffeine mode (idle inhibitor)'],
    ['sudo', 'run privileged shutdown commands'],
  ],
  darwin: [
    ['shutdown', 'schedule power-off / reboot / sleep'],
    ['pmset', 'sleep now / scheduled events'],
    ['osascript', 'log out'],
    ['open', 'lock via ScreenSaverEngine'],
    ['killall', 'cancel a scheduled shutdown'],
    ['caffeinate', 'caffeine mode (keep awake)'],
    ['sudo', 'run privileged shutdown commands'],
  ],
  win32: [
    ['shutdown', 'power-off / reboot / abort (/s /r /a /t)'],
    ['rundll32.exe', 'sleep (SetSuspendState) / lock (LockWorkStation)'],
    ['schtasks', 'schedule delayed sleep / hibernate / logoff / lock'],
    ['powershell.exe', 'caffeine mode (SetThreadExecutionState)'],
    ['where.exe', 'locate system tools (diagnostics)'],
  ],
};

function commandPath(command, platform) {
  const finder = platform === 'win32' ? 'where.exe' : 'which';
  try {
    const result = spawnSync(finder, [command], { encoding: 'utf8', shell: false });
    if (result.status !== 0 || !result.stdout) return null;
    const first = result.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

/**
 * Diagnose whether this machine can actually run shutpc actions:
 * platform, Node version, root/sudo status, and whether every OS tool
 * shutpc shells out to is present on PATH. Read-only; runs nothing.
 */
function diagnose({ platform = process.platform } = {}) {
  const toolDefs = TOOLS_BY_PLATFORM[platform] || [];
  const tools = toolDefs.map(([name, purpose]) => {
    const foundPath = commandPath(name, platform);
    return { name, purpose, found: foundPath !== null, path: foundPath };
  });
  const isRoot = typeof process.getuid === 'function' ? process.getuid() === 0 : null;
  return {
    tool: 'shutpc',
    version,
    platform,
    arch: os.arch(),
    osRelease: os.release(),
    node: process.version,
    isRoot,
    sudo: platform === 'win32' ? null : commandPath('sudo', platform),
    supported: Boolean(TOOLS_BY_PLATFORM[platform]),
    capabilities: probeSessionCapabilities({ platform }),
    tools,
    ok: Boolean(TOOLS_BY_PLATFORM[platform]) && tools.every((t) => t.found),
  };
}

module.exports = { diagnose, TOOLS_BY_PLATFORM, commandPath };
