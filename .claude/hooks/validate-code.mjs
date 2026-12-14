#!/usr/bin/env node
// PostToolUse hook: type-checks the web workspace after Edit/Write
// touches a .ts or .tsx file inside web/src.
//
// Exit codes:
//   0 - validation passed, or the file is out of scope
//   1 - infrastructure error (bad input, npm/tsc could not run, timeout)
//   2 - TypeScript reported errors (details on stderr, fed back to Claude)

import { spawnSync } from 'node:child_process';
import path from 'node:path';

const PREFIX = '[validate-code]';
// Must stay below the hook timeout configured in .claude/settings.json (120 s).
const TSC_TIMEOUT_MS = 90_000;

function fail(message) {
  process.stderr.write(`${PREFIX} Infrastructure error: ${message}\n`);
  process.exit(1);
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

let event;
try {
  event = JSON.parse(await readStdin());
} catch (error) {
  fail(`could not parse hook event from stdin (${error.message}).`);
}

const filePath = event?.tool_input?.file_path;
if (typeof filePath !== 'string' || filePath === '') {
  // Nothing to validate (e.g. unexpected tool payload).
  process.exit(0);
}

const projectDir = process.env.CLAUDE_PROJECT_DIR || event.cwd;
if (!projectDir) fail('CLAUDE_PROJECT_DIR is not set and the event has no cwd.');

const root = path.resolve(projectDir);
const absolute = path.resolve(root, filePath);
// Normalise to forward slashes so the check behaves the same on Windows and macOS.
const relative = path.relative(root, absolute).split(path.sep).join('/');

const inScope =
  relative.startsWith('web/src/') && /\.(ts|tsx)$/i.test(relative);
if (!inScope) process.exit(0);

const result = spawnSync('npm', ['exec', '-w', 'web', '--', 'tsc', '--noEmit'], {
  cwd: root,
  encoding: 'utf8',
  timeout: TSC_TIMEOUT_MS,
  // npm is npm.cmd on Windows; Node 20+ refuses to spawn .cmd files without a shell.
  // Arguments are fixed literals, so using a shell here is safe.
  shell: process.platform === 'win32',
  windowsHide: true,
});

if (result.error) {
  if (result.error.code === 'ETIMEDOUT') {
    fail(`tsc did not finish within ${TSC_TIMEOUT_MS / 1000} s.`);
  }
  fail(`could not run tsc (${result.error.message}).`);
}
if (result.signal) fail(`tsc was terminated by signal ${result.signal}.`);

if (result.status === 0) {
  process.stdout.write(`${PREFIX} TypeScript validation passed after editing ${relative}.\n`);
  process.exit(0);
}

const output = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();

// tsc prints diagnostics as "file(line,col): error TSxxxx". Without any, the
// non-zero exit came from npm or the environment, not from type errors.
if (!/error TS\d+/.test(output)) {
  fail(`tsc exited with code ${result.status} without TypeScript diagnostics.\n${output}`);
}

process.stderr.write(
  `${PREFIX} TypeScript validation FAILED after editing ${relative}.\n` +
    `Run "npm exec -w web -- tsc --noEmit" from the repository root to reproduce.\n\n` +
    `${output}\n`,
);
process.exit(2);
