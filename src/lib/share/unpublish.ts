import { del, type ShareRequestTarget } from './client'
import { normalizeBaseUrl, resolveServiceForUrl } from './config'
import { getRecord, deleteRecord } from './records'
import { ShareError } from './types'

export interface UnpublishInput {
  path: string
  baseUrl: string
  target?: ShareRequestTarget
}

export async function unpublish(input: UnpublishInput): Promise<void> {
  const rec = getRecord(input.path)
  if (!rec) throw new ShareError('corrupt_record', 'no record for this path')
  if (!rec.edit_token) throw new ShareError('corrupt_record', 'missing edit_token')

  const path = rec.kind === 'image'
    ? `/f/${rec.id}.${rec.ext}`
    : `/${rec.slug}`

  const resolved = input.target ?? resolveServiceForUrl(rec.url, undefined, rec.provider)
  const useExplicitTarget =
    !!input.target || (!!resolved && resolved.baseUrl !== normalizeBaseUrl(input.baseUrl))

  if (useExplicitTarget && resolved) {
    await del(path, { edit_token: rec.edit_token }, resolved)
  } else {
    await del(path, { edit_token: rec.edit_token })
  }
  await deleteRecord(input.path)
}
