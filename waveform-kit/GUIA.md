# WaveKit — guía

Todo lo de waveforms y tiempos que tiene Estela MIDI, sacado a un archivo independiente (`waveform.js`) para usarlo en tu reproductor de loops. Ya incluye el reproductor con **semitonos** y **velocidad**.

- `waveform.js` → el kit (sin dependencias)
- `demo.html` → ejemplo funcionando: ábrelo en Chrome o Edge, carga un loop y prueba todo

---

## 1. Conectarlo en tu app (lo mínimo)

```html
<canvas id="cv" style="width:100%;height:200px"></canvas>
<script src="waveform.js"></script>
<script>
const ctx = new AudioContext();
const vis = WaveKit.createVisualizer(document.getElementById('cv'), null, { mode: 'overview' });
let player;

async function cargar(file){
  const buf = await WaveKit.decodeFile(ctx, file);    // decodifica mp3/wav
  player = player || await WaveKit.createPlayer(ctx);
  player.load(buf);
  vis.setAnalysis(WaveKit.analyze(buf));              // se analiza UNA vez por archivo
}

let last = performance.now();
function frame(ts){
  const dt = (ts - last) / 1000; last = ts;
  if (player) vis.draw(player.position, dt);          // el dibujo sigue al audio
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
</script>
```

La clave: **el visualizador no tiene reloj propio**. Le pasas el segundo que está sonando (`player.position`) y dibuja eso. Así siempre está sincronizado, aunque cambies la velocidad.

---

## 2. Reproductor: semitonos y velocidad

| Llamada | Qué hace | Rango |
|---|---|---|
| `player.play()` / `pause()` / `stop()` | reproducir, pausar, volver al inicio | |
| `player.seek(seg)` | saltar a un segundo | |
| `player.setSemitones(n)` | sube o baja el tono | −24 a +24 |
| `player.setSpeed(r)` | más rápido o más lento | ×0.25 a ×4 |
| `player.setKeepPitch(true/false)` | `true`: velocidad y tono separados · `false`: modo vinilo | |
| `player.setVolume(v)` | volumen | 0 a 1 o más |
| `player.position` | segundos reproducidos (sigue creciendo en cada vuelta) | |
| `player.loopPosition` | segundo dentro del loop (0 a la duración) | |

**Cómo funciona por dentro**
- La velocidad usa `playbackRate`. Por sí sola acelera **y** sube el tono, como un vinilo.
- Un *pitch shifter* (AudioWorklet incluido) corrige el tono con `ratio = 2^(semitonos/12) ÷ velocidad`.
- Resultado: ×1.5 de velocidad con 0 semitonos suena más rápido pero en el mismo tono; +3 semitonos a ×1 suena más agudo sin cambiar el tempo.
- Es un shifter **granular**: suena bien para loops y previews. Con cambios grandes (más de ±7 semitonos) se nota un poco de "chorus". Si algún día necesitas calidad de estudio, ese es el único bloque que cambiarías (por ejemplo, por SoundTouch o Rubber Band en WASM); lo demás se queda igual.

**Fórmulas**
- Semitonos → factor: `2^(n/12)` (+12 = ×2, una octava; −12 = ×0.5)
- Cents → factor: `2^(c/1200)`
- Factor → semitonos: `12 · log2(r)`

---

## 3. Tipos de waveform y sus opciones

Cambias cualquier opción en vivo con `vis.set({ ... })`.

### Opciones comunes
| Opción | Valores | Para qué |
|---|---|---|
| `mode` | `overview`, `wave`, `osc`, `spectrum`, `spectrogram` | el tipo |
| `color`, `color2` | `'#ffffff'` | colores |
| `colorMode` | `solid`, `gradient` (izq→der), `level` (según la altura) | cómo se pinta |
| `alpha` | 0–1 | opacidad |
| `glow` | 0–3 | brillo alrededor |
| `lineWidth` | 0.5–8 | grosor de línea |
| `box` | `{x,y,w,h}` en fracciones 0–1 | zona del canvas que ocupa |
| `loop` | `true` / `false` | al pasar el final sigue desde el inicio (para loops, déjalo en `true`) |

### `overview` — el loop completo con cabezal (lo normal en un reproductor)
- `waveStyle`: `fill` (relleno), `outline` (contorno), `bars` (barras), `top` (desde abajo)
- `metric`: `peak` (picos, más detalle) · `rms` (promedio, más suave)
- `barWidth`: ancho de las barras
- Lo ya reproducido se ve lleno y lo que falta, más tenue.
- `vis.timeAtX(e.clientX)` convierte un clic en segundo, para hacer `player.seek(...)`.

### `wave` — waveform que se desplaza (como MiniMeters)
- Todas las de `overview`, más:
- `dir`: `right` (entra por la derecha), `left`, `sweep` (barrido de izquierda a derecha)
- `span`: segundos visibles (0.5–10)
- `fade`: atenúa lo más viejo

### `osc` — osciloscopio (la forma de cada golpe, como FL Studio)
- `oscMs`: milisegundos visibles = zoom (5–500; 55 se ve bien)
- `oscStyle`: `line`, `fill`, `mirror` (simétrico), `dots`, `bars`
- `oscChan`: `mono` (una línea) · `lr` (izquierdo y derecho, usa `color2`)
- `oscSmooth`: suavizado 0–1
- `oscTrail`: estela que se desvanece 0–0.95
- `trigger`: `true` busca el cruce por cero para que la forma no tiemble

### `spectrum` — barras de frecuencia (nuevo, no estaba en Estela)
- `specStyle`: `bars`, `mirror`, `line`, `fill`
- `specBars`: cantidad de barras
- `range`: `full` (30 Hz–16 kHz), `bass` (20–500), `lowmid` (20–2 k), `mid` (150–5 k), `high` (2 k–20 k)
- `scale`: `log` (como se oye) · `lin`
- `gainDb`: sensibilidad −24 a +24
- `specFall`: qué tan lento bajan las barras (0.5 rápido – 0.98 lento)

### `spectrogram` — espectrograma (tiempo en horizontal, graves abajo, agudos arriba)
- `sgMap`: `fire`, `ice`, `magma`, `neon`, `mono`, `color` (tu color), `duo` (tus dos colores)
- `dir`, `span`, `fade`: igual que en `wave`
- `range`, `scale`, `gainDb`: igual que en `spectrum`
- `bands`: resolución, 64 / 96 / 160
- `sgContrast`: 0.4–2.5

---

## 4. Tiempos y BPM (`WaveKit.Tempo`)

| Función | Qué devuelve | Ejemplo a 140 BPM |
|---|---|---|
| `beatSec(bpm)` | segundos de 1 tiempo | 0.4286 s |
| `barSec(bpm, 4)` | segundos de 1 compás | 1.714 s |
| `barBeatTime(compás, tiempo, bpm, 4, inicio)` | segundo exacto de compás/tiempo (`2.5` = "2 y") | compás 2, tiempo 3 → 2.571 s |
| `nearestBarBeat(seg, bpm, 4)` | `[compás, tiempo]` más cercano | |
| `snap(seg, bpm, div)` | pega a la cuadrícula (`1` tiempo, `0.5` corchea, `0.25` semicorchea) | |
| `guessBpm(duración)` | BPM posibles probando 1, 2, 4, 8 y 16 compases | loop de 3.43 s → 140 BPM (2 compases) |
| `speedForBpm(origen, destino)` | velocidad para pasar de un BPM a otro | 140 → 160 = ×1.143 |
| `fitRate(duración, tiempos, bpm)` | velocidad para que el loop dure justo N tiempos (el modo "Al BPM" de Estela) | |
| `semisToRatio`, `ratioToSemis`, `centsToRatio` | conversiones de tono | |
| `fmt(seg)` | texto `m:ss.cc` | `1:05.30` |

**Las cuentas base**
- 1 tiempo = `60 / BPM` segundos
- 1 compás = `60 / BPM × tiempos por compás`
- Segundo de compás *b*, tiempo *t* = `inicio + ((b−1) × tiempos por compás + (t−1)) × 60/BPM`
- BPM de un loop = `60 × compases × 4 / duración`
- Para cambiar de BPM sin cambiar el tono: `setSpeed(destino/origen)` con `keepPitch = true`

---

## 5. Cómo está pensado por dentro (por si lo amplías)

1. **Análisis una sola vez** (`analyze`): mezcla a mono, calcula la ganancia para que el pico llegue al 95 % de la altura y resume el audio en bloques de 128 muestras (mín, máx, RMS). Dibujar segundos enteros lee esos bloques en vez de millones de muestras: por eso es rápido.
2. **Columnas**: cada tipo divide el ancho en columnas (de unos 2 px). Cada columna pide el mín/máx (o RMS) de su tramo de tiempo y se dibuja con el estilo elegido.
3. **Loop**: con `loop:true` los índices dan la vuelta (al pasar el final siguen desde el inicio), así el `wave`, el `osc` y el espectrograma cruzan el punto de loop sin cortes.
4. **Espectro**: FFT de 2048 muestras con ventana Hann, agrupada en bandas logarítmicas y con +3 dB por octava para que los agudos se vean parejos con los graves.
5. **Espectrograma**: guarda en caché cada columna ya calculada; solo calcula las nuevas en cada cuadro.
6. **Capas**: se dibuja en un canvas aparte y luego se copia con brillo y opacidad (`layerOut`). El osciloscopio usa una segunda capa para la estela.
