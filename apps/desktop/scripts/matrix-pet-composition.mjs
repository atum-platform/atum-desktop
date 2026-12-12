import path from 'node:path'

// The pet overlay renderer is a security boundary: only presentation enters it. That is the pet
// itself, its chat box, and the presentation pieces the box shares with the main chat: the composer
// surface, the message clock and the app's icons. None of them reads an account, a room or the network.
const ALLOWED =
  /^(?:matrix-pet\.html$|src\/styles\.css$|src\/matrix\/pet\/(?:overlay-root\.(?:tsx|css)|overlay-copy\.ts|hit-box\.ts|chat-box\.tsx|pet-face\.tsx)$|src\/matrix\/(?:pet-copy|message-time)\.ts$|src\/components\/(?:ui|pet)\/|src\/components\/chat\/composer-dock\.ts$|src\/app\/chat\/composer\/composer-surface\.tsx$|src\/lib\/(?:utils\.ts|icons\.ts|phosphor-icon\.tsx)$|src\/i18n(?:[./]|$)|shared\/pet(?:\.ts$|-engine\/)|shared\/pet-chat\/atum-pet-chat\.ts$|shared\/matrix-pet-overlay\.ts$|@atum\/kit\/(?:src\/icon\.tsx|src\/composer\/(?:cn\.ts|composer-footer\.tsx)|dist\/phosphor-icons\.json|pet\/(?:pet\.ts|hit-box\.ts|pet-face\.tsx|pet-sprite-canvas\.tsx|sprite-key\.ts|rest\.ts|surface-model\.ts|dom-world\.ts|menu\.tsx|popover\.tsx|stage\.tsx|engine\/[a-z-]+\.ts))$)/u
/** The Atum Kit workspace package lives beside the app, wherever the install links it from. Only
 * its icon, its portable pet presentation modules and the composer footer row may enter the overlay;
 * they are recorded under the package name. The composer surface the pet chat box shares renders the
 * kit's footer row (`src/composer/composer-footer.tsx`) and its class merger (`src/composer/cn.ts`,
 * clsx + tailwind-merge): React markup and class strings, with no Electron, Matrix, network, storage
 * or account access. The surface imports the footer's own file, not the `src/composer` barrel, so the
 * rest of the composer module (the model chip and its controls) stays out of the pet. */
const KIT_MODULE =
  /\/packages\/atum-kit\/(src\/icon\.tsx|src\/composer\/(?:cn\.ts|composer-footer\.tsx)|dist\/phosphor-icons\.json|pet\/(?:pet\.ts|hit-box\.ts|pet-face\.tsx|pet-sprite-canvas\.tsx|sprite-key\.ts|rest\.ts|surface-model\.ts|dom-world\.ts|menu\.tsx|popover\.tsx|stage\.tsx|engine\/[a-z-]+\.ts))$/u
const FORBIDDEN_PACKAGE =
  /(?:^|[/@])(?:electron|matrix-js-sdk|matrix-sdk-crypto-wasm|sandbox-runtime)(?:[/@]|$)|json-rpc-gateway/iu

export function assertMatrixPetPresentationPaths(modules) {
  if (!Array.isArray(modules) || modules.some(file => typeof file !== 'string' || !ALLOWED.test(file))) {
    throw new Error('matrix_pet_composition_denied:manifest')
  }
}

/** Evidence comes from the built graph; import aliases cannot bypass the boundary. */
export function matrixPetRendererModules(ids, root) {
  const local = []
  for (const raw of ids) {
    const id = raw.split('?')[0].replaceAll('\\', '/')
    if (FORBIDDEN_PACKAGE.test(id)) {
      throw new Error(`matrix_pet_composition_denied:${id}`)
    }
    if (id.startsWith('\0') || id.includes('/node_modules/')) {
      continue
    }
    const kit = KIT_MODULE.exec(id)
    if (kit) {
      local.push(`@atum/kit/${kit[1]}`)
      continue
    }
    if (!id.startsWith(`${root.replaceAll('\\', '/')}/`)) {
      throw new Error(`matrix_pet_composition_denied:${id}`)
    }
    const relative = path.relative(root, id).replaceAll('\\', '/')
    if (relative.startsWith('node_modules/')) {
      continue
    }
    if (!ALLOWED.test(relative)) {
      throw new Error(`matrix_pet_composition_denied:${relative}`)
    }
    local.push(relative)
  }
  return [...new Set(local)].sort()
}

export function matrixPetCompositionEvidence(root) {
  return {
    name: 'matrix-pet-composition-evidence',
    generateBundle(_options, output) {
      const ids = Object.values(output)
        .filter(file => file.type === 'chunk')
        .flatMap(file => Object.keys(file.modules))
      const modules = matrixPetRendererModules(ids, root)
      this.emitFile({ type: 'asset', fileName: 'matrix-pet-modules.json', source: JSON.stringify(modules, null, 2) })
    }
  }
}
