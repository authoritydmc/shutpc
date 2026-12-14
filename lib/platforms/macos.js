'use strict';

/**
 * macOS command builder. Returns { argv, sudo, note }.
 * Native delayed sleep is `shutdown -s +<minutes>`; there is no
 * separate hibernate command (governed by `pmset hibernatemode`).
 */
function macosCommand(action, { delaySec = 0, message = '' } = {}) {
  const mins = Math.ceil(delaySec / 60);
  const at = delaySec > 0 ? `+${mins}` : 'now';
  const msgNote = message ? 'macOS `shutdown` has no message argument, so the message is not sent.' : '';
  const delayNote =
    delaySec > 0 && delaySec % 60 !== 0
      ? `macOS shutdown works in whole minutes, so ${delaySec}s rounds up to +${mins}.`
      : '';

  switch (action) {
    case 'shutdown':
      return { argv: ['shutdown', '-h', at], sudo: true, note: [delayNote, msgNote].filter(Boolean).join(' ') };
    case 'reboot':
      return { argv: ['shutdown', '-r', at], sudo: true, note: [delayNote, msgNote].filter(Boolean).join(' ') };
    case 'halt':
      return {
        argv: ['shutdown', '-h', at],
        sudo: true,
        note: ['macOS has no separate halt; this powers off, same as shutdown.', delayNote].filter(Boolean).join(' '),
      };
    case 'suspend':
    case 'hibernate':
    case 'hybrid-sleep': {
      const note = [
        action === 'suspend' ? '' : 'macOS treats sleep/hibernate/hybrid-sleep as one state (see `pmset -g` hibernatemode).',
        delayNote,
      ]
        .filter(Boolean)
        .join(' ');
      if (delaySec > 0) return { argv: ['shutdown', '-s', at], sudo: true, note };
      return { argv: ['pmset', 'sleepnow'], sudo: true, note };
    }
    case 'caffeine':
      return {
        argv: ['caffeinate', '-d', '-i', ...(delaySec > 0 ? ['-t', String(Math.round(delaySec))] : [])],
        sudo: false,
        note:
          delaySec > 0
            ? `Prevents display + idle sleep for ${Math.round(delaySec)}s (caffeinate -t).`
            : 'Prevents display + idle sleep until Ctrl-C (caffeinate).',
      };
    case 'logoff':
      return {
        argv: ['osascript', '-e', 'tell application "System Events" to log out'],
        sudo: false,
        note: delaySec > 0 ? 'macOS logoff cannot be delayed natively; it will happen immediately at the end of the countdown.' : '',
      };
    case 'lock':
      return {
        argv: ['open', '-a', 'ScreenSaverEngine'],
        sudo: false,
        note: delaySec > 0
          ? 'Screen lock cannot be delayed natively; use --countdown to lock after a delay. The screen only counts as locked if "require password after sleep/screensaver" is enabled.'
          : 'Starts the screensaver; locked only if require-password is enabled in macOS settings.',
      };
    case 'abort':
      return { argv: ['killall', 'shutdown'], sudo: true, note: 'Cancels a shutdown/reboot/sleep scheduled by `shutdown`.' };
    case 'status':
      return {
        argv: ['pmset', '-g', 'sched'],
        sudo: false,
        note: 'Shows pmset-scheduled wake/sleep events. A `shutdown +N` countdown is not listed here; cancel it with `shutpc abort`.',
      };
    default:
      throw new Error(`Unsupported action "${action}" on macOS`);
  }
}

module.exports = { macosCommand };
