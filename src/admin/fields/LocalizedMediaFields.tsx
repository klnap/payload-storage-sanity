'use client'

import { ErrorPill, RenderFields, useField, useFormSubmitted, useTranslation } from '@payloadcms/ui'
import type { GroupFieldClientProps } from 'payload'

/** Renders the plugin's unlabeled locale groups in the initial document HTML. */
export function LocalizedMediaFields({
  field,
  path,
  permissions,
  readOnly,
  schemaPath,
}: GroupFieldClientProps) {
  const { i18n } = useTranslation()
  const { errorPaths } = useField({ path })
  const submitted = useFormSubmitted()
  const errorCount = submitted ? (errorPaths?.length ?? 0) : 0
  const className = ['field-type', 'group-field', field.admin?.className].filter(Boolean).join(' ')

  return (
    <div className={className} id={`field-${path.replace(/\./g, '__')}`} style={field.admin?.style}>
      <div className='group-field__wrap'>
        {errorCount > 0 && (
          <div className='group-field__header'>
            <ErrorPill count={errorCount} i18n={i18n} withMessage />
          </div>
        )}
        <RenderFields
          fields={field.fields}
          forceRender
          margins='small'
          parentIndexPath=''
          parentPath={path}
          parentSchemaPath={schemaPath ?? path}
          permissions={permissions === true ? true : (permissions?.fields ?? {})}
          readOnly={readOnly}
        />
      </div>
    </div>
  )
}
