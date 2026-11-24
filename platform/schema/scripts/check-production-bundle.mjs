import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The development-only marker must not reach a production bundle of the playground.
const assets = fileURLToPath(new URL('../playground/dist/assets', import.meta.url))
const files = readdirSync(assets).filter((name) => name.endsWith('.js'))
const source = files.map((name) => readFileSync(join(assets, name), 'utf8')).join('\n')
if (source.includes('data-lmtq-alt')) {
  console.error('The playground production bundle contains data-lmtq-alt')
  process.exit(1)
}
console.log(`production bundle (${files.length} js file(s)) has no data-lmtq-alt`)
