'use client'

import { useForm, useFormModified, useUploadEdits } from '@payloadcms/ui'
import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Replacing a saved file and reverting that replacement. It remembers the form as it was before the
 * replacement so reverting can restore it, including the unmodified state.
 */
export function useFileReplacement({
  documentId,
  onStart,
  selectedFile,
  setFileValue,
  updatedAt,
}: {
  documentId: number | string | undefined
  /** Runs first on every toggle: pending edits and in-flight preparation belong to the old file. */
  onStart: () => void
  selectedFile: File | undefined
  setFileValue: (value: undefined, disableModifyingForm?: boolean) => void
  updatedAt: unknown
}) {
  const { getData, setModified } = useForm()
  const formModified = useFormModified()
  const { uploadEdits, resetUploadEdits, updateUploadEdits } = useUploadEdits()
  const [replacing, setReplacing] = useState(false)
  const [uploadKey, setUploadKey] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const editsBefore = useRef(uploadEdits)
  const pristineBefore = useRef(false)
  const dataBefore = useRef('')
  const savedUpdatedAt = useRef(updatedAt)

  const toggle = useCallback(() => {
    onStart()
    const { file: _file, ...otherData } = getData()
    if (replacing && documentId != null) {
      setFileValue(undefined, true)
      resetUploadEdits()
      updateUploadEdits(editsBefore.current)
      setReplacing(false)
      setUploadKey((key) => key + 1)
      if (pristineBefore.current && JSON.stringify(otherData) === dataBefore.current) {
        setModified(false)
      }
      return
    }
    pristineBefore.current = !formModified
    dataBefore.current = JSON.stringify(otherData)
    editsBefore.current = uploadEdits
    setReplacing(true)
    const selector = selectedFile ? '.file-field__remove' : '.file-details__remove'
    root.current?.querySelector<HTMLButtonElement>(selector)?.click()
    if (!formModified && documentId != null) setModified(false)
  }, [
    documentId,
    formModified,
    getData,
    onStart,
    replacing,
    resetUploadEdits,
    selectedFile,
    setFileValue,
    setModified,
    updateUploadEdits,
    uploadEdits,
  ])

  // A saved document is no longer a replacement in progress.
  useEffect(() => {
    if (savedUpdatedAt.current !== updatedAt) {
      savedUpdatedAt.current = updatedAt
      setReplacing(false)
    }
  }, [updatedAt])

  return { replacing, root, toggle, uploadKey }
}
