import { DEVICE_PRESETS } from '../devices.js';
import { roles } from '../roles.js';

// In Windows PowerShell, npm swallows the "--" in `npm run x -- --role candidate "..."`, takes
// --role as its own setting and hands the script npm_config_role=true plus a loose "candidate"
// argument. These helpers put such values back: when a flag arrived as "true", its value is the
// first loose argument that looks like one, and that argument is removed from the prompt words.
// Free-text values (--focus, --paths, --site-user) can't be recognised this way; in PowerShell
// write those as --focus="search and filters".

/**
 * True when a --no-<name> flag was given: as an argument, or via npm, which turns --no-ai into
 * npm_config_ai="" (current npm) or "false" (older npm).
 */
export function npmOff(name: string, args: string[]): boolean {
  const v = process.env[`npm_config_${name}`];
  return args.includes(`--no-${name}`) || v === '' || v === 'false';
}

/** What a loose value of each kind of flag looks like. */
export const looksLike = {
  role: (w: string) => w in roles,
  roles: (w: string) => w === 'all' || w.split(',').every(r => r.trim() in roles),
  device: (w: string) => w.toLowerCase() === 'all' || w.split(',').every(d => d.trim().toLowerCase() in DEVICE_PRESETS),
  model: (w: string) => /^claude-[\w.-]+$/.test(w),
  number: (w: string) => /^\d+$/.test(w)
};

/**
 * The flag's value. Unchanged unless npm left it as "true"; then the first word in `words` that
 * `fits` is taken out of `words` and returned. Exits with a clear message when there is none.
 */
export function recoverFlag(
  value: string | undefined,
  flag: string,
  words: string[],
  fits: (w: string) => boolean
): string | undefined {
  if (value !== 'true') return value;
  const i = words.findIndex(fits);
  if (i < 0) {
    console.error(`--${flag} needs a value. In PowerShell you can also write it as --${flag}=value.`);
    process.exit(2);
  }
  return words.splice(i, 1)[0];
}
