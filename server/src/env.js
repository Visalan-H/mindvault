import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

// Loads the root .env whatever folder the script was started from.
export function loadRootEnv() {
  try {
    process.loadEnvFile(path.join(REPO_ROOT, '.env'));
  } catch {
    // no .env file; fall back to the process environment
  }
}

// Relative paths in .env are relative to the repo root.
export const fromRoot = (p) => path.resolve(REPO_ROOT, p);
