'use strict';

const { execSync } = require('child_process');
const readline = require('readline');
const { findByPort } = require('./scanner');
const { renderPortDetail, success, warn, error, info } = require('./display');
const chalk = require('chalk');

/**
 * Kill the process(es) occupying a given port.
 * Options:
 *   force  – skip confirmation prompt
 *   signal – signal to send (default SIGTERM, use SIGKILL for -9)
 */
async function killPort(port, opts = {}) {
  const { force = false, signal = 'SIGTERM' } = opts;

  info(`Scanning for processes on port ${chalk.bold(port)}…`);
  const entries = findByPort(port);

  if (entries.length === 0) {
    warn(`No process found listening on port ${port}.`);
    process.exit(0);
  }

  // Show details for each match
  for (const entry of entries) {
    renderPortDetail(entry);
  }

  // Collect unique PIDs
  const pids = [...new Set(entries.map(e => e.pid))];

  if (!force) {
    const confirmed = await confirm(
      `Kill ${pids.length > 1 ? 'these processes' : 'this process'}? (${pids.join(', ')}) [y/N] `
    );
    if (!confirmed) {
      warn('Aborted — no processes were killed.');
      process.exit(0);
    }
  }

  let allOk = true;
  for (const pid of pids) {
    try {
      process.kill(pid, signal);
      success(`Sent ${signal} to PID ${chalk.bold(pid)}`);
    } catch (err) {
      if (err.code === 'EPERM') {
        // Try with sudo kill
        try {
          execSync(`sudo kill -${signalNumber(signal)} ${pid}`, { stdio: 'inherit' });
          success(`Sent ${signal} to PID ${chalk.bold(pid)} (via sudo)`);
        } catch (_) {
          error(`Permission denied: could not kill PID ${pid}. Try: sudo portmap kill ${port}`);
          allOk = false;
        }
      } else if (err.code === 'ESRCH') {
        warn(`PID ${pid} no longer exists.`);
      } else {
        error(`Failed to kill PID ${pid}: ${err.message}`);
        allOk = false;
      }
    }
  }

  // Verify the port was freed
  if (allOk) {
    await sleep(400);
    const remaining = findByPort(port);
    if (remaining.length === 0) {
      success(`Port ${chalk.bold(port)} is now free.`);
    } else {
      warn(`Port ${port} still appears in use. The process may need more time to exit.`);
      info(`Try: portmap kill ${port} --force --signal SIGKILL`);
    }
  }
}

function signalNumber(sig) {
  const map = { SIGTERM: 15, SIGKILL: 9, SIGHUP: 1, SIGINT: 2 };
  return map[sig] || 15;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function confirm(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(chalk.yellow('  ? ') + question, answer => {
      rl.close();
      resolve(answer.toLowerCase() === 'y' || answer.toLowerCase() === 'yes');
    });
  });
}

module.exports = { killPort };
