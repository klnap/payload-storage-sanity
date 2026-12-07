import { FileTypeIcon } from '../../file-type/FileTypeIcon'

export function FileAssetPreview({ filename }: { filename: string }) {
  const extension = filename.includes('.') ? filename.split('.').pop() : undefined
  return (
    <div className='pss-file-preview-content'>
      <FileTypeIcon
        className='pss-file-preview-content__icon'
        extension={extension}
        family='file'
        size={80}
      />
      <span className='pss-file-preview-content__name'>{filename}</span>
    </div>
  )
}
