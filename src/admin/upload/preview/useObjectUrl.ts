'use client'

import { useEffect, useState } from 'react'

/** A blob URL for a local file, revoked when the file changes or the component unmounts. */
export function useObjectUrl(file: Blob | undefined): string | undefined {
  const [preview, setPreview] = useState<{ file: Blob; src: string }>()
  useEffect(() => {
    if (!file) return
    const src = URL.createObjectURL(file)
    setPreview({ file, src })
    return () => URL.revokeObjectURL(src)
  }, [file])
  return preview && preview.file === file ? preview.src : undefined
}
