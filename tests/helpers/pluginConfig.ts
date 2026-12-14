import type { CollectionConfig, Config, Field } from 'payload'
import { sanityStorage } from '../../src/payload/plugin'

function collectFields(fields: Field[] | undefined): Field[] {
  if (!fields) return []
  const out: Field[] = []
  for (const field of fields) {
    if (field.type === 'tabs' && 'tabs' in field && Array.isArray(field.tabs)) {
      for (const tab of field.tabs) {
        out.push(...collectFields(tab.fields))
      }
      continue
    }
    if (field.type === 'row' && 'fields' in field && Array.isArray(field.fields)) {
      out.push(...collectFields(field.fields))
      continue
    }
    out.push(field)
  }
  return out
}

export function findMediaField(
  media: CollectionConfig | undefined,
  name: string,
  type?: Field['type']
): Field | undefined {
  return collectFields(media?.fields).find(
    (f) => 'name' in f && f.name === name && (type == null || f.type === type)
  )
}

export function applyPlugin(collections: Config['collections']): Config {
  return applyPluginOptions(collections)
}

export function applyPluginOptions(
  collections: Config['collections'],
  options: Omit<Parameters<typeof sanityStorage>[0], 'projectId' | 'dataset' | 'token'> = {},
  hostConfig: Pick<Config, 'bodyParser' | 'upload'> = {}
): Config {
  const plugin = sanityStorage({
    projectId: 'demo',
    dataset: 'production',
    token: 'token',
    collections: { media: true },
    ...options,
  })

  const incoming = {
    secret: 'test',
    db: {} as Config['db'],
    collections,
    ...hostConfig,
  } as Config

  const result = plugin(incoming)
  if (result instanceof Promise) {
    throw new Error('expected sync plugin result')
  }
  return result
}
