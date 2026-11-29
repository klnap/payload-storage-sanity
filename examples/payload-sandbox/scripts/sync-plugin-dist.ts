import { copyFile, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

async function syncDirectory(source: string, destination: string) {
  await mkdir(destination, { recursive: true })
  const sourceEntries = await readdir(source, { withFileTypes: true })
  const sourceNames = new Set(sourceEntries.map(({ name }) => name))

  for (const entry of sourceEntries) {
    const sourcePath = join(source, entry.name)
    const destinationPath = join(destination, entry.name)

    if (entry.isDirectory()) {
      await syncDirectory(sourcePath, destinationPath)
      continue
    }

    if (!entry.isFile()) continue

    let unchanged = false
    try {
      unchanged = (await readFile(sourcePath)).equals(await readFile(destinationPath))
    } catch {}

    if (!unchanged) {
      await rm(destinationPath, { force: true })
      await copyFile(sourcePath, destinationPath)
    }
  }

  const destinationEntries = await readdir(destination, { withFileTypes: true })
  for (const entry of destinationEntries) {
    if (!sourceNames.has(entry.name)) {
      await rm(join(destination, entry.name), { force: true, recursive: true })
    }
  }
}

export function syncPluginDist(repositoryRoot: string, sandboxDir: string) {
  return syncDirectory(
    join(repositoryRoot, 'dist'),
    join(sandboxDir, 'node_modules/@klnap/payload-storage-sanity/dist')
  )
}
