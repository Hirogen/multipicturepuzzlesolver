// Runs the tests in three groups, each side by side (all at once would overload the computer) and prints each result when it is done.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const run = (...a) => new Promise(done => {
  const p = spawn(process.execPath, [fileURLToPath(new URL(a[0], import.meta.url)), ...a.slice(1)]); let out = '';
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
  p.on('close', code => { console.log(`--- ${a.join(' ')}${code ? '  FAILED' : ''}\n${out}`); if (code) process.exitCode = 1; done(); });
});
await Promise.all([run('synthetic.mjs'), run('engine.mjs'), run('follow.mjs'), run('app.mjs', 'drawn'), run('app.mjs', 'filling')]);
await Promise.all([run('twodays.mjs'), run('app.mjs', 'real'), run('lifted.mjs')]);
await Promise.all([run('sharp.mjs'), run('real.mjs')]);
