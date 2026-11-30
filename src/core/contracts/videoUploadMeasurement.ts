export const VIDEO_UPLOAD_MEASUREMENT_FIELD = 'sanityStorageVideoMeasurement'

export type VideoUploadMeasurement = {
  width: number | null
  height: number | null
  fileSize: number
  sourceHash?: string
}
