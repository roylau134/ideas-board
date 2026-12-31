import { spawn } from 'node:child_process';

const commands = [
  ['pnpm', ['run', 'server:dev']],
  ['pnpm', ['run', 'dev']],
];

const children = commands.map(([cmd, args]) =>
  spawn(cmd, args, {
    stdio: 'inherit',
    env: process.env,
  }),
);

let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill(signal);
    }
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

for (const child of children) {
  child.on('exit', (code) => {
    if (!shuttingDown) {
      shutdown('SIGTERM');
      process.exitCode = code ?? 0;
    }
  });
}
