#!/usr/bin/env node
'use strict';

const { Command } = require('commander');
const chalk = require('chalk');
const { scanPorts } = require('./scanner');
const { renderTable, info, error } = require('./display');
const { killPort } = require('./killer');
const pkg = require('../package.json');

const program = new Command();

program
  .name('portmap')
  .description(chalk.cyan('See every port in use, what\'s running it, and kill anything.'))
  .version(pkg.version, '-v, --version')
  .addHelpText('after', `
${chalk.bold('Examples:')}
  ${chalk.gray('$')} portmap                      List all ports in use
  ${chalk.gray('$')} portmap --tcp                 Show only TCP ports
  ${chalk.gray('$')} portmap --udp                 Show only UDP ports
  ${chalk.gray('$')} portmap --filter node         Filter by process or project name
  ${chalk.gray('$')} portmap kill 3000             Kill the process on port 3000
  ${chalk.gray('$')} portmap kill 3000 --force     Kill without confirmation
  ${chalk.gray('$')} portmap kill 3000 -9          Force kill with SIGKILL
  ${chalk.gray('$')} portmap info 3000             Show details for port 3000
`);

// ─── Default command: list all ports ──────────────────────────────────────────

program
  .option('--tcp', 'Show only TCP ports')
  .option('--udp', 'Show only UDP ports')
  .option('-f, --filter <query>', 'Filter by port, process, or project name')
  .option('--json', 'Output as JSON')
  .action((opts) => {
    const proto = opts.tcp ? 'TCP' : opts.udp ? 'UDP' : undefined;
    if (!opts.json) info('Scanning ports…');

    try {
      const entries = scanPorts({ filter: opts.filter, proto });

      if (opts.json) {
        console.log(JSON.stringify(entries, null, 2));
      } else {
        renderTable(entries);
      }
    } catch (err) {
      error('Failed to scan ports: ' + err.message);
      process.exit(1);
    }
  });

// ─── kill <port> ──────────────────────────────────────────────────────────────

program
  .command('kill <port>')
  .description('Kill the process using the specified port')
  .option('-f, --force', 'Skip confirmation prompt')
  .option('-9, --sigkill', 'Use SIGKILL instead of SIGTERM (force kill)')
  .option('-s, --signal <sig>', 'Signal to send (SIGTERM, SIGKILL, SIGHUP…)', 'SIGTERM')
  .action(async (portStr, opts) => {
    const port = parseInt(portStr, 10);
    if (isNaN(port) || port < 1 || port > 65535) {
      error(`Invalid port number: ${portStr}`);
      process.exit(1);
    }

    const signal = opts.sigkill ? 'SIGKILL' : opts.signal;

    try {
      await killPort(port, { force: opts.force, signal });
    } catch (err) {
      error('Error: ' + err.message);
      process.exit(1);
    }
  });

// ─── info <port> ──────────────────────────────────────────────────────────────

program
  .command('info <port>')
  .description('Show detailed information about a port')
  .action((portStr) => {
    const port = parseInt(portStr, 10);
    if (isNaN(port)) {
      error(`Invalid port: ${portStr}`);
      process.exit(1);
    }

    const { findByPort } = require('./scanner');
    const { renderPortDetail, warn } = require('./display');

    info(`Looking up port ${port}…`);
    const entries = findByPort(port);

    if (entries.length === 0) {
      warn(`Nothing is using port ${port}.`);
    } else {
      entries.forEach(renderPortDetail);
    }
  });

program.parse(process.argv);
