'use strict';

const Table = require('cli-table3');
const chalk = require('chalk');

// Color scheme for proto badges
const PROTO_COLOR = {
  TCP: chalk.cyan,
  UDP: chalk.yellow,
};

// Color for state
function stateColor(state) {
  switch (state) {
    case 'LISTEN':      return chalk.green(state);
    case 'ESTABLISHED': return chalk.blue(state);
    case 'UDP':         return chalk.yellow(state);
    case 'TIME_WAIT':   return chalk.gray(state);
    case 'CLOSE_WAIT':  return chalk.red(state);
    default:            return chalk.gray(state || '-');
  }
}

// Color port number based on well-known ranges
function portColor(port) {
  if (port < 1024)         return chalk.red.bold(port);    // system ports
  if (port >= 3000 && port <= 9999) return chalk.green.bold(port); // dev ports
  return chalk.white(port);
}

// Abbreviate long project/command names
function abbrev(str, max) {
  if (!str || str === '-') return chalk.gray('-');
  if (str.length <= max) return str;
  return str.slice(0, max - 1) + '…';
}

/**
 * Render a full table of port entries.
 */
function renderTable(entries) {
  if (entries.length === 0) {
    console.log(chalk.gray('\n  No matching ports found.\n'));
    return;
  }

  const table = new Table({
    head: [
      chalk.bold.white('PORT'),
      chalk.bold.white('PROTO'),
      chalk.bold.white('STATE'),
      chalk.bold.white('PID'),
      chalk.bold.white('PROCESS'),
      chalk.bold.white('PROJECT'),
      chalk.bold.white('COMMAND'),
    ],
    colWidths: [8, 7, 13, 8, 14, 22, 42],
    style: {
      head: [],
      border: ['gray'],
      compact: false,
    },
    chars: {
      top: '─', 'top-mid': '┬', 'top-left': '╭', 'top-right': '╮',
      bottom: '─', 'bottom-mid': '┴', 'bottom-left': '╰', 'bottom-right': '╯',
      left: '│', 'left-mid': '├', mid: '─', 'mid-mid': '┼',
      right: '│', 'right-mid': '┤', middle: '│',
    },
  });

  for (const e of entries) {
    const protoBadge = (PROTO_COLOR[e.proto] || chalk.white)(e.proto);
    table.push([
      portColor(e.port),
      protoBadge,
      stateColor(e.state),
      chalk.gray(e.pid),
      chalk.cyan(abbrev(e.process, 13)),
      chalk.yellow(abbrev(e.project, 20)),
      chalk.gray(abbrev(e.cmdLine, 40)),
    ]);
  }

  const header = chalk.bold.white('\n  portmap') +
    chalk.gray(` — ${entries.length} port${entries.length !== 1 ? 's' : ''} in use\n`);
  console.log(header);
  console.log(table.toString());
  console.log();
}

/**
 * Render a single-port detail view (used before kill).
 */
function renderPortDetail(entry) {
  console.log();
  console.log(`  ${chalk.bold('Port')}    ${portColor(entry.port)} / ${(PROTO_COLOR[entry.proto] || chalk.white)(entry.proto)}`);
  console.log(`  ${chalk.bold('State')}   ${stateColor(entry.state)}`);
  console.log(`  ${chalk.bold('PID')}     ${chalk.gray(entry.pid)}`);
  console.log(`  ${chalk.bold('Process')} ${chalk.cyan(entry.process)}`);
  console.log(`  ${chalk.bold('Project')} ${chalk.yellow(entry.project)}`);
  if (entry.cwd && entry.cwd !== '-') {
    console.log(`  ${chalk.bold('Dir')}     ${chalk.gray(entry.cwd)}`);
  }
  console.log(`  ${chalk.bold('Command')} ${chalk.gray(entry.cmdLine)}`);
  console.log();
}

/**
 * Print a simple status message.
 */
function info(msg)    { console.log(chalk.cyan('  ℹ ') + msg); }
function success(msg) { console.log(chalk.green('  ✓ ') + msg); }
function warn(msg)    { console.log(chalk.yellow('  ⚠ ') + msg); }
function error(msg)   { console.log(chalk.red('  ✗ ') + msg); }

module.exports = { renderTable, renderPortDetail, info, success, warn, error };
