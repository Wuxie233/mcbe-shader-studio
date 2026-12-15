import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { builtInPresets, trailPaths } from '@studio/schema'
import { compilePack } from './index'

async function main(args: string[]) {
  const flag = args.indexOf('--base-player-entity')
  const basePath = flag === -1 ? undefined : args.splice(flag, 2)[1]
  const [input, output] = args
  if (args.length !== 2 || !input || !output.endsWith('.mcpack') ||
      (flag !== -1 && (!basePath || basePath.startsWith('--')))) {
    throw new Error('Usage: pnpm compile:pack <preset-name|file.json> <output.mcpack> [--base-player-entity <path>]\n' +
      'Presets: ' + Object.keys(builtInPresets).join(', '))
  }
  const preset = Object.hasOwn(builtInPresets, input)
    ? builtInPresets[input as keyof typeof builtInPresets]
    : JSON.parse(await readFile(input, 'utf8'))
  const result = await compilePack(preset, {
    baseEntities: basePath ? { [trailPaths.entity]: await readFile(basePath, 'utf8') } : undefined,
  })
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, result.zipBytes)
  for (const warning of result.warnings) console.warn(warning)
  console.log(result.sha256, output)
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
