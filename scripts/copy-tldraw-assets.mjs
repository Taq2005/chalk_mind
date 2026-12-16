// Copies tldraw's fonts, icons and translations into public/tldraw-assets so the app serves
// them itself (no CDN, and no bundler "?url" imports, which break on Windows with Vite 8).
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'node_modules', '@tldraw', 'assets')
const to = join(root, 'public', 'tldraw-assets')

if (!existsSync(from)) {
  console.warn('[chalkmind] @tldraw/assets is not installed yet; skipping asset copy.')
  process.exit(0)
}

rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
for (const dir of ['fonts', 'icons', 'translations', 'embed-icons']) {
  cpSync(join(from, dir), join(to, dir), { recursive: true })
}
console.log('[chalkmind] copied tldraw assets to public/tldraw-assets')

// MathLive (the equation editor) also loads its fonts at runtime; serve them ourselves too.
const mlFrom = join(root, 'node_modules', 'mathlive', 'fonts')
const mlTo = join(root, 'public', 'mathlive-fonts')
if (existsSync(mlFrom)) {
  rmSync(mlTo, { recursive: true, force: true })
  mkdirSync(mlTo, { recursive: true })
  cpSync(mlFrom, mlTo, { recursive: true })
  console.log('[chalkmind] copied MathLive fonts to public/mathlive-fonts')
} else {
  console.warn('[chalkmind] mathlive is not installed yet; skipping its font copy.')
}
