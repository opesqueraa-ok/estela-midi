# Estela MIDI

A browser app for making music visualizers: MIDI notes over an animated background image, GIF or video, with an audio visualizer, beat-synced clip switching and MP4 export. Everything runs in your browser. Nothing is uploaded anywhere.

**Use it:** open the GitHub Pages link of this repository (or open `index.html` directly on your computer).

## What you need

- **Chrome or Edge, up to date.** MP4 export uses the video encoder built into those browsers. Other browsers may export WebM or not export at all.
- A computer with graphics acceleration turned on in the browser (Edge: `edge://settings/system` → "Use graphics acceleration when available").

## How to use it

1. Load your MIDI, your background (image, GIF or video) and your audio (mp3 or wav). You can also drag files onto the stage.
2. Adjust notes, background, audio visualizer, blob tracking and the reaction to sound in the side panel. Your settings save themselves in your browser.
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
