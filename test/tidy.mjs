// Loaded before the tests. One temp folder holds everything a run writes, and it goes when the run ends. Keys stay in memory.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AHUB_TEST_KEYS = 'memory'; // else a room keeps its keys in the key store of this computer, next to the owner's own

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

// Windows holds a folder until the last process in it has ended, and Node 22 gives up on it at once.
// A test that is done has nothing more to say by then, and the folder goes with the run. The app's own calls still fail.
if (process.platform === 'win32') {
  const rmSync = fs.rmSync;
  const tests = new URL('.', import.meta.url).href;
  fs.rmSync = (target, options) => {
    try {
      rmSync(target, options);
    } catch (err) {
      const caller = new Error().stack.split('\n')[2] || '';
      if (!options?.recursive || !['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(err.code) || !caller.includes(tests)) throw err;
    }
  };
}
