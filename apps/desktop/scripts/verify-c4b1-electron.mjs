#!/usr/bin/env node
/**
 * Real-Electron C4B-1 verification runner (§7.2).
 *
 * Bundles the actual product preloads (`matrix-ui-preload.js`, `matrix-sdk-preload.js`,
 * `matrix-security-sheet-preload.js`), actual `matrix-sdk.js` (with Rust Crypto WASM),
 * actual `matrix-security-sheet.html/js`, and a minimal proof UI page executing the real
 * `subscribeMatrixSnapshots`, `loadTimelineHistoryPage`, and `createMatrixSnapshotStore`
 * inside packaged Electron 44.12.2 with a disposable profile and loopback synthetic server.
 */
import { createHash } from 'node:crypto'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { spawn } from 'node:child_process'

import { build } from 'esbuild'

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(path.join(desktop, 'package.json'))

const EXPECTED_CHECKS = Object.freeze([
  'fresh:partial_transfer_timeout_single_activation',
  'fresh:bucket1_direct_transport_and_zero_main_relay',
  'fresh:bucket2_negative_denial_sentinel_scan_and_security_sheet',
  'fresh:bucket4_authority_spoof_cache_eviction_and_bot_evidence',
  'fresh:lost_ack_sdk_destroyed_before_signout',
  'fresh:bucket3_crash_recovery_account_switch_and_signout_barrier',
  'upgraded:partial_transfer_timeout_single_activation',
  'upgraded:bucket1_direct_transport_and_zero_main_relay',
  'upgraded:bucket2_negative_denial_sentinel_scan_and_security_sheet',
  'upgraded:bucket4_authority_spoof_cache_eviction_and_bot_evidence',
  'upgraded:megolm_decrypted_after_crash',
  'upgraded:lost_ack_sdk_destroyed_before_signout',
  'upgraded:bucket3_crash_recovery_account_switch_and_signout_barrier'
])

function privateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  return dir
}

async function buildProofAssets(output) {
  const assets = privateDir(path.join(output, 'assets'))

  await build({
    entryPoints: [path.join(desktop, 'scripts', 'c4b1-electron-proof-bootstrap.ts')],
    outfile: path.join(output, 'main.mjs'),
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node22',
    external: ['electron'],
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    logLevel: 'silent'
  })

  for (const name of ['ui-preload', 'sdk-preload', 'security-sheet-preload']) {
    await build({
      entryPoints: [path.join(desktop, 'electron', 'matrix', `${name}.ts`)],
      outfile: path.join(assets, `matrix-${name}.js`),
      bundle: true,
      format: 'cjs',
      platform: 'node',
      target: 'node22',
      external: ['electron'],
      logLevel: 'silent'
    })
  }

  await build({
    entryPoints: [path.join(desktop, 'src', 'matrix', 'sdk-entry.ts')],
    outfile: path.join(assets, 'matrix-sdk.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'chrome140',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent'
  })

  await build({
    entryPoints: [path.join(desktop, 'src', 'matrix', 'security-sheet-entry.ts')],
    outfile: path.join(assets, 'matrix-security-sheet.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'chrome140',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent'
  })

  // Seed a previous-install Rust store on the SDK origin before the product entry opens it.
  await build({
    stdin: {
      resolveDir: desktop,
      contents: `
        import { initAsync, StoreHandle, OlmMachine, RoomId, UserId, DeviceId, EncryptionSettings } from '@matrix-org/matrix-sdk-crypto-wasm'
        window.seed = async (identity, key, room, body) => {
          await initAsync()
          const store = await StoreHandle.openWithKey('crypto-' + identity.deviceId, Uint8Array.from(atob(key), c => c.charCodeAt(0)))
          const machine = await OlmMachine.initFromStore(new UserId(identity.userId), new DeviceId(identity.deviceId), store)
          store.free()
          try {
            await machine.shareRoomKey(new RoomId(room), [], new EncryptionSettings())
            return await machine.encryptRoomEvent(new RoomId(room), 'm.room.message', JSON.stringify({ msgtype: 'm.text', body }))
          } finally {
            machine.close()
          }
        }`
    },
    outfile: path.join(assets, 'seed.js'),
    bundle: true, format: 'esm', platform: 'browser', target: 'chrome140'
  })
  writeFileSync(path.join(assets, 'seed.html'), '<script type="module" src="./seed.js"></script>')

  // Minimal real UI entry running the actual `subscribeMatrixSnapshots`, `createMatrixSnapshotStore`,
  // and `loadTimelineHistoryPage` inside the real sandboxed `atum-matrix://ui/matrix.html` window.
  const uiEntrySource = `
    import { subscribeMatrixSnapshots } from '${path.join(desktop, 'src/matrix/snapshot-subscription.ts').replaceAll('\\', '/')}';
    import { createMatrixSnapshotStore } from '${path.join(desktop, 'src/matrix/snapshot-atoms.ts').replaceAll('\\', '/')}';
    import { loadTimelineHistoryPage } from '${path.join(desktop, 'src/matrix/timeline-history.ts').replaceAll('\\', '/')}';

    // Observe the same endpoint an untrusted script in the UI document can see.
    window.addEventListener('message', event => {
      if (event.source !== window || event.origin !== location.origin || event.data?.role !== 'ui' ||
          !event.ports[0] || !event.isTrusted) return;
      window.__direct = { port: event.ports[0], generation: event.data.generation };
      event.ports[0].addEventListener('message', frame => {
        if (window.__dropNext && frame.data?.update?.kind === 'delta') {
          frame.stopImmediatePropagation();
          window.__dropNext = false;
        }
      });
    });
    const store = createMatrixSnapshotStore();
    window.__proofLastSnapshot = null;
    window.__proofAllSnapshots = [];
    subscribeMatrixSnapshots(window.atumMatrix, next => {
      const stabilized = store.publish(next);
      window.__proofLastSnapshot = stabilized;
      window.__proofAllSnapshots.push(stabilized);
      if (window.__proofAllSnapshots.length > 20) window.__proofAllSnapshots.shift();
    });

    window.__proofPaginate = async roomId => {
      try {
        const page = await loadTimelineHistoryPage(roomId);
        return { ok: true, page };
      } catch (error) {
        return { ok: false, code: error instanceof Error ? error.message : 'failed' };
      }
    };

    window.__proofInvokeRawUi = async payload => {
      try {
        if (payload.kind === 'command') {
          await window.atumMatrix.command(payload.command);
          return 'allowed';
        }
        if (payload.kind === 'signOut') {
          await window.atumMatrix.signOut();
          return 'allowed';
        }
        if (payload.kind === 'recoveryReveal' || payload.kind === 'recoveryWritten') {
          if (window.atumMatrix.recoveryKey) {
            await window.atumMatrix.recoveryKey.reveal();
            return 'allowed';
          }
          return 'denied';
        }
        if (payload.kind === 'approvalAccept' || payload.kind === 'approvalPick') {
          if (window.atumMatrix.approval) {
            await window.atumMatrix.approval.accept();
            return 'allowed';
          }
          return 'denied';
        }
        return 'denied';
      } catch {
        return 'denied';
      }
    };
  `
  const uiEntryFile = path.join(output, 'proof-ui-entry.ts')
  writeFileSync(uiEntryFile, uiEntrySource, 'utf8')

  await build({
    entryPoints: [uiEntryFile],
    outfile: path.join(assets, 'matrix-ui-proof.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'chrome140',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent'
  })

  writeFileSync(
    path.join(assets, 'matrix.html'),
    '<!doctype html><html><head><meta charset="UTF-8"><title>Atum UI Proof</title></head><body><div id="root"></div><script type="module" src="./matrix-ui-proof.js"></script></body></html>',
    'utf8'
  )
  copyFileSync(path.join(desktop, 'matrix-sdk.html'), path.join(assets, 'matrix-sdk.html'))
  copyFileSync(path.join(desktop, 'matrix-security-sheet.html'), path.join(assets, 'matrix-security-sheet.html'))
  mkdirSync(path.join(assets, 'pkg'), { recursive: true, mode: 0o700 })
  const wasm = path.join(
    path.dirname(require.resolve('@matrix-org/matrix-sdk-crypto-wasm')),
    'pkg',
    'matrix_sdk_crypto_wasm_bg.wasm'
  )
  copyFileSync(wasm, path.join(assets, 'pkg', 'matrix_sdk_crypto_wasm_bg.wasm'))

  return assets
}

async function run() {
  const output = mkdtempSync(path.join(os.tmpdir(), 'atum-c4b1-electron-proof-'))
  chmodSync(output, 0o700)
  let child
  let stopTimer

  try {
    const assets = await buildProofAssets(output)
    const binary = require('electron')

    if (typeof binary !== 'string' || !binary) {
      throw new Error('electron_binary_missing')
    }

    child = spawn(binary, [path.join(output, 'main.mjs'), `--workspace=${output}`, `--assets=${assets}`], {
      cwd: desktop,
      env: {
        PATH: process.env.PATH ?? '',
        HOME: privateDir(path.join(output, 'home')),
        TMPDIR: privateDir(path.join(output, 'tmp')),
        LANG: 'C',
        LC_ALL: 'C'
      },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc']
    })

    child.stderr?.resume()
    let result
    let childError
    let lastStage = 'init'
    let postMessageKillTimer

    child.on('message', msg => {
      if (!msg || typeof msg !== 'object') return
      if (msg.type === 'c4b1-electron-proof-stage' && typeof msg.stage === 'string') {
        lastStage = msg.stage
        if (process.env.C4B1_DEBUG === '1') console.error('[stage]', msg.stage)
      }
      if (msg.type === 'c4b1-electron-proof') {
        result = msg
        postMessageKillTimer = setTimeout(() => {
          if (child && child.exitCode === null) child.kill('SIGKILL')
        }, 10_000)
        postMessageKillTimer.unref()
      }
      if (msg.type === 'c4b1-electron-proof-failed') {
        childError = msg.code
        postMessageKillTimer = setTimeout(() => {
          if (child && child.exitCode === null) child.kill('SIGKILL')
        }, 10_000)
        postMessageKillTimer.unref()
      }
    })

    const exited = once(child, 'exit').catch(() => [undefined])
    const spawnErr = once(child, 'error').then(() => [undefined])
    stopTimer = setTimeout(() => {
      child?.kill('SIGTERM')
      setTimeout(() => child?.kill('SIGKILL'), 3_000).unref()
    }, 60_000)

    const [exitCode, signal] = await Promise.race([exited, spawnErr])
    clearTimeout(stopTimer)
    clearTimeout(postMessageKillTimer)
    stopTimer = undefined

    if (childError || !result || exitCode !== 0) {
      throw new Error(childError || `electron_proof_exit_${exitCode}_${signal}_at_${lastStage}`)
    }

    const checks = Array.isArray(result.checks) ? result.checks : []

    if (result.counters?.priorDecrypted !== 1 || result.counters?.gapsRecovered !== 2 ||
        result.counters?.directDenials !== 30 || result.counters?.profilesVerified !== 2 ||
        result.counters?.sentinelLeaks !== 0 || result.counters?.mainHumanTimelineArraysRelayed !== 0) {
      throw new Error('electron_proof_counters')
    }

    if (checks.join('\n') !== EXPECTED_CHECKS.join('\n')) {
      throw new Error(`unexpected_checks:${checks.join(',')}`)
    }

    const artifacts = Object.fromEntries(
      [
        ['seed', path.join(assets, 'seed.js')],
        ['uiEntry', path.join(assets, 'matrix-ui-proof.js')],
        ['uiPreload', path.join(assets, 'matrix-ui-preload.js')],
        ['sdkPreload', path.join(assets, 'matrix-sdk-preload.js')],
        ['securitySheetPreload', path.join(assets, 'matrix-security-sheet-preload.js')],
        ['sdkEntry', path.join(assets, 'matrix-sdk.js')],
        ['securitySheetEntry', path.join(assets, 'matrix-security-sheet.js')],
        ['cryptoWasm', path.join(assets, 'pkg', 'matrix_sdk_crypto_wasm_bg.wasm')]
      ].map(([name, file]) => [name, createHash('sha256').update(readFileSync(file)).digest('hex')])
    )

    console.log(
      JSON.stringify(
        {
          kind: 'c4b1-electron-proof/v1',
          electronVersion: require('electron/package.json').version,
          exitCode: 0,
          checks,
          counters: result.counters,
          artifacts
        },
        null,
        2
      )
    )
  } finally {
    clearTimeout(stopTimer)

    if (child && child.exitCode === null) {
      child.kill('SIGTERM')
      await Promise.race([once(child, 'exit').catch(() => {}), new Promise(resolve => setTimeout(resolve, 3_000))])

      if (child.exitCode === null) {
        child.kill('SIGKILL')
      }
    }

    rmSync(output, { recursive: true, force: true, maxRetries: 3 })
  }
}

run().catch(error => {
  console.error(JSON.stringify({ kind: 'c4b1-electron-proof-failed', error: error instanceof Error ? error.message : String(error) }))
  process.exitCode = 1
})
