type SanityClientUploadContext = {
  sanityUpload: { protocolVersion: 1 | 2; ticket: string; receipt: string }
}

export type PreparedUpload = {
  filename: string
  mimeType: string
  size: number
  clientUploadContext: SanityClientUploadContext | { sanityProcessing: SanityClientUploadContext }
  omittedTimecode?: boolean
  preview?: { url: string; width: number; height: number; posterURL?: string }
}

export type PreparedPoster = {
  operationId: string
  preview: string
  transfer?: PreparedUpload
}
