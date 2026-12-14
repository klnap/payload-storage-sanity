---
'@klnap/payload-storage-sanity': minor
---

Fill the empty space around contained Admin media previews with a persistent blurred copy of the same media. The sharp foreground stays fully visible and uncropped, and the background remains after loading. One shared layer serves the galleries, relationship previews, media selection, detail preview and the poster frame preview; the interactive crop canvas stays neutral. Images use their Sanity LQIP or an already loaded or 64px thumbnail, videos use their existing poster, and transparent images keep their current presentation.
