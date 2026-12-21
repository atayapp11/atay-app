import { config } from './config.js';
import { one, run } from './db.js';

// One switch for the whole earning programme: her earnings screen and the weekly prize live and
// die together. Off by default. The admin flips it from the panel, no deploy needed; the env var
// exists so a test run can start with it already on.
export function earningsOn() {
  if (config.earnings.enabledFromEnv) return true;
  return (one("SELECT value FROM settings WHERE key='earnings_enabled'")?.value || '0') === '1';
}

export function setEarnings(on) {
  run("INSERT INTO settings(key,value) VALUES('earnings_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", on ? '1' : '0');
  return earningsOn();
}
