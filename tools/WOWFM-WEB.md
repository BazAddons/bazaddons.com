# Updating the WoW FM website

From the BazAddons site checkout, with Node.js and ffmpeg/ffprobe installed, run:

    node tools/export-wowfm.cjs "C:/Code/Baz Addons/WoWFM"
    node tools/bundle-wowfm.cjs

The exporter reads Playlist.lua and Talk.lua and fingerprints addon audio to reuse unchanged tracks. The bundler creates the web schedule and seekable MP3s in preview/wow-fm-web/dj-export.

Upload only bundle keys referenced by web-schedule.json that are missing from the dedicated R2 bucket. Verify every key and check byte ranges, then copy the candidate into static/radio/schedule.json and public/radio/schedule.json and commit. Commit sources.json from the export as tools/wowfm-sources.json after a successful rollout. Keep the previous schedule and audio available for rollback. Do not commit credentials or audio.

A future bucket-scoped upload credential can automate uploads; this workflow does not create or store one. Publish after reviewing each new recording.
