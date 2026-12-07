---
'@klnap/payload-storage-sanity': patch
---

Browser and server media preparation follow one editing lifecycle. Apply Changes records pending crop, focal point and poster edits and updates the unsaved preview. Save runs the required transformation once, reports Processing (with a percentage only when progress is reliable), then Uploading when bytes are sent to Sanity, and ends with Payload's native success.

Keep an accepted original when optional preparation is unavailable, never bypass an explicit crop or audio removal, and protect meaningful tracks.
