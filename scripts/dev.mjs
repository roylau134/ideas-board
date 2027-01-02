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

const shutdown = (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  children.forEach((child) => {
    if (!child.killed) {
      child.kill(signal);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

children.forEach((child) => {
  child.on('exit', (code) => {
    if (!shuttingDown) {
      shutdown('SIGTERM');
      process.exitCode = code ?? 0;
    }
  });
});
