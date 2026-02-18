'use strict';

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

/**
 * Run lsof to get all listening TCP ports + active UDP ports.
 * Returns raw parsed rows: { pid, command, proto, port, state, address }
 */
function getRawPorts() {
  const rows = [];
  const seen = new Set();

  try {
    // TCP LISTEN ports
    const tcpOut = execSync(
      'lsof -iTCP -n -P -sTCP:LISTEN 2>/dev/null',
      { encoding: 'utf8', timeout: 8000 }
    );
    parseLsofOutput(tcpOut, 'TCP', rows, seen);
  } catch (_) { /* no TCP ports or lsof not available */ }

  try {
    // UDP ports (no state filter – UDP is connectionless)
    const udpOut = execSync(
      'lsof -iUDP -n -P 2>/dev/null',
      { encoding: 'utf8', timeout: 8000 }
    );
    parseLsofOutput(udpOut, 'UDP', rows, seen);
  } catch (_) { /* no UDP ports */ }

  return rows;
}

function parseLsofOutput(output, proto, rows, seen) {
  const lines = output.trim().split('\n');
  // Skip header line
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;

    // lsof columns: COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
    // NAME is like: *:3000 (LISTEN)  or  127.0.0.1:5432 (LISTEN)  or  [::]:8080 (LISTEN)
    const parts = line.trim().split(/\s+/);
    if (parts.length < 9) continue;

    // Decode lsof-encoded names like "Code\x20Helper" → "Code Helper"
    const command = parts[0].replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    );
    const pid = parseInt(parts[1], 10);
    if (isNaN(pid)) continue;

    // NAME field is the last token, potentially "(LISTEN)" or "(ESTABLISHED)" after it
    const nameFull = parts.slice(8).join(' ');
    // Extract address:port  e.g. "*:3000", "127.0.0.1:3000", "[::1]:3000"
    const nameMatch = nameFull.match(/^([^\s(]+)/);
    if (!nameMatch) continue;

    const nameAddr = nameMatch[1];
    // Port is after the last colon
    const portStr = nameAddr.split(':').pop();
    const port = parseInt(portStr, 10);
    if (isNaN(port) || port === 0) continue;

    // Address part
    const colonIdx = nameAddr.lastIndexOf(':');
    const address = colonIdx !== -1 ? nameAddr.slice(0, colonIdx) : '*';

    // State from parenthesis e.g. "(LISTEN)"
    const stateMatch = nameFull.match(/\(([^)]+)\)/);
    const state = stateMatch ? stateMatch[1] : (proto === 'UDP' ? 'UDP' : '');

    // Deduplicate by pid+proto+port
    const key = `${pid}:${proto}:${port}`;
    if (seen.has(key)) continue;
    seen.add(key);

    rows.push({ pid, command, proto, port, address, state });
  }
}

/**
 * Given a PID, find the current working directory of the process.
 */
function getCwd(pid) {
  try {
    const result = execSync(
      `lsof -p ${pid} 2>/dev/null | grep ' cwd '`,
      { encoding: 'utf8', timeout: 3000 }
    );
    const line = result.trim().split('\n')[0];
    if (!line) return null;
    // Last column is the path
    const parts = line.trim().split(/\s+/);
    return parts[parts.length - 1] || null;
  } catch (_) {
    return null;
  }
}

/**
 * Derive a human-readable project name from a cwd path.
 * Looks for package.json name, pyproject.toml name, or just basename.
 */
function detectProject(cwd) {
  if (!cwd || cwd === '/') return null;

  // Walk up to find a project root (package.json, pyproject.toml, Cargo.toml, go.mod)
  const projectFiles = ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', '.git'];
  let dir = cwd;

  for (let depth = 0; depth < 6; depth++) {
    for (const file of projectFiles) {
      const filePath = path.join(dir, file);
      try {
        fs.accessSync(filePath);
        // Found a project root
        if (file === 'package.json') {
          try {
            const pkg = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            if (pkg.name) return pkg.name;
          } catch (_) {}
        }
        // For .git, use directory name
        return path.basename(dir);
      } catch (_) {}
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  // Fallback: use basename of cwd
  return path.basename(cwd) || null;
}

/**
 * Get full command line of a PID using ps.
 */
function getCommandLine(pid) {
  try {
    const out = execSync(
      `ps -p ${pid} -o command= 2>/dev/null`,
      { encoding: 'utf8', timeout: 2000 }
    ).trim();
    return out || null;
  } catch (_) {
    return null;
  }
}

/**
 * Main function: scan all ports and enrich with project info.
 * Returns array of PortEntry objects.
 */
function scanPorts(opts = {}) {
  const { filter, proto: protoFilter } = opts;
  const raw = getRawPorts();

  // Enrich each row
  const enriched = raw.map(row => {
    const cwd = getCwd(row.pid);
    const project = detectProject(cwd) || '-';
    const cmdLine = getCommandLine(row.pid) || row.command;

    return {
      port: row.port,
      proto: row.proto,
      state: row.state,
      pid: row.pid,
      process: row.command,
      project,
      cwd: cwd || '-',
      cmdLine: cmdLine ? truncate(cmdLine, 50) : row.command,
    };
  });

  // Apply filters
  let result = enriched;

  if (protoFilter) {
    result = result.filter(r => r.proto.toLowerCase() === protoFilter.toLowerCase());
  }

  if (filter) {
    const f = filter.toLowerCase();
    result = result.filter(r =>
      String(r.port).includes(f) ||
      r.process.toLowerCase().includes(f) ||
      r.project.toLowerCase().includes(f)
    );
  }

  // Sort by port
  result.sort((a, b) => a.port - b.port);

  return result;
}

/**
 * Find entries for a specific port number (both TCP and UDP).
 */
function findByPort(port) {
  const all = scanPorts();
  return all.filter(r => r.port === port);
}

function truncate(str, max) {
  if (str.length <= max) return str;
  return str.slice(0, max - 1) + '…';
}

module.exports = { scanPorts, findByPort, getCwd, detectProject };
