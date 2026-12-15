/** Enforce the public client closure AND Phase 1/2 Space/Work isolation (personal-work <-> company-work). */
import {execFileSync} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const privateRoots = ['cloud-controller', 'cloud-sandbox'].map(name => path.join(root, 'packages', name))
const privatePath = file => privateRoots.some(dir => file === dir || file.startsWith(dir + path.sep))
const forbidden = value => /(?:^|[/\\])packages[/\\]cloud-(?:controller|sandbox)(?:[/\\]|$)/u.test(value) || /^@atum\/cloud-(?:controller|sandbox)(?:\/|$)/u.test(value)

// REQ-SPACE-WORK-SPLIT-01 Phase 1 + Phase 2 isolation zones (normalized POSIX repo-relative paths):
const toPosixRel = file => path.relative(root, file).split(path.sep).join('/')

const isPersonalWorkFile = rel =>
  rel.startsWith('apps/desktop/src/app/work/') ||
  rel.startsWith('apps/desktop/electron/work/phone/') ||
  rel === 'apps/desktop/shared/matrix-work-phone.ts'

const isPersonalProxyFile = rel =>
  rel === 'apps/desktop/electron/matrix/managed-model.ts'

// Personal Work renderer screens, stores and wire types (Phase 2 D1-pane): the Company Work pane and copy
// never read them, and they never read Company Work. Wider than isPersonalWorkFile, which also binds Team Space.
const isPersonalWorkSurfaceFile = rel =>
  isPersonalWorkFile(rel) ||
  /^apps\/desktop\/src\/matrix\/(?:work-[^/]+|workbench[^/]*)$/u.test(rel) ||
  /^apps\/desktop\/src\/store\/workbench-[^/]+$/u.test(rel) ||
  /^apps\/desktop\/shared\/(?:matrix-work[^/]*|work-[^/]+)$/u.test(rel)

const isCompanyWorkFile = rel =>
  rel.startsWith('apps/desktop/src/matrix/company-work/') ||
  rel === 'apps/desktop/src/matrix/company-work-copy.ts' ||
  rel === 'apps/desktop/src/matrix/company-work.tsx' ||
  rel.startsWith('apps/desktop/electron/work/company/') ||
  rel.startsWith('apps/desktop/shared/company-work/')

const isTeamSpaceUiFile = rel =>
  rel === 'apps/desktop/src/matrix/team-space-sidebar.tsx' ||
  rel === 'apps/desktop/src/matrix/company-workspace.tsx' ||
  rel.startsWith('apps/desktop/src/matrix/company-workspace/') ||
  rel.startsWith('apps/desktop/src/matrix/team-space/')

function checkSpaceWorkIsolation(importerRel, targetRel) {
  // Ignore self-tests checking isolation or shared test fixtures outside production modules.
  const importerIsTest = /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(importerRel)
  if (importerIsTest) return null

  if (isPersonalWorkFile(importerRel) || isPersonalProxyFile(importerRel)) {
    if (isCompanyWorkFile(targetRel) || isTeamSpaceUiFile(targetRel)) {
      return `personal-work -> company-work isolation violation: ${importerRel} imports ${targetRel}`
    }
  }

  if (isPersonalWorkSurfaceFile(importerRel) && isCompanyWorkFile(targetRel)) {
    return `personal-work -> company-work isolation violation: ${importerRel} imports ${targetRel}`
  }

  if (isCompanyWorkFile(importerRel)) {
    if (isPersonalWorkSurfaceFile(targetRel) || isPersonalProxyFile(targetRel)) {
      return `company-work -> personal-work isolation violation: ${importerRel} imports ${targetRel}`
    }
  }

  if (isTeamSpaceUiFile(importerRel)) {
    if (isPersonalWorkFile(targetRel)) {
      return `team-space -> personal-work isolation violation: ${importerRel} imports ${targetRel}`
    }
  }

  return null
}

// Resolve workspace aliases locally, without following shared dependency links into
// another checkout. Scan each used package's tests and fixture reads as well.
const workspaceRoots = ['apps', 'packages'].flatMap(parent => fs.readdirSync(path.join(root, parent)).flatMap(name => {
  const directory = path.join(root, parent, name)
  const manifest = path.join(directory, 'package.json')
  return fs.existsSync(manifest) ? [{directory, name: JSON.parse(fs.readFileSync(manifest, 'utf8')).name}] : []
}))
const pending = ['apps/desktop', 'apps/shared'].map(dir => path.join(root, dir))
const enqueue = file => {
  const workspace = workspaceRoots.find(item => file === item.directory || file.startsWith(item.directory + path.sep))
  pending.push(workspace?.directory ?? file)
}

const visited = new Set()
const failures = []
const options = {
  moduleResolution: ts.ModuleResolutionKind.Bundler, allowJs: true, resolveJsonModule: true,
  paths: {'@/*': [path.join(root, 'apps/desktop/src/*')]}
}
while (pending.length) {
  const file = path.resolve(pending.pop())
  if (visited.has(file)) continue
  visited.add(file)
  if (privatePath(file)) { failures.push(path.relative(root, file)); continue }
  if (!fs.existsSync(file)) continue
  if (fs.statSync(file).isDirectory()) {
    for (const entry of fs.readdirSync(file)) {
      if (!['node_modules', '.git', 'build', 'dist', 'release', 'web_dist'].includes(entry)) pending.push(path.join(file, entry))
    }
    continue
  }
  if (!/\.(?:[cm]?[jt]sx?|json)$/u.test(file)) continue
  const importerRel = toPosixRel(file)
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const visit = node => {
    if (ts.isStringLiteralLike(node)) {
      const value = node.text
      if (forbidden(value) || value.startsWith('.') && privatePath(path.resolve(path.dirname(file), value))) {
        failures.push(`${importerRel}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${value}`)
      }
      if (value.startsWith('.') && value.includes('packages/')) enqueue(path.resolve(path.dirname(file), value.split('*')[0]))
      // Follow resolved workspace imports, including package aliases and transitive dependencies.
      if (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent) ||
          ts.isLiteralTypeNode(node.parent) && ts.isImportTypeNode(node.parent.parent) ||
          ts.isCallExpression(node.parent) && (node.parent.expression.kind === ts.SyntaxKind.ImportKeyword || node.parent.expression.getText(source) === 'require')) {
        const workspace = workspaceRoots.find(item => value === item.name || value.startsWith(item.name + '/'))
        if (workspace) enqueue(workspace.directory)
        const resolved = ts.resolveModuleName(value, file, options, ts.sys).resolvedModule?.resolvedFileName
        if (resolved?.startsWith(root) && !resolved.includes('/node_modules/')) {
          const violation = checkSpaceWorkIsolation(importerRel, toPosixRel(resolved))
          if (violation) {
            failures.push(`${importerRel}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${violation}`)
          }
          enqueue(resolved)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}
if (failures.length) {
  console.error('Client boundary violation:\n' + failures.join('\n'))
  process.exit(1)
}
console.log('Client boundary passed: desktop/shared and client package import closure contain no private server references and enforce Space/Work personal-vs-company isolation.')

// Compile with a virtual filesystem that makes private packages unreadable/nonexistent.
// No worktree directories are renamed or removed; no build artifacts are emitted.
if (process.argv.includes('--typecheck-without-controller')) {
  for (const config of ['tsconfig.json', 'tsconfig.electron.json']) {
    execFileSync(process.execPath, [fileURLToPath(new URL('./typecheck-client-boundary.mjs', import.meta.url)), config], {stdio: 'inherit'})
  }
}
