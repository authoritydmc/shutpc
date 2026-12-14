'use strict';

/**
 * Windows command builder. Returns { argv, sudo, note }.
 * `shutdown /s|/r /t <seconds>` takes an exact second countdown.
 * Actions Windows cannot delay with `shutdown` itself (sleep,
 * hibernate, logoff, lock) are scheduled with Task Scheduler
 * (`schtasks /create /sc once` at the target wall-clock time) under
 * fixed task names in the \PCNap\ folder, so `abort` can remove them.
 */

const TASK_FOLDER = '\\PCNap\\ShutPC';

function taskArgs(taskName, runCommand, targetDate) {
  const pad = (n) => String(n).padStart(2, '0');
  const sd = `${pad(targetDate.getMonth() + 1)}/${pad(targetDate.getDate())}/${targetDate.getFullYear()}`;
  const st = `${pad(targetDate.getHours())}:${pad(targetDate.getMinutes())}`;
  return ['schtasks', '/create', '/tn', `${TASK_FOLDER}${taskName}`, '/tr', runCommand, '/sc', 'once', '/sd', sd, '/st', st, '/f'];
}

function windowsCommand(action, { delaySec = 0, message = '', force = false, targetDate } = {}) {
  const sec = String(Math.round(delaySec));
  const target = targetDate instanceof Date ? targetDate : new Date(Date.now() + delaySec * 1000);
  const truncated = message && message.length > 127 ? 'Message truncated to 127 chars (Windows limit).' : '';
  const msgArg = message ? ['/c', message.slice(0, 127)] : [];
  const forceArg = force ? ['/f'] : [];
  const schedNote =
    'Scheduled with Task Scheduler (schtasks). Cancel with `shutpc abort`. ' +
    'If task creation is blocked by policy, use `--countdown` instead.';

  switch (action) {
    case 'shutdown':
    case 'halt':
      return {
        argv: ['shutdown', '/s', '/t', sec, ...forceArg, ...msgArg],
        sudo: false,
        note: [action === 'halt' ? 'Windows has no separate halt; /s powers off.' : '', truncated].filter(Boolean).join(' '),
      };
    case 'reboot':
      return { argv: ['shutdown', '/r', '/t', sec, ...forceArg, ...msgArg], sudo: false, note: truncated };
    case 'hibernate':
      if (delaySec > 0) {
        return {
          argv: taskArgs('Hibernate', `shutdown.exe /h${force ? ' /f' : ''}`, target),
          sudo: false,
          note: `${schedNote} Hibernate must be enabled (\`powercfg /hibernate on\`).`,
        };
      }
      return {
        argv: ['shutdown', '/h', ...forceArg],
        sudo: false,
        note: message ? 'Windows only accepts a shutdown message with /s or /r, so the message is not sent here. Hibernate must be enabled (`powercfg /hibernate on`).' : 'Hibernate must be enabled (`powercfg /hibernate on`).',
      };
    case 'suspend':
    case 'hybrid-sleep': {
      const run = `rundll32.exe powrprof.dll,SetSuspendState ${force ? '0,1,1' : '0,1,0'}`;
      if (delaySec > 0) {
        return {
          argv: taskArgs(action === 'suspend' ? 'Sleep' : 'HybridSleep', run, target),
          sudo: false,
          note: action === 'hybrid-sleep' ? `${schedNote} Only hybrid-sleeps if hybrid sleep is enabled in power settings.` : schedNote,
        };
      }
      return {
        argv: ['rundll32.exe', 'powrprof.dll,SetSuspendState', force ? '0,1,1' : '0,1,0'],
        sudo: false,
        note: action === 'hybrid-sleep' ? 'Only hybrid-sleeps if hybrid sleep is enabled in power settings.' : '',
      };
    }
    case 'awake': {
      const body = delaySec > 0 ? `Start-Sleep -Seconds ${Math.round(delaySec)}` : 'while ($true) { Start-Sleep -Seconds 60 }';
      // ES_CONTINUOUS|ES_SYSTEM_REQUIRED|ES_DISPLAY_REQUIRED = 0x80000003.
      // Written as decimal [uint32] casts: PowerShell parses 0x80000000 as
      // signed Int32 (-2147483648), which fails UInt32 conversion at runtime
      // (caught by the Windows CI job running a real 1s awake hold).
      const script =
        `Add-Type -Namespace Win32 -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'; ` +
        `[Win32.Power]::SetThreadExecutionState([uint32]2147483651) | Out-Null; ` +
        `try { ${body} } finally { [Win32.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null }`;
      return {
        argv: ['powershell.exe', '-NoProfile', '-Command', script],
        sudo: false,
        note:
          delaySec > 0
            ? `Keeps the system awake ${Math.round(delaySec)}s via SetThreadExecutionState; your powercfg settings are unchanged. Ctrl-C releases early.`
            : 'Keeps the system awake until Ctrl-C via SetThreadExecutionState; your powercfg settings are unchanged.',
      };
    }
    case 'logoff':
      if (delaySec > 0) {
        return { argv: taskArgs('Logoff', `shutdown.exe /l${force ? ' /f' : ''}`, target), sudo: false, note: schedNote };
      }
      return { argv: ['shutdown', '/l', ...forceArg], sudo: false, note: '' };
    case 'lock':
      if (delaySec > 0) {
        return { argv: taskArgs('Lock', 'rundll32.exe user32.dll,LockWorkStation', target), sudo: false, note: schedNote };
      }
      return { argv: ['rundll32.exe', 'user32.dll,LockWorkStation'], sudo: false, note: '' };
    case 'abort':
      return {
        argv: ['shutdown', '/a'],
        sudo: false,
        note:
          'Cancels a pending `shutdown /t` countdown. To also remove shutpc Task Scheduler jobs, ' +
          'list them with `schtasks /query /fo LIST | findstr ShutPC` and delete each with ' +
          '`schtasks /delete /tn "NAME" /f`. Missing tasks error harmlessly.',
      };
    case 'status':
      return {
        argv: null,
        sudo: false,
        note:
          'Windows cannot query a pending `shutdown /t` countdown from the command line. Scheduled shutpc jobs: ' +
          'schtasks /query /fo LIST | findstr ShutPC. Cancel any time with `shutpc abort`.',
      };
    default:
      throw new Error(`Unsupported action "${action}" on Windows`);
  }
}

module.exports = { windowsCommand, TASK_FOLDER, taskArgs };
