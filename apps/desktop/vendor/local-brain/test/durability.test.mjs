// The ledger's durability, the owner lock, and where a brain may live.

import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Ledger, LedgerCorrupt, isPrefixLedger } from '../src/ledger.mjs';
import { OwnerLockHeld, acquireOwnerLock, holderIsLive } from '../src/owner-lock.mjs';
import { assertNotSynced, knownSyncRoots, layout, syncedFolderReason } from '../src/paths.mjs';
import { recoverInterrupted } from '../src/recovery.mjs';
import { backupEntries, LocalBrain } from '../src/service.mjs';
import { GbrainServer, GbrainToolError, provision } from '../src/gbrain.mjs';
import { startLocalBrain } from '../src/client.mjs';
import { JsonRpcPeer, ERRORS } from '../src/jsonrpc.mjs';
import { EventEmitter } from 'node:events';
import { corpus, withdrawal } from './fixtures/corpus.mjs';
import { removeRoot, tempRoot, waitFor } from './helpers.mjs';

test('an interrupted restore rolls back its sole old home and removes only operation leftovers', async () => {
  const root = tempRoot();
  try {
    const paths = layout(root);
    mkdirSync(join(root, 'replaced-1'));
    writeFileSync(join(root, 'replaced-1', 'proof'), 'live state');
    mkdirSync(join(root, 'restore-2'));
    writeFileSync(join(root, 'restore-2', 'proof'), 'partial incoming');
    mkdirSync(join(root, 'unrelated'));
    const result = await recoverInterrupted(paths);
    assert.equal(result.rolledBack, 'replaced-1');
    assert.equal(readFileSync(join(paths.gbrainHome, 'proof'), 'utf8'), 'live state');
    assert.deepEqual(result.removed, ['restore-2']);
    assert.equal(existsSync(join(root, 'unrelated')), true);
  } finally {
    removeRoot(root);
  }
});

test('ambiguous interrupted homes are preserved, never guessed or deleted', async () => {
  const root = tempRoot();
  try {
    const paths = layout(root);
    for (const name of ['replaced-1', 'gbrain-retired-2', 'restore-3']) mkdirSync(join(root, name));
    await assert.rejects(recoverInterrupted(paths), (error) => error.code === 'datastore_ambiguous');
    assert.deepEqual(await recoverInterrupted(paths, { ambiguous: 'keep' }), { rolledBack: null, removed: [] });
    for (const name of ['replaced-1', 'gbrain-retired-2', 'restore-3']) assert.equal(existsSync(join(root, name)), true);
  } finally {
    removeRoot(root);
  }
});

test('every private backup entry uses owner-only modes, including marker and ledger', async () => {
  const root = tempRoot();
  try {
    const paths = layout(root);
    for (const dir of [paths.datastore, paths.gbrainConfigDir, paths.ledgerDir]) mkdirSync(dir, { recursive: true });
    for (const file of [join(paths.datastore, 'page'), paths.gbrainConfigFile, paths.provisionedMarker, paths.ledgerFile]) {
      writeFileSync(file, 'synthetic fixture', { mode: 0o644 });
    }
    const entries = await backupEntries(paths, { format: 'fixture' });
    for (const entry of entries) assert.equal(entry.mode, entry.type === '5' ? 0o700 : 0o600, entry.path);
    for (const name of ['manifest.json', 'ledger/ledger.jsonl', 'gbrain/atum-provisioned.json']) {
      assert.ok(entries.some((entry) => entry.path === name), name);
    }
  } finally {
    removeRoot(root);
  }
});

test('a ledger replays exactly what was appended, in order', () => {
  const dir = tempRoot();
  try {
    const path = join(dir, 'ledger.jsonl');
    const seen = [];
    const ledger = new Ledger(path, (record) => seen.push(record.type));
    ledger.open();
    ledger.append({ type: 'fence', since: 1 });
    ledger.append({ type: 'fence', since: 2 });
    ledger.close();
    const replayed = [];
    const again = new Ledger(path, (record) => replayed.push([record.seq, record.type]));
    assert.deepEqual(again.open(), { records: 3, dropped: 0 });
    assert.deepEqual(replayed, [[1, 'genesis'], [2, 'fence'], [3, 'fence']]);
    again.append({ type: 'fence', since: 3 });
    assert.equal(again.seq, 4);
    again.close();
  } finally {
    removeRoot(dir);
  }
});

test('a torn last line (never acknowledged) is dropped; a damaged middle line refuses to load', () => {
  const dir = tempRoot();
  try {
    const path = join(dir, 'ledger.jsonl');
    const ledger = new Ledger(path, () => {});
    ledger.open();
    ledger.append({ type: 'fence', since: 1 });
    ledger.close();
    appendFileSync(path, '{"seq":3,"prev":"x","type":"fen');
    const torn = new Ledger(path, () => {});
    assert.deepEqual(torn.open(), { records: 2, dropped: 1 });
    torn.append({ type: 'fence', since: 2 });
    torn.close();
    assert.equal(readFileSync(path, 'utf8').split('\n').filter(Boolean).length, 3);
    const lines = readFileSync(path, 'utf8').split('\n');
    lines[1] = lines[1].replace('"since":1', '"since":9');
    writeFileSync(path, lines.join('\n'));
    assert.throws(() => new Ledger(path, () => {}).open(), LedgerCorrupt);
  } finally {
    removeRoot(dir);
  }
});

test('a backup\'s ledger is a prefix of the live one until they diverge', () => {
  assert.equal(isPrefixLedger('a\nb\n', 'a\nb\nc\n'), true);
  assert.equal(isPrefixLedger('a\nx\n', 'a\nb\nc\n'), false);
  assert.equal(isPrefixLedger('a\nb\nc\nd\n', 'a\nb\n'), false);
});

test('one owner per root; a dead owner\'s lock is taken over; a live one never is', () => {
  const dir = tempRoot();
  try {
    const lockFile = join(dir, 'owner.lock');
    const first = acquireOwnerLock(lockFile, { live: () => true });
    assert.throws(() => acquireOwnerLock(lockFile, { live: () => true }), OwnerLockHeld);
    const second = acquireOwnerLock(lockFile, { live: () => false }); // the first "died"
    assert.notEqual(second.record.nonce, first.record.nonce);
    first.release(); // a stale owner's release never removes the new owner's lock
    assert.equal(JSON.parse(readFileSync(lockFile, 'utf8')).nonce, second.record.nonce);
    second.release();
    const third = acquireOwnerLock(lockFile);
    third.release();
  } finally {
    removeRoot(dir);
  }
});

test('breaking a stale lock never removes a lock another starter published meanwhile', () => {
  const dir = tempRoot();
  try {
    const lockFile = join(dir, 'owner.lock');
    writeFileSync(lockFile, `${JSON.stringify({ pid: 999_999_999, nonce: 'stale' })}\n`);
    const racing = () => {
      // Between our reading the stale holder and breaking it, someone else took over.
      writeFileSync(lockFile, `${JSON.stringify({ pid: process.pid, nonce: 'fresh' })}\n`);
      return false;
    };
    assert.throws(() => acquireOwnerLock(lockFile, { live: racing }), OwnerLockHeld);
    assert.equal(JSON.parse(readFileSync(lockFile, 'utf8')).nonce, 'fresh', 'the other starter keeps its lock');
  } finally {
    removeRoot(dir);
  }
});

test('liveness: a dead PID is stale, an unrelated live process is not the owner', () => {
  assert.equal(holderIsLive({ pid: 999_999_999, hostname: undefined }, { alive: () => false }), false);
  assert.equal(holderIsLive({ pid: process.pid, marker: 'local-brain' }, { alive: () => true, command: () => '/usr/bin/vim' }), false);
  assert.equal(holderIsLive({ pid: process.pid, marker: 'local-brain' }, { alive: () => true, command: () => 'node local-brain/src/cli.mjs serve' }), true);
  assert.equal(holderIsLive({ pid: process.pid }, { alive: () => true, command: () => null }), true);
});

test('never inside a synced folder: known sync roots, a Drive client journal, or RT\'s list', () => {
  const home = tempRoot('lb-home-');
  try {
    for (const syncRoot of knownSyncRoots(home)) {
      assert.match(syncedFolderReason(join(syncRoot, 'x', 'brain'), { home }), /synced folder/);
    }
    const drive = join(home, 'Atum Drive');
    mkdirSync(join(drive, 'sub'), { recursive: true });
    writeFileSync(join(drive, '._sync_abc123.db'), '');
    assert.match(syncedFolderReason(join(drive, 'sub', 'brain'), { home }), /Drive client/);
    const other = join(home, 'Elsewhere');
    assert.match(syncedFolderReason(join(other, 'brain'), { home, forbidUnder: [other] }), /synced folder/);
    const safe = join(home, 'Library', 'Application Support', 'Atum', 'local-brain');
    assert.equal(syncedFolderReason(safe, { home }), null);
    assert.throws(() => assertNotSynced(join(drive, 'brain'), { home }), /never synced/);
  } finally {
    removeRoot(home);
  }
});

test('on macOS the engine runs where it can reach no network', { skip: process.platform !== 'darwin' && 'Seatbelt is macOS only' }, async () => {
  const { createServer } = await import('node:http');
  const { execFile } = await import('node:child_process');
  const { sandboxed } = await import('../src/gbrain.mjs');
  const server = createServer((_request, response) => response.end('ok'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const fetchWith = (command, args) => new Promise((resolve) => {
    execFile(command, args, { timeout: 10_000 }, (error, stdout) => resolve(error ? 'refused' : stdout));
  });
  try {
    assert.equal(await fetchWith('/usr/bin/curl', ['-s', '-m', '5', url]), 'ok', 'the server answers outside the sandbox');
    const inside = sandboxed('/usr/bin/curl', ['-s', '-m', '5', url]);
    assert.equal(inside.sandboxed, true);
    assert.equal(await fetchWith(inside.command, inside.args), 'refused', 'no IP connection is possible inside, not even to localhost');
  } finally {
    server.close();
  }
});

function fakeGbrain(root) {
  const paths = layout(root);
  for (const dir of [paths.gbrainHome, paths.gbrainUserHome, paths.gbrainTmp]) mkdirSync(dir, { recursive: true });
  const logFile = join(root, 'invocations.jsonl');
  const fakeBin = join(root, 'fake-gbrain.sh');
  const script = join(root, 'fake-gbrain.mjs');
  writeFileSync(script, `
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
const logFile = ${JSON.stringify(logFile)};
const args = process.argv.slice(2);
appendFileSync(logFile, JSON.stringify(args) + '\\n');
if (args[0] === 'init') {
  mkdirSync('.gbrain', { recursive: true });
  mkdirSync('brain.pglite', { recursive: true });
  writeFileSync('.gbrain/config.json', '{}');
} else if (args[0] === 'config') {
  process.exit(0);
} else if (args[0] === 'serve') {
  const rl = createInterface({ input: process.stdin });
  rl.on('line', (line) => {
    const msg = JSON.parse(line);
    if (msg.method === 'initialize') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'fake-gbrain', version: '0.60.843' } } }) + '\\n');
    } else if (msg.method === 'tools/call' && msg.params.name === 'close-pipe') {
      process.stdout.end();
    } else if (msg.method === 'tools/call') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: JSON.stringify({ ok: true }) }] } }) + '\\n');
    }
  });
  rl.on('close', () => process.exit(0));
} else if (args[0] === 'call' && args[1] === 'delete_page') {
  const payload = JSON.parse(args[2] ?? '{}');
  if (process.env.HOME !== ${JSON.stringify(paths.gbrainUserHome)} || process.env.GBRAIN_HOME !== ${JSON.stringify(paths.gbrainHome)}
    || process.env.TMPDIR !== ${JSON.stringify(paths.gbrainTmp + '/')} || process.env.PATH !== '/usr/bin:/bin:/usr/sbin:/sbin'
    || process.env.XDG_CONFIG_HOME || process.env.LOCAL_BRAIN_TEST_SENTINEL) process.exit(3);
  if (payload.slug === 'blocked') {
    process.on('SIGTERM', () => {});
    writeFileSync('blocked', String(process.pid));
    await new Promise(resolve => setTimeout(resolve, 15_000));
  }
  if (existsSync('reply')) {
    const { code, output } = JSON.parse(readFileSync('reply', 'utf8'));
    process.exitCode = code;
    process.stdout.write(output);
  } else if (payload.slug === 'missing') {
    process.stdout.write(JSON.stringify({ code: 'page_not_found', message: 'Page not found: missing' }) + '\\n');
    process.exitCode = 1;
  } else if (payload.purge !== true) {
    process.stdout.write(JSON.stringify({ status: 'deleted', slug: payload.slug }) + '\\n');
  } else {
    process.stdout.write(JSON.stringify({ status: 'purged', slug: payload.slug }) + '\\n');
  }
} else {
  process.exit(2);
}
`);
  writeFileSync(fakeBin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(script)} "$@"\n`);
  chmodSync(fakeBin, 0o755);
  return { paths, fakeBin, logFile };
}

test('GbrainServer uses --fail-fast and routes callLocalCli through `gbrain call`', async () => {
  const root = tempRoot('lb-fake-gbrain-');
  const { paths, fakeBin, logFile } = fakeGbrain(root);
  const server = new GbrainServer({ binary: fakeBin, paths });
  try {
    const starting = server.start({ timeoutMs: 10_000 });
    await assert.rejects(server.callLocalCli('delete_page'), { code: 'unavailable' });
    await starting;
    const purged = await server.callLocalCli('delete_page', { slug: 'room/w1', force: true, purge: true, request_id: '00000000-0000-4000-8000-0000000000a1' });
    assert.deepEqual(purged, { status: 'purged', slug: 'room/w1' });
    await assert.rejects(
      server.callLocalCli('delete_page', { slug: 'missing', force: true, purge: true, request_id: '00000000-0000-4000-8000-0000000000a2' }),
      (error) => error instanceof GbrainToolError && error.code === 'page_not_found',
    );
    await assert.rejects(server.callLocalCli('delete_page', { slug: 'blocked' }, { timeoutMs: 100 }), { code: 'unavailable' });
    const marker = join(paths.gbrainHome, 'blocked');
    writeFileSync(marker, '');
    const blocked = assert.rejects(server.callLocalCli('delete_page', { slug: 'blocked' }), { code: 'unavailable' });
    assert.ok(await waitFor(() => Number(readFileSync(marker, 'utf8')) > 0, { timeoutMs: 5000 }));
    const pid = Number(readFileSync(marker, 'utf8'));
    process.kill(server.pid, 'SIGKILL');
    await server.exited;
    await blocked;
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, 'the CLI child exited with its owner');
    await assert.rejects(
      server.callLocalCli('delete_page', { slug: 'room/w1', force: true, purge: true }),
      (error) => error instanceof GbrainToolError && error.code === 'unavailable',
    );
    const invocations = readFileSync(logFile, 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(invocations[0], ['serve', '--fail-fast']);
    assert.equal(invocations[1][0], 'call');
    assert.equal(invocations[1][1], 'delete_page');
    assert.equal(JSON.parse(invocations[1][2]).purge, true);
  } finally {
    await server.stop().catch(() => {});
    removeRoot(root);
  }
});

test('withdrawal stays pending until replay gets a confirmed purge or page absence', async () => {
  const root = tempRoot('lb-purge-replay-');
  const { paths, fakeBin } = fakeGbrain(root);
  const open = () => new LocalBrain({ root, binary: fakeBin, tag: 'v0.60.843.0' });
  const reply = (code, output) => writeFileSync(join(paths.gbrainHome, 'reply'), JSON.stringify({ code, output }));
  let brain = open();
  try {
    await brain.start();
    const message = corpus().financeCanary;
    await brain.ingest(message);
    reply(1, JSON.stringify({ code: 'not_found', message: 'Unknown source: default' }));
    await brain.withdraw(withdrawal({ kind: 'source', source: message.source }, 'exclude'));
    await brain.stop();
    assert.equal(brain.state.pendingPurges.size, 1);
    for (const output of [
      '{"status":"purge_held","purged":true}',
      '{"status":"purged","slug":"wrong"}',
      'warning\n{"status":"purged"}',
    ]) {
      reply(0, output);
      brain = open();
      await assert.rejects(brain.start(), /did not confirm purge|invalid output/);
      assert.equal(brain.state.pendingPurges.size, 1);
    }
    reply(1, JSON.stringify({ code: 'page_not_found', message: 'Page not found.' }));
    brain = open();
    await brain.start();
    assert.equal(brain.state.pendingPurges.size, 0);
    assert.equal(brain.status, 'ready');
  } finally {
    await brain.stop();
    removeRoot(root);
  }
});

test('a transient purge refusal during owner restart retries replay on the live engine', async () => {
  const root = tempRoot('lb-restart-replay-');
  const { paths, fakeBin } = fakeGbrain(root);
  const reply = (code, output) => writeFileSync(join(paths.gbrainHome, 'reply'), JSON.stringify({ code, output }));
  const logs = [];
  const brain = new LocalBrain({ root, binary: fakeBin, tag: 'v0.60.843.0', log: line => logs.push(line) });
  try {
    await brain.start();
    const message = corpus().financeCanary;
    await brain.ingest(message);
    reply(0, '{"status":"deleted","purge_held":true}');
    await brain.withdraw(withdrawal({ kind: 'source', source: message.source }, 'exclude'));
    assert.ok(await waitFor(() => logs.some(line => line.startsWith('purge deferred')), { timeoutMs: 5000 }));
    process.kill(brain.info().gbrain.pid, 'SIGKILL');
    assert.ok(await waitFor(() => logs.some(line => line.startsWith('gbrain restart failed')), { timeoutMs: 5000 }));
    assert.equal(brain.status, 'degraded');
    assert.equal(brain.info().pendingPurges, 1);
    const restarted = brain.info().gbrain.pid;
    reply(1, '{"code":"not_found","message":"Page not found."}');
    assert.ok(await waitFor(() => brain.status === 'ready', { timeoutMs: 5000 }));
    assert.equal(brain.info().gbrain.pid, restarted);
    assert.equal(brain.info().pendingPurges, 0);
  } finally {
    await brain.stop();
    removeRoot(root);
  }
});

test('compaction purges the delta on the builder and gates the swapped engine on replay', async (t) => {
  const root = tempRoot('lb-compact-replay-');
  const { fakeBin } = fakeGbrain(root);
  const brain = new LocalBrain({ root, binary: fakeBin, tag: 'v0.60.843.0' });
  try {
    await brain.start();
    const original = brain.info().gbrain.pid;
    const message = corpus().financeCanary;
    await brain.ingest(message);
    const calls = [];
    t.mock.method(GbrainServer.prototype, 'callLocalCli', async function (tool, args) {
      calls.push([this.pid, tool, args.slug, args.purge]);
      if (this.pid === original) return { status: 'purged', slug: args.slug };
      if (this.pid !== brain.info().gbrain.pid) throw new GbrainToolError(tool, 'page_not_found', 'Page not found.');
      return { status: 'held', purge_held: true };
    });
    const copying = brain.compact();
    await brain.withdraw(withdrawal({ kind: 'source', source: message.source }, 'exclude'));
    await assert.rejects(copying, /did not confirm purge/);
    assert.equal(brain.status, 'degraded');
    assert.equal(calls.length, 3);
    assert.equal(calls[0][0], original);
    assert.equal(calls[2][0], brain.info().gbrain.pid);
    assert.equal(new Set(calls.map(([pid]) => pid)).size, 3);
    for (const [, tool, slug, purge] of calls) assert.deepEqual([tool, slug, purge], ['delete_page', calls[0][2], true]);
  } finally {
    await brain.stop();
    removeRoot(root);
  }
});

test('a failed service spawn rejects and an engine losing stdout is reaped', async () => {
  const root = tempRoot();
  const { paths, fakeBin } = fakeGbrain(root);
  const server = new GbrainServer({ binary: fakeBin, paths });
  try {
    await assert.rejects(startLocalBrain({ root, node: join(root, 'missing-node') }), { code: 'ENOENT' });
    await server.start();
    await assert.rejects(server.call('close-pipe', {}, { timeoutMs: 3000 }), { code: ERRORS.closed });
    assert.ok(await waitFor(() => !server.running, { timeoutMs: 3000 }));
  } finally {
    await server.stop();
    removeRoot(root);
  }
});

test('JsonRpcPeer settles pending calls on abrupt close, write throw, and oversized lines', async () => {
  const input = Object.assign(new EventEmitter(), { setEncoding() {} });
  const output = Object.assign(new EventEmitter(), { write(_frame, cb) { cb?.(); } });
  const peer = new JsonRpcPeer({ input, output, maxLineBytes: 64 });
  const pending = peer.request('brain.info', {}, { timeoutMs: 10_000 });
  input.emit('close');
  await assert.rejects(pending, (error) => error.code === ERRORS.closed);

  // Oversized complete line closes the peer cleanly before JSON.parse.
  const input2 = Object.assign(new EventEmitter(), { setEncoding() {} });
  const output2 = Object.assign(new EventEmitter(), { write(_frame, cb) { cb?.(); } });
  const peer2 = new JsonRpcPeer({ input: input2, output: output2, maxLineBytes: 32 });
  const pending2 = peer2.request('brain.info', {}, { timeoutMs: 10_000 });
  input2.emit('data', `${'x'.repeat(64)}\n`);
  await assert.rejects(pending2, (error) => error.code === ERRORS.parse);
  assert.equal(peer2.closed, true);

  // Synchronous write throw closes peer and clears pending request immediately.
  const input3 = Object.assign(new EventEmitter(), { setEncoding() {} });
  const output3 = Object.assign(new EventEmitter(), { write() { throw new Error('broken pipe'); } });
  const peer3 = new JsonRpcPeer({ input: input3, output: output3 });
  await assert.rejects(peer3.request('brain.info', {}, { timeoutMs: 10_000 }), (error) => error.code === ERRORS.closed);
  assert.equal(peer3.closed, true);
});

test('provision surfaces corrupt marker JSON with provision_corrupt and owner-lock release is idempotent', async () => {
  const root = tempRoot('lb-provision-corrupt-');
  const { paths, fakeBin } = fakeGbrain(root);
  try {
    writeFileSync(paths.provisionedMarker, '{corrupt');
    await assert.rejects(
      provision({ binary: fakeBin, paths, tag: 'v0.60.843.0' }),
      (error) => error.code === 'provision_corrupt',
    );
    const lock = acquireOwnerLock(paths.lockFile);
    lock.release();
    // Second release after file is already gone must be a safe no-op.
    assert.doesNotThrow(() => lock.release());
  } finally {
    removeRoot(root);
  }
});

test('LocalBrain signals onFatalError when crash restarts are exhausted and stop() cancels pending restart timers', async () => {
  const root = tempRoot('lb-fatal-restart-');
  const { fakeBin } = fakeGbrain(root);
  let fatal = null;
  let clock = 1_000_000;
  const brain = new LocalBrain({
    root,
    binary: fakeBin,
    tag: 'v0.60.843.0',
    now: () => clock,
    onFatalError: (error) => { fatal = error; },
  });
  try {
    await brain.start();
    for (let i = 0; i < 4; i += 1) {
      const pid = brain.info().gbrain.pid;
      if (pid) process.kill(pid, 'SIGKILL');
      if (i < 3) {
        assert.ok(await waitFor(() => brain.status === 'ready' && brain.info().gbrain.pid !== pid, { timeoutMs: 8_000 }));
      } else {
        assert.ok(await waitFor(() => brain.status === 'error' && fatal !== null, { timeoutMs: 5_000 }));
      }
      clock += 100;
    }
    assert.equal(fatal.code, 'engine_restart_exhausted');
  } finally {
    await brain.stop();
    removeRoot(root);
  }
});
