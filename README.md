# Estela MIDI

A browser app for making music visualizers: MIDI notes over an animated background image, GIF or video, with an audio visualizer, beat-synced clip switching and MP4 export. Everything runs in your browser. Nothing is uploaded anywhere.

**Use it:** open the GitHub Pages link of this repository (or open `index.html` directly on your computer).

## Estela Reels (`reels.html`)

A second, simpler page for fast 9:16 reels: drop your FL Studio screen recording, one long entertainment video and the beat WAV, type the BPM, and export. It syncs the recording to the WAV by comparing their sound, cuts the entertainment video into beat-length pieces on its own, lets you drag the overlay into place, and shows a small timer of how long each video took.

## What you need

- **Chrome or Edge, up to date.** MP4 export uses the video encoder built into those browsers. Other browsers may export WebM or not export at all.
- A computer with graphics acceleration turned on in the browser (Edge: `edge://settings/system` → "Use graphics acceleration when available").

## How to use it

The side panel has three tabs, and only one section opens at a time:

- **Clips**: add, name, trim, reorder or drop background clips, and pick each clip's speed (free, fitted to the BPM, or a key moment that lands on a hit). Time effects live here too.
- **Sync**: BPM, which clip plays on each MIDI hit (one note per clip, or click a hit's dot under the timeline to choose its clip) and the key moment with its MIDI magnet.
- **General**: files, export, notes, audio visualizer, background, blob tracking, reaction to sound, tracks and saved presets.

1. Load your background (image, GIF or video), your audio (mp3 or wav) and your MIDI. You can also drag files onto the stage.
2. Adjust everything in the side panel. Your settings save themselves in your browser. While paused, clips stay on their frame.
3. Under **Export video**, pick the format (YouTube, Reels, Instagram feed, etc.), quality and frame rate, then press **Export MP4 video**. The video is built frame by frame, so it comes out smooth even on a slow computer.

The button at the top right switches the interface between English and Spanish.

---

## Español

App de navegador para hacer visualizadores de música: notas MIDI sobre una imagen, GIF o video de fondo animado, con visualizador de audio, cambios de clip sincronizados al beat y exportación a MP4. Todo funciona en tu navegador; no se sube nada a ningún lado.

Necesitas **Chrome o Edge actualizados** para exportar en MP4. El botón de arriba a la derecha cambia el idioma.

---

## Credits

- MP4 file writing: [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) by Vanilagy, MIT License.
- Fonts: Bricolage Grotesque, IBM Plex Sans and IBM Plex Mono, SIL Open Font License 1.1.

License texts are in the `licenses` folder.
