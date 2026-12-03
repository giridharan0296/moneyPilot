// Starts Metro for the development build, first stopping any Metro that is
// still running (an old one holds port 8081 and makes Expo ask for another).
//
//   npm run metro                 stop old Metro, start a new one
//   npm run metro -- --clear      same, with an empty Metro cache
//   npm run metro -- --stop       only stop running Metro
//
// Any other flags are passed to `expo start`.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const expoCli = join(root, 'node_modules', 'expo', 'bin', 'cli');
const args = process.argv.slice(2);
const stopOnly = args.includes('--stop');

function runningMetroPids() {
  if (process.platform !== 'win32') {
    try {
      return execFileSync('pgrep', ['-f', 'expo/bin/cli.*start'], { encoding: 'utf8' })
        .split('\n').map(Number).filter(Boolean);
    } catch {
      return []; // pgrep exits 1 when nothing matches
    }
  }
  const script = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | "
    + "Where-Object { $_.CommandLine -match 'expo[\\\\/]bin[\\\\/]cli.*\\bstart\\b|expo start' } | "
    + 'ForEach-Object { $_.ProcessId }';
  const out = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' });
  return out.split(/\r?\n/).map(Number).filter(Boolean);
}

function stopMetro() {
  const pids = runningMetroPids().filter((pid) => pid !== process.pid);
  for (const pid of pids) {
    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        process.kill(pid);
      }
    } catch {
      // Already gone.
    }
  }
  console.log(pids.length ? `Stopped ${pids.length} running Metro (pid ${pids.join(', ')}).` : 'No Metro was running.');
}

stopMetro();
if (stopOnly) process.exit(0);

if (!existsSync(expoCli)) {
  console.error('Expo is not installed. Run `npm install` first.');
  process.exit(1);
}

const startArgs = ['start', ...args];
console.log(`Starting Metro: expo ${startArgs.join(' ')}`);
const child = spawn(process.execPath, [expoCli, ...startArgs], { cwd: root, stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
