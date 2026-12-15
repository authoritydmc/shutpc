'use strict';

/**
 * Linux (systemd) command builder.
 * Returns { argv, sudo, note }. `argv: null` = informational only.
 * delaySec > 0 uses the native `shutdown +<minutes>` scheduler where
 * possible; sleep/hibernate use a `systemd-run` on-active timer.
 */
function linuxCommand(action, { delaySec = 0, message = '', env = process.env } = {}) {
  const mins = Math.ceil(delaySec / 60);
  const at = delaySec > 0 ? `+${mins}` : 'now';
  const msg = message ? [message] : [];
  const delayNote =
    delaySec > 0 && delaySec % 60 !== 0
      ? `Linux shutdown works in whole minutes, so ${delaySec}s rounds up to +${mins}.`
      : '';

  switch (action) {
    case 'shutdown':
      return { argv: ['shutdown', '-h', at, ...msg], sudo: true, note: delayNote };
    case 'reboot':
      return { argv: ['shutdown', '-r', at, ...msg], sudo: true, note: delayNote };
    case 'halt':
      return { argv: ['shutdown', '-H', at, ...msg], sudo: true, note: delayNote };
    case 'suspend':
    case 'hibernate':
    case 'hybrid-sleep': {
      const unit = action === 'suspend' ? 'suspend' : action === 'hibernate' ? 'hibernate' : 'hybrid-sleep';
      if (delaySec > 0) {
        return {
          argv: ['systemd-run', `--on-active=${delaySec}s`, 'systemctl', unit],
          sudo: true,
          note:
            `Delayed ${unit} is scheduled with systemd-run. Cancel it with ` +
            '`systemctl list-timers` to find the run-*.timer unit, then `systemctl stop <unit>`.',
        };
      }
      return {
        argv: ['systemctl', unit],
        sudo: true,
        note: action === 'hibernate' ? 'Hibernation needs a configured swap partition/file.' : '',
      };
    }
    case 'awake': {
      const why = message || 'shutpc caffeine mode';
      return {
        argv: ['systemd-inhibit', '--what=idle', '--mode=block', '--who=shutpc', `--why=${why}`, 'sleep', delaySec > 0 ? String(delaySec) : 'infinity'],
        sudo: false,
        note:
          delaySec > 0
            ? `Holds a logind idle inhibitor for ${delaySec}s (prevents idle sleep). Ctrl-C releases it early.`
            : 'Holds a logind idle inhibitor until Ctrl-C. Use --in <time> for a timed hold.',
      };
    }
    case 'logoff': {
      const session = env.XDG_SESSION_ID;
      if (!session) {
        throw new Error(
          'Cannot log off on Linux: $XDG_SESSION_ID is not set in this shell ' +
            '(run shutpc from inside your graphical session, not over plain ssh/tmux outside it).'
        );
      }
      return {
        argv: ['loginctl', 'terminate-session', session],
        sudo: false,
        note: delaySec > 0 ? 'Linux logoff cannot be delayed; it will happen immediately at the end of the countdown.' : '',
      };
    }
    case 'lock':
      return {
        argv: ['loginctl', 'lock-session'],
        sudo: false,
        note: delaySec > 0 ? 'Screen lock cannot be delayed natively; use --countdown to lock after a delay.' : 'Requires logind (systemd).',
      };
    case 'abort':
      return { argv: ['shutdown', '-c'], sudo: true, note: '' };
    case 'status':
      return {
        argv: ['shutdown', '--show'],
        sudo: false,
        note: 'Asks logind for a scheduled shutdown/reboot/halt (systemd ≥ 250; shutpc falls back to busctl). `systemctl list-jobs` does not show it. Delayed sleep/hibernate from systemd-run shows in `systemctl list-timers`.',
      };
    default:
      throw new Error(`Unsupported action "${action}" on Linux`);
  }
}

module.exports = { linuxCommand };
