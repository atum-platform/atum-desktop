import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  createReadStream,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { lstat, mkdir, open, readdir, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'

import { parsePetBundle } from '../../shared/atum-account-pets'
import type { AtumSkillBundle } from '../../shared/atum-agent-content'
import { MATRIX_BUNDLED_PETS } from '../../shared/matrix-pet'
import { hasValidPetPresentationMetadata, type PetInfo } from '../../shared/pet'

import type { MatrixHermesRuntimeConfig } from './hermes-runtime'

const SHA256_HEX = /^[a-f0-9]{64}$/u
const ALLOWED_PET_FILES = new Set(['pet.json', 'spec.json', 'spritesheet.webp', 'spritesheet.png'])
const RECEIPT_FILE = '.matrix-pet-receipt.json'

/** Both the checked-out and packaged Hermes trees ship these same assets.
 * Read them in place: never install over a personal pet with the same slug. */
export function matrixBundledPetsRoot(runtime: Pick<MatrixHermesRuntimeConfig, 'source'>): string {
  return path.join(runtime.source, 'apps', 'desktop', 'assets', 'pets')
}

export function readMatrixBundledPet(
  runtime: MatrixHermesRuntimeConfig,
  slug: string,
  scale: number
): Promise<PetInfo> {
  if (
    !MATRIX_BUNDLED_PETS.includes(slug as (typeof MATRIX_BUNDLED_PETS)[number]) ||
    !Number.isFinite(scale) ||
    scale < 0.1 ||
    scale > 3
  ) {
    return Promise.reject(new Error('matrix_pet_asset_unavailable'))
  }

  return readSprite(runtime, matrixBundledPetsRoot(runtime), slug, scale, false)
}

/**
 * The house dogs' sprites are fixed files inside one runtime, so each slug and size
 * is decoded once (one Python process) and served from memory after that. Failures
 * are dropped so the next read tries again; only the most recent `limit` stay.
 */
export function cachedBundledPetReader(
  read: (runtime: MatrixHermesRuntimeConfig, slug: string, scale: number) => Promise<PetInfo>,
  limit = 8
): (runtime: MatrixHermesRuntimeConfig, slug: string, scale: number) => Promise<PetInfo> {
  const kept = new Map<string, Promise<PetInfo>>()

  return (runtime, slug, scale) => {
    const key = JSON.stringify([runtime.source, runtime.python, slug, scale])
    let sprite = kept.get(key)

    if (sprite) {
      // Most recently used goes to the back of the line.
      kept.delete(key)
    } else {
      sprite = read(runtime, slug, scale)
      sprite.catch(() => {
        if (kept.get(key) === sprite) {
          kept.delete(key)
        }
      })
    }

    kept.set(key, sprite)

    for (const oldest of kept.keys()) {
      if (kept.size <= limit) {
        break
      }

      kept.delete(oldest)
    }

    return sprite
  }
}

function writeExclusiveFsyncSync(target: string, data: Uint8Array | string): void {
  const descriptor = openSync(target, 'wx', 0o600)

  try {
    writeFileSync(descriptor, data)
    fsyncSync(descriptor)
  } finally {
    closeSync(descriptor)
  }
}

async function writeExclusiveFsyncAsync(target: string, data: Uint8Array | string): Promise<void> {
  const handle = await open(target, 'wx', 0o600)

  try {
    await handle.writeFile(data)
    await handle.sync()
  } finally {
    await handle.close()
  }
}

interface ParsedPetReceipt {
  bytes: number
  files: Array<{ path: string; bytes: number; sha256: string }>
  expectedEntries: string[]
}

function parsePetReceipt(raw: string, expectedSha256: string, expectedPetId?: string): ParsedPetReceipt | null {
  try {
    const receipt = JSON.parse(raw) as {
      version?: unknown
      sha256?: unknown
      petId?: unknown
      bytes?: unknown
      files?: unknown
    }
    const receiptBytes = receipt.bytes

    if (
      receipt.version !== 1 ||
      receipt.sha256 !== expectedSha256 ||
      !validPetId(receipt.petId) ||
      (expectedPetId !== undefined && receipt.petId !== expectedPetId) ||
      !Number.isSafeInteger(receiptBytes) ||
      typeof receiptBytes !== 'number' ||
      receiptBytes < 1 ||
      !Array.isArray(receipt.files) ||
      receipt.files.length < 2 ||
      receipt.files.length > 3
    ) {
      return null
    }

    const files = receipt.files.map(value => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('invalid_receipt')
      }

      const file = value as { path?: unknown; bytes?: unknown; sha256?: unknown }
      const fileBytes = file.bytes

      if (
        typeof file.path !== 'string' ||
        !ALLOWED_PET_FILES.has(file.path) ||
        !Number.isSafeInteger(fileBytes) ||
        typeof fileBytes !== 'number' ||
        fileBytes < 1 ||
        typeof file.sha256 !== 'string' ||
        !SHA256_HEX.test(file.sha256)
      ) {
        throw new Error('invalid_receipt')
      }

      return { path: file.path, bytes: fileBytes, sha256: file.sha256 }
    })

    const paths = files.map(file => file.path)

    if (
      new Set(paths).size !== paths.length ||
      !paths.includes('pet.json') ||
      paths.filter(file => file === 'spritesheet.webp' || file === 'spritesheet.png').length !== 1 ||
      paths.some(file => !ALLOWED_PET_FILES.has(file))
    ) {
      return null
    }

    return { bytes: receiptBytes, files, expectedEntries: [...paths, RECEIPT_FILE].sort() }
  } catch {
    return null
  }
}

function decodePetBundleFiles(
  bundleInput: AtumSkillBundle,
  petId: string
): { sha256: string; files: Array<{ path: string; bytes: Buffer }>; receipt: string } {
  const bundle = parsePetBundle(bundleInput)

  if (!validPetId(petId)) {
    throw new Error('matrix_pet_asset_unavailable')
  }

  const decodedFiles = bundle.files.map(file => {
    if (!ALLOWED_PET_FILES.has(file.path)) {
      throw new Error('matrix_pet_asset_unavailable')
    }

    const bytes = Buffer.from(file.content_base64, 'base64')

    if (!bytes.length || bytes.toString('base64').replace(/=+$/u, '') !== file.content_base64.replace(/=+$/u, '')) {
      throw new Error('matrix_pet_asset_unavailable')
    }

    return { path: file.path, bytes }
  })

  if (canonicalBundleDigest(decodedFiles) !== bundle.sha256) {
    throw new Error('matrix_pet_asset_unavailable')
  }

  // The record's sha256 is a server-verified canonical bundle digest. Keep
  // a local receipt too, so a corrupted cache is never silently trusted.
  const receipt = JSON.stringify({
    version: 1,
    sha256: bundle.sha256,
    petId,
    bytes: decodedFiles.reduce((total, file) => total + file.bytes.length, 0),
    files: decodedFiles
      .map(file => ({
        path: file.path,
        bytes: file.bytes.length,
        sha256: createHash('sha256').update(file.bytes).digest('hex')
      }))
      .sort((left, right) => left.path.localeCompare(right.path))
  })

  return { sha256: bundle.sha256, files: decodedFiles, receipt }
}

function streamFileDigestAndBundle(
  target: string,
  canonical: ReturnType<typeof createHash>
): Promise<{ bytes: number; sha256: string }> {
  return new Promise((resolve, reject) => {
    const fileHash = createHash('sha256')
    let bytes = 0
    const stream = createReadStream(target)

    stream.on('data', (chunk: string | Buffer) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      bytes += buf.length
      fileHash.update(buf)
      canonical.update(buf)
    })
    stream.on('error', reject)
    stream.on('end', () => resolve({ bytes, sha256: fileHash.digest('hex') }))
  })
}

/** A private, content-addressed materialisation of an account pet.  Main writes
 * it atomically and the renderer receives only the decoded sprite. */
export class MatrixPersonalPetCache {
  constructor(private readonly root: string) {}

  private directory(accountKey: string, sha256: string): string {
    if (!SHA256_HEX.test(accountKey) || !SHA256_HEX.test(sha256)) {
      throw new Error('matrix_pet_asset_unavailable')
    }

    return path.join(this.root, accountKey, sha256)
  }

  /** Returns a cache entry only after checking the atomic receipt and every
   * cached content file. `sha256` is the platform's canonical bundle identity;
   * the receipt binds each on-disk byte sequence to that identity so a local
   * directory is never trusted merely because it exists. */
  cached(accountKey: string, sha256: string): { root: string; slug: string } | null {
    const root = this.directory(accountKey, sha256)
    const slug = `pet-${sha256.slice(0, 24)}`
    const destination = path.join(root, slug)

    return this.validReceipt(destination, sha256) ? { root, slug } : null
  }

  async cachedAsync(accountKey: string, sha256: string): Promise<{ root: string; slug: string } | null> {
    const root = this.directory(accountKey, sha256)
    const slug = `pet-${sha256.slice(0, 24)}`
    const destination = path.join(root, slug)

    return (await this.validReceiptAsync(destination, sha256)) ? { root, slug } : null
  }

  /** Resolve an account's last receipt-bound personal pet for conservative
   * offline rendering. The lookup never crosses account roots and validates
   * every cached byte before returning a sprite location. */
  cachedByPetId(accountKey: string, petId: string): { root: string; slug: string; sha256: string } | null {
    if (!SHA256_HEX.test(accountKey) || !validPetId(petId)) {
      throw new Error('matrix_pet_asset_unavailable')
    }

    const accountRoot = path.join(this.root, accountKey)

    try {
      for (const entry of readdirSync(accountRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || !SHA256_HEX.test(entry.name)) {
          continue
        }

        const root = path.join(accountRoot, entry.name)
        const slug = `pet-${entry.name.slice(0, 24)}`

        if (this.validReceipt(path.join(root, slug), entry.name, petId)) {
          return { root, slug, sha256: entry.name }
        }
      }
    } catch {
      return null
    }

    return null
  }

  async cachedByPetIdAsync(
    accountKey: string,
    petId: string
  ): Promise<{ root: string; slug: string; sha256: string } | null> {
    if (!SHA256_HEX.test(accountKey) || !validPetId(petId)) {
      throw new Error('matrix_pet_asset_unavailable')
    }

    const accountRoot = path.join(this.root, accountKey)

    try {
      const entries = await readdir(accountRoot, { withFileTypes: true })

      for (const entry of entries) {
        if (!entry.isDirectory() || !SHA256_HEX.test(entry.name)) {
          continue
        }

        const root = path.join(accountRoot, entry.name)
        const slug = `pet-${entry.name.slice(0, 24)}`

        if (await this.validReceiptAsync(path.join(root, slug), entry.name, petId)) {
          return { root, slug, sha256: entry.name }
        }
      }
    } catch {
      return null
    }

    return null
  }

  materialize(accountKey: string, bundleInput: AtumSkillBundle, petId: string): { root: string; slug: string } {
    const { sha256, files, receipt } = decodePetBundleFiles(bundleInput, petId)
    const root = this.directory(accountKey, sha256)
    const slug = `pet-${sha256.slice(0, 24)}`
    const destination = path.join(root, slug)

    if (existsSync(destination)) {
      const cached = this.cached(accountKey, sha256)

      if (cached) {
        return cached
      }

      // `destination` is derived from two validated digests under the app's
      // private root. Remove only this invalid cache entry before rebuilding
      // it from freshly authorized content.
      rmSync(destination, { recursive: true, force: true })
    }

    const stage = `${destination}.${randomUUID()}.tmp`
    mkdirSync(stage, { recursive: true, mode: 0o700 })

    try {
      for (const file of files) {
        writeExclusiveFsyncSync(path.join(stage, file.path), file.bytes)
      }

      writeExclusiveFsyncSync(path.join(stage, RECEIPT_FILE), receipt)
      mkdirSync(root, { recursive: true, mode: 0o700 })

      try {
        renameSync(stage, destination)
      } catch (error) {
        if (!existsSync(destination)) {
          throw error
        }
      }
    } finally {
      rmSync(stage, { recursive: true, force: true })
    }

    const cached = this.cached(accountKey, sha256)

    if (!cached) {
      throw new Error('matrix_pet_asset_unavailable')
    }

    return cached
  }

  async materializeAsync(
    accountKey: string,
    bundleInput: AtumSkillBundle,
    petId: string
  ): Promise<{ root: string; slug: string }> {
    const { sha256, files, receipt } = decodePetBundleFiles(bundleInput, petId)
    const root = this.directory(accountKey, sha256)
    const slug = `pet-${sha256.slice(0, 24)}`
    const destination = path.join(root, slug)

    const existingStat = await lstat(destination).catch(() => null)

    if (existingStat) {
      const cached = await this.cachedAsync(accountKey, sha256)

      if (cached) {
        return cached
      }

      await rm(destination, { recursive: true, force: true })
    }

    const stage = `${destination}.${randomUUID()}.tmp`
    await mkdir(stage, { recursive: true, mode: 0o700 })

    try {
      for (const file of files) {
        await writeExclusiveFsyncAsync(path.join(stage, file.path), file.bytes)
      }

      await writeExclusiveFsyncAsync(path.join(stage, RECEIPT_FILE), receipt)
      await mkdir(root, { recursive: true, mode: 0o700 })

      try {
        await rename(stage, destination)
      } catch (error) {
        if (!(await lstat(destination).catch(() => null))) {
          throw error
        }
      }
    } finally {
      await rm(stage, { recursive: true, force: true })
    }

    const cached = await this.cachedAsync(accountKey, sha256)

    if (!cached) {
      throw new Error('matrix_pet_asset_unavailable')
    }

    return cached
  }

  /** A fresh library denial/reversal removes the old receipt binding so a
   * later offline selection cannot resurrect withdrawn authority. */
  invalidatePet(accountKey: string, petId: string): void {
    if (!SHA256_HEX.test(accountKey) || !validPetId(petId)) {
      return
    }

    const accountRoot = path.join(this.root, accountKey)

    try {
      for (const entry of readdirSync(accountRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || !SHA256_HEX.test(entry.name)) {
          continue
        }

        const root = path.join(accountRoot, entry.name)
        const destination = path.join(root, `pet-${entry.name.slice(0, 24)}`)

        if (this.validReceipt(destination, entry.name, petId)) {
          rmSync(root, { recursive: true, force: true })
        }
      }
    } catch {
      // Cache invalidation cannot turn an authoritative platform response into
      // an app lifecycle failure.
    }
  }

  async invalidatePetAsync(accountKey: string, petId: string): Promise<void> {
    if (!SHA256_HEX.test(accountKey) || !validPetId(petId)) {
      return
    }

    const accountRoot = path.join(this.root, accountKey)

    try {
      const entries = await readdir(accountRoot, { withFileTypes: true })

      for (const entry of entries) {
        if (!entry.isDirectory() || !SHA256_HEX.test(entry.name)) {
          continue
        }

        const root = path.join(accountRoot, entry.name)
        const destination = path.join(root, `pet-${entry.name.slice(0, 24)}`)

        if (await this.validReceiptAsync(destination, entry.name, petId)) {
          await rm(root, { recursive: true, force: true })
        }
      }
    } catch {
      // Cache invalidation cannot turn an authoritative platform response into
      // an app lifecycle failure.
    }
  }

  private validReceipt(destination: string, expectedSha256: string, expectedPetId?: string): boolean {
    try {
      if (!lstatSync(destination).isDirectory()) {
        return false
      }

      const receiptPath = path.join(destination, RECEIPT_FILE)

      if (!lstatSync(receiptPath).isFile()) {
        return false
      }

      const parsed = parsePetReceipt(readFileSync(receiptPath, 'utf8'), expectedSha256, expectedPetId)

      if (!parsed || JSON.stringify(readdirSync(destination).sort()) !== JSON.stringify(parsed.expectedEntries)) {
        return false
      }

      let total = 0
      const content: Array<{ path: string; bytes: Buffer }> = []

      for (const file of parsed.files) {
        const target = path.join(destination, file.path)

        if (!lstatSync(target).isFile()) {
          return false
        }

        const bytes = readFileSync(target)

        if (bytes.length !== file.bytes || createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
          return false
        }

        total += bytes.length
        content.push({ path: file.path, bytes })
      }

      return total === parsed.bytes && canonicalBundleDigest(content) === expectedSha256
    } catch {
      return false
    }
  }

  private async validReceiptAsync(destination: string, expectedSha256: string, expectedPetId?: string): Promise<boolean> {
    try {
      if (!(await lstat(destination)).isDirectory()) {
        return false
      }

      const receiptPath = path.join(destination, RECEIPT_FILE)

      if (!(await lstat(receiptPath)).isFile()) {
        return false
      }

      const parsed = parsePetReceipt(await readFile(receiptPath, 'utf8'), expectedSha256, expectedPetId)

      if (!parsed || JSON.stringify((await readdir(destination)).sort()) !== JSON.stringify(parsed.expectedEntries)) {
        return false
      }

      const sortedFiles = [...parsed.files].sort((left, right) =>
        Buffer.compare(Buffer.from(left.path), Buffer.from(right.path))
      )
      const canonical = createHash('sha256')
      let total = 0

      for (const file of sortedFiles) {
        const target = path.join(destination, file.path)

        if (!(await lstat(target)).isFile()) {
          return false
        }

        canonical.update(file.path, 'utf8')
        canonical.update('\0')
        const { bytes, sha256 } = await streamFileDigestAndBundle(target, canonical)
        canonical.update('\0')

        if (bytes !== file.bytes || sha256 !== file.sha256) {
          return false
        }

        total += bytes
      }

      return total === parsed.bytes && canonical.digest('hex') === expectedSha256
    } catch {
      return false
    }
  }
}

export async function readMatrixPersonalPet(
  runtime: MatrixHermesRuntimeConfig,
  cache: MatrixPersonalPetCache,
  accountKey: string,
  bundle: AtumSkillBundle,
  petId: string,
  scale: number
): Promise<PetInfo> {
  if (!Number.isFinite(scale) || scale < 0.1 || scale > 3) {
    throw new Error('matrix_pet_asset_unavailable')
  }

  let materialized: { root: string; slug: string }

  try {
    materialized = await cache.materializeAsync(accountKey, bundle, petId)
  } catch {
    throw new Error('matrix_pet_asset_unavailable')
  }

  return readSprite(runtime, materialized.root, materialized.slug, scale, true)
}

/** Read a prior, receipt-verified materialisation without fetching the private
 * bundle again. Callers still need a fresh platform authorization before using
 * this online; this only avoids a redundant content transfer. */
export async function readCachedMatrixPersonalPet(
  runtime: MatrixHermesRuntimeConfig,
  cache: MatrixPersonalPetCache,
  accountKey: string,
  sha256: string,
  scale: number
): Promise<PetInfo> {
  if (!Number.isFinite(scale) || scale < 0.1 || scale > 3) {
    throw new Error('matrix_pet_asset_unavailable')
  }

  let materialized: { root: string; slug: string } | null

  try {
    materialized = await cache.cachedAsync(accountKey, sha256)
  } catch {
    throw new Error('matrix_pet_asset_unavailable')
  }

  if (!materialized) {
    throw new Error('matrix_pet_asset_unavailable')
  }

  return readSprite(runtime, materialized.root, materialized.slug, scale, true)
}

export async function readCachedMatrixPersonalPetById(
  runtime: MatrixHermesRuntimeConfig,
  cache: MatrixPersonalPetCache,
  accountKey: string,
  petId: string,
  scale: number
): Promise<PetInfo> {
  if (!Number.isFinite(scale) || scale < 0.1 || scale > 3) {
    throw new Error('matrix_pet_asset_unavailable')
  }

  let materialized: { root: string; slug: string; sha256: string } | null

  try {
    materialized = await cache.cachedByPetIdAsync(accountKey, petId)
  } catch {
    throw new Error('matrix_pet_asset_unavailable')
  }

  if (!materialized) {
    throw new Error('matrix_pet_asset_unavailable')
  }

  return readSprite(runtime, materialized.root, materialized.slug, scale, true)
}

function validPetId(value: unknown): value is string {
  return (
    typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(value)
  )
}

/** Matches Hermes's canonical pet-bundle identity: UTF-8 path, NUL, raw bytes,
 * NUL for lexically sorted paths. This verifies the claimed content digest from
 * cached bytes instead of trusting receipt fields alone. */
function canonicalBundleDigest(files: ReadonlyArray<{ path: string; bytes: Uint8Array }>): string {
  const digest = createHash('sha256')

  for (const file of [...files].sort((left, right) =>
    Buffer.compare(Buffer.from(left.path), Buffer.from(right.path))
  )) {
    digest.update(file.path, 'utf8')
    digest.update('\0')
    digest.update(file.bytes)
    digest.update('\0')
  }

  return digest.digest('hex')
}

function readSprite(
  runtime: MatrixHermesRuntimeConfig,
  root: string,
  slug: string,
  scale: number,
  personal = false
): Promise<PetInfo> {
  return new Promise((resolve, reject) => {
    execFile(
      runtime.python,
      [
        '-B',
        '-m',
        'hermes_cli.atum_pet_sprite',
        '--root',
        root,
        '--slug',
        slug,
        '--scale',
        String(scale),
        ...(personal ? ['--personal'] : [])
      ],
      {
        cwd: runtime.source,
        // A cosmetic reader gets no model keys, profile/home selection or shell.
        env: { PATH: path.dirname(runtime.python), PYTHONPATH: runtime.source, PYTHONNOUSERSITE: '1' },
        timeout: 15_000,
        maxBuffer: 6 * 1024 * 1024,
        windowsHide: true
      },
      (error, stdout) => {
        try {
          if (error) {
            throw error
          }

          const value = JSON.parse(stdout) as PetInfo

          if (
            value.slug !== slug ||
            value.scale !== scale ||
            value.enabled !== true ||
            value.held ||
            !['image/png', 'image/webp'].includes(value.mime ?? '') ||
            typeof value.spritesheetBase64 !== 'string' ||
            !value.spritesheetBase64 ||
            !Number.isFinite(value.size) ||
            value.size! <= 0 ||
            value.size! > 4 ||
            value.frameW !== 192 ||
            value.frameH !== 208 ||
            !Array.isArray(value.stateRows) ||
            !hasValidPetPresentationMetadata(value)
          ) {
            throw new Error('invalid_sprite')
          }

          resolve(value)
        } catch {
          reject(new Error('matrix_pet_asset_unavailable'))
        }
      }
    )
  })
}
