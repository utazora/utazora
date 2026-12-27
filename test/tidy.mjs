// Loaded before the tests. One temp folder holds everything a run writes, and it goes when the run ends.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.AHUB_TEST_TEMP) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-'));
  for (const name of ['AHUB_TEST_TEMP', 'TMPDIR', 'TEMP', 'TMP']) process.env[name] = dir;
  process.on('exit', () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {
      // Something still holds a file. The next clean-up of the computer takes it.
    }
  });
}
