import { tv } from 'tailwind-variants'

/**
 * Applied on the media tabs field `admin.className` (`.pss-media-tabs`).
 * Payload Tabs only honor `admin.className` — not `admin.style`.
 */
export const mediaTabsFieldStyles = tv({
  base: [
    'pss-media-tabs',
    'mt-[calc(var(--base)*1.5)] border-t border-[var(--theme-elevation-100)] pt-[calc(var(--base)*1)]',
    '[&_.tabs-field__tabs]:!border-b [&_.tabs-field__tabs]:!border-[var(--theme-elevation-100)]',
    '[&_.tabs-field__tabs-wrap]:!mb-[calc(var(--base)*0.5)]',
    '[&_.pss-media-alt]:!m-0 [&_.pss-media-alt]:!border-0 [&_.pss-media-alt]:!p-0',
    '[&_.pss-media-alt-row]:!col-span-full [&_.pss-media-alt-row]:!w-full [&_.pss-media-alt-row]:border-b [&_.pss-media-alt-row]:border-[var(--theme-elevation-100)] [&_.pss-media-alt-row]:pb-[calc(var(--base)*1)] [&_.pss-media-alt-row]:mb-[calc(var(--base)*1)]',
    '[&_.pss-media-localized-field]:!col-span-full [&_.pss-media-localized-field]:!w-full [&_.pss-media-localized-field]:!max-w-none [&_.pss-media-localized-field]:border-b [&_.pss-media-localized-field]:border-[var(--theme-elevation-100)] [&_.pss-media-localized-field]:pb-[calc(var(--base)*1)] [&_.pss-media-localized-field]:mb-[calc(var(--base)*1)]',
  ],
})
