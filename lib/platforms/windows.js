'use strict';

/**
 * Windows command builder. Returns { argv, sudo, note }.
 * `shutdown /s|/r /t <seconds>` takes an exact second countdown.
 * `shutdown /h` (hibernate) and logoff have no native delay; delayed
 * sleep/hibernate throws a clear error instead of silently ignoring
 * the delay (use `shutdown --in …`, or `--countdown`).
 */
function windowsCommand(action, { delaySec = 0, message = '', force = false } = {}) {
  const sec = String(Math.round(delaySec));
  const msgNote = message && delaySec === 0 && action !== 'shutdown' && action !== 'reboot'
    ? 'Windows only accepts a shutdown message with /s or /r, so the message is not sent here.'
    : '';
  const truncated = message && message.length > 127 ? 'Message truncated to 127 chars (Windows limit).' : '';
  const msgArg = message ? ['/c', message.slice(0, 127)] : [];
  const forceArg = force ? ['/f'] : [];

  switch (action) {
    case 'shutdown':
    case 'halt':
      return {
        argv: ['shutdown', '/s', '/t', sec, ...forceArg, ...msgArg],
        sudo: false,
        note: [action === 'halt' ? 'Windows has no separate halt; /s powers off.' : '', truncated].filter(Boolean).join(' '),
      };
    case 'reboot':
      return {
        argv: ['shutdown', '/r', '/t', sec, ...forceArg, ...msgArg],
        sudo: false,
        note: truncated,
      };
    case 'hibernate':
      if (delaySec > 0) {
        throw new Error(
          'Windows cannot delay hibernate (`shutdown /h` has no timer). ' +
            'Use `pcnap shutdown --in <time>` for a delayed power-off, or `pcnap --countdown hibernate --in <time>` to count down in pcnap and hibernate at zero.'
        );
      }
      return { argv: ['shutdown', '/h', ...forceArg], sudo: false, note: [msgNote, 'Hibernate must be enabled (`powercfg /hibernate on`).'].filter(Boolean).join(' ') };
    case 'suspend':
    case 'hybrid-sleep': {
      if (delaySec > 0) {
        throw new Error(
          `Windows cannot delay ${action === 'suspend' ? 'sleep' : 'hybrid sleep'} natively. ` +
            'Use `pcnap shutdown --in <time>` for a delayed power-off, or `pcnap --countdown sleep --in <time>` to count down in pcnap and sleep at zero.'
        );
      }
      return {
        argv: ['rundll32.exe', 'powrprof.dll,SetSuspendState', force ? '0,1,1' : '0,1,0'],
        sudo: false,
        note: [msgNote, action === 'hybrid-sleep' ? 'Only hybrid-sleeps if hybrid sleep is enabled in power settings.' : ''].filter(Boolean).join(' '),
      };
    }
    case 'logoff':
      return {
        argv: ['shutdown', '/l', ...forceArg],
        sudo: false,
        note: [delaySec > 0 ? 'Windows logoff cannot be delayed; it will happen immediately at the end of the countdown.' : '', msgNote].filter(Boolean).join(' '),
      };
    case 'lock':
      return {
        argv: ['rundll32.exe', 'user32.dll,LockWorkStation'],
        sudo: false,
        note: delaySec > 0 ? 'Screen lock cannot be delayed natively; use --countdown to lock after a delay.' : '',
      };
    case 'abort':
      return { argv: ['shutdown', '/a'], sudo: false, note: '' };
    case 'status':
      return {
        argv: null,
        sudo: false,
        note:
          'Windows cannot query a pending `shutdown /t` countdown from the command line. ' +
          'Cancel it any time with `pcnap abort`. (Event Viewer → System log shows the shutdown schedule/cancel events.)',
      };
    default:
      throw new Error(`Unsupported action "${action}" on Windows`);
  }
}

module.exports = { windowsCommand };
