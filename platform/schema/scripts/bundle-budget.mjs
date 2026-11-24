/**
 * Minified gzip budgets for the schema packages.
 * React and antd are external. The designer chunk is the code-split file on top of form and grid.
 * The independent entry ceilings are regression limits. The target sizes are printed beside them.
 * Run from the repository root: node platform/schema/scripts/bundle-budget.mjs
 */
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const schema = (path) => `${root}platform/schema/${path}`

const external = ['react', 'react-dom', 'react/jsx-runtime', 'antd']
const specTargets = { core: 60 * 1024, grid: 45 * 1024, form: 40 * 1024, designer: 150 * 1024 }
const independentCeilings = {
  'core/src/index.ts': 170 * 1024,
  'grid/src/index.ts': 160 * 1024,
  'form/src/index.ts': 210 * 1024,
}

function kb(bytes) {
  return `${(bytes / 1024).toFixed(1)} kB`
}

/** True when a bundle imports an antd internal or an rc package instead of `antd`. */
function foreignUiImport(source) {
  return /["']@ant-design\//.test(source) || /["']rc-[a-z0-9-]+["']/.test(source) || /["']@rc-component\//.test(source)
}

function foreignUiInput(path) {
  return /node_modules[\\/](@ant-design|@rc-component)[\\/]/.test(path) || /node_modules[\\/]rc-/.test(path)
}

async function bundle(entry) {
  const result = await build({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { tsconfigPaths: true },
    build: {
      write: false,
      minify: true,
      copyPublicDir: false,
      lib: { entry, formats: ['es'], fileName: (_format, name) => `${name}.js` },
      rollupOptions: { external },
    },
  })
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => item.output)
  return outputs.filter((item) => item.type === 'chunk')
}

const importsAntdExternally = (code) => /from\s*["']antd["']/.test(code)
const bundlesAntd = (chunks) => chunks.some((chunk) => (chunk.moduleIds ?? []).some((path) => /node_modules[\\/]antd[\\/]/.test(path)))

let failed = false
const split = await bundle({
  form: schema('form/src/index.ts'),
  grid: schema('grid/src/index.ts'),
  designer: schema('designer/src/form.ts'),
})
if (bundlesAntd(split)) {
  console.error('antd was bundled instead of left external')
  failed = true
}
if (!split.some((chunk) => importsAntdExternally(chunk.code))) {
  console.error('no chunk imports antd, so the bundle check cannot see it')
  failed = true
}
for (const chunk of split) {
  const gzip = gzipSync(chunk.code).length
  const inputs = chunk.moduleIds ?? []
  const designerInputs = inputs.filter((path) => path.replaceAll('\\', '/').includes('platform/schema/designer/'))
  if (foreignUiImport(chunk.code) || inputs.some(foreignUiInput)) {
    console.error(`${chunk.fileName} imports an antd internal or an rc package`)
    failed = true
  }
  if (chunk.fileName !== 'designer.js') {
    if (designerInputs.length > 0) {
      console.error(`${chunk.fileName} contains designer modules: ${designerInputs.join(', ')}`)
      failed = true
    } else {
      console.log(`${chunk.fileName} gzip ${kb(gzip)}; designer modules 0`)
    }
  }
  if (chunk.fileName === 'designer.js') {
    console.log(`designer.js gzip ${kb(gzip)} (target <= ${kb(specTargets.designer)} on top of form and grid)`)
    if (gzip > specTargets.designer) {
      console.error(`designer chunk is over the ${kb(specTargets.designer)} budget`)
      failed = true
    }
  }
}

for (const [entry, ceiling] of Object.entries(independentCeilings)) {
  const chunks = await bundle({ index: schema(entry) })
  const main = chunks.find((chunk) => chunk.isEntry) ?? chunks[0]
  if (!main) throw new Error(`no output for ${entry}`)
  const gzip = gzipSync(main.code).length
  const inputs = chunks.flatMap((chunk) => chunk.moduleIds ?? [])
  if (foreignUiImport(main.code) || inputs.some(foreignUiInput)) {
    console.error(`${entry} imports an antd internal or an rc package`)
    failed = true
  }
  const kind = entry.split('/')[0]
  const target = specTargets[kind] ?? specTargets.form
  console.log(`${entry} gzip ${kb(gzip)}; regression ceiling ${kb(ceiling)}; target ${kb(target)}`)
  if (gzip > ceiling) {
    console.error(`${entry} exceeded the regression ceiling`)
    failed = true
  }
  if ((kind === 'form' || kind === 'grid') && (main.code.includes('lmtq-designer-placeholder') || main.code.includes('EmbedGuest'))) {
    console.error(`${entry} contains the designer`)
    failed = true
  }
  if (bundlesAntd(chunks)) {
    console.error(`${entry} bundled antd instead of leaving it external`)
    failed = true
  }
}

if (failed) process.exit(1)
console.log('bundle budgets passed')
