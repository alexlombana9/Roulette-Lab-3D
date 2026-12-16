# Documentación Técnica para Desarrolladores — Roulette Lab 3D

Este documento describe de forma integral la arquitectura, el núcleo algorítmico en **Python 3.11**, la API REST, el esquema **SQLite**, el motor gráfico **Three.js (WebGL)**, el sintetizador de audio polifónico **Web Audio API**, los componentes de interfaz React y las guías para extender o mantener el proyecto.

---

## 1. Arquitectura General del Sistema

El proyecto separa estrictamente la **renderización interactiva 3D y visualización** (navegador) del **cálculo científico, probabilístico, físico y persistente** (servidor local en Python 3.11):

```
┌────────────────────────────────────────────────────────────────────────────┐
│                FRONTEND SPA (React 19 + TypeScript + Tailwind v4)          │
│                                                                            │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────────────┐  │
│  │ Escena 3D WebGL  │  │ Audio Procedural │  │ Vistas de Laboratorio    │  │
│  │ • Three.js PBR   │  │ • Web Audio API  │  │ • BettingDock            │  │
│  │ • OrbitControls  │  │ • Fichas polifón.│  │ • AnalyticsView (SVG)    │  │
│  │ • CanvasTextures │  │ • Música Lounge  │  │ • SimulatorView (MC/BT)  │  │
│  └────────┬─────────┘  └──────────────────┘  │ • AdminView + GuideView  │  │
│           └──────────────────┬───────────────┴──────────────────────────┘  │
└──────────────────────────────┼─────────────────────────────────────────────┘
                               │ fetch('/api/*') — JSON / CSV
                               ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                  SERVIDOR BRIDGE (Express + Vite en :3000)                 │
│  • Supervisa el subproceso Python 3.11 (spawn sin shell + auto-restart)    │
│  • Valida prefijos permitidos (ALLOWED_API_PREFIXES)                       │
│  • Hace proxy HTTP streaming hacia 127.0.0.1:8765                          │
│  • Sirve Vite middleware (dev) o archivos estáticos /dist (prod)           │
└──────────────────────────────────────┬─────────────────────────────────────┘
                                       │ HTTP interno 127.0.0.1:8765
                                       ▼
┌────────────────────────────────────────────────────────────────────────────┐
│             MOTOR ANALÍTICO Y DE SIMULACIÓN (Python 3.11 stdlib)           │
│                                                                            │
│  ┌────────────────────┐  ┌───────────────────────┐  ┌───────────────────┐  │
│  │ roulette_core.py   │  │ analytics.py          │  │ database.py       │  │
│  │ • 38 casillas USA  │  │ • Chi², p-val, Z, H   │  │ • SQLite3 local   │  │
│  │ • 4 motores giro   │  │ • Rachas W-W          │  │ • Queries '?'     │  │
│  │ • Física 3D/sesgos │  │ • Monte Carlo (250k)  │  │ • Export CSV/JSON │  │
│  │ • Pagos/Surrender  │  │ • Backtester (7 est.) │  └───────────────────┘  │
│  └────────────────────┘  └───────────────────────┘                         │
└────────────────────────────────────────────────────────────────────────────┘
```

### Stack Tecnológico
- **Backend Científico**: Python 3.11 (100% librería estándar: `secrets`, `random`, `math`, `statistics`, `bisect`, `sqlite3`, `csv`, `json`, `http.server`, `threading`). Cero dependencias externas de pip.
- **Servidor Bridge**: Node.js + Express 4 + `tsx` + Vite 8.
- **Frontend Web**: React 19 + TypeScript + Tailwind CSS v4 + Three.js (`WebGLRenderer`, `RoomEnvironment`, `OrbitControls`) + Lucide React + Web Audio API nativa.

---

## 2. Estructura del Repositorio

| Ruta | Rol y Responsabilidades |
| :--- | :--- |
| `/server.ts` | Punto de entrada del servidor (puerto `3000`). Inicia y supervisa `python_engine/server.py`, expone proxy `/api/*` con lista blanca de rutas y monta Vite / estáticos `dist/`. |
| `/python_engine/roulette_core.py` | Constantes exactas de la ruleta americana (`AMERICAN_WHEEL`), validación y liquidación de apuestas, regla *Surrender*, generador LCG 32-bit, construcción de pesos de sesgo/inclinación, clase `RouletteSimulationEngine` (4 motores) y `fast_batch_draw`. |
| `/python_engine/analytics.py` | Cálculo exacto del p-valor Chi-cuadrado (gamma incompleta regularizada), prueba de rachas Wald-Wolfowitz, entropía de Shannon, análisis por octantes y distancia entre giros consecutivos, `run_monte_carlo` y `run_strategy_backtest`. |
| `/python_engine/database.py` | Capa de persistencia `LabDatabase` sobre `data/roulette_lab.db` (SQLite3) con sentencias parametrizadas y generadores de exportación CSV y JSON. |
| `/python_engine/server.py` | Servidor `ThreadingHTTPServer` interno en `127.0.0.1:8765`, sanitización estricta de configuración (`sanitize_config_update`), control de concurrencia (`threading.Lock`) y enrutador HTTP. |
| `/src/types/roulette.ts` | Contratos TypeScript compartidos entre cliente y backend + constantes de rueda americana. |
| `/src/services/api.ts` | Cliente HTTP tipado (`rouletteApi`) para todos los endpoints `/api/*` y descarga segura de archivos `Blob` CSV/JSON. |
| `/src/utils/sound.ts` | Motor procedural Web Audio API (`CasinoSoundEngine`): síntesis polifónica de fichas de arcilla por profundidad de pila y denominación, cascadas, barrido, ticks de bola, acordes de resolución y música lounge jazz opcional. |
| `/src/components/RouletteScene3D.tsx` | Escena 3D procedural de la ruleta americana en Three.js, materiales PBR, texturas en `CanvasTexture`, cinemática acoplada al payload de Python, cámaras suaves y guarda `isSoftwareGl`. |
| `/src/components/BettingDock.tsx` | Dock inferior colapsable con el tapete interactivo americano completo, modos de apuesta interna/externa, rack de fichas y pizarra de últimos giros. |
| `/src/components/AnalyticsView.tsx` | Tablero estadístico con Mapa de Calor Radial SVG en orden físico, frecuencias, octantes, histograma de distancias y tabla de auditoría. |
| `/src/components/SimulatorView.tsx` | Interfaz para Monte Carlo (curva SVG de convergencia RTP) y Backtester comparativo de 7 estrategias (curvas muestrales y tabla comparativa) + historial SQLite. |
| `/src/components/AdminView.tsx` | Consola interna de motores, semillas, calibración física, inclinación (`tilt`), inyector visual de sesgo de 38 casillas y CRUD de sesiones SQLite. |
| `/src/components/HelpTooltip.tsx` | Componentes de ayuda dinámica: `HelpTip` (popovers interactivos), `ContextHelpDrawer` (panel lateral contextual) y `GuidedTourBar` (recorrido guiado de 6 pasos). |
| `/src/components/GuideView.tsx` | Pestaña de Guía Interactiva con buscador, calculadora en vivo de pagos/probabilidades, lista de verificación persistida en `localStorage` y 3 experimentos guiados. |
| `/src/App.tsx` | Contenedor principal, barra superior de 3 zonas, sincronización de estado con Python, gestión de audio/música y ciclo de vida de giros 3D. |

---

## 3. Núcleo Matemático y Algorítmico (`python_engine/`)

### 3.1 Secuencia Física de la Ruleta Americana (`AMERICAN_WHEEL`)
Los 38 bolsillos siguen exactamente el estándar de casinos de Las Vegas en sentido horario (índices `0..37`):
```text
0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1,
00, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2
```

### 3.2 Apuestas, Pagos y Ventaja de la Casa
| Tipo (`bet.type`) | Casillas | Pago | RTP Teórico | Ventaja Casa | Notas |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `straight` | 1 | `35:1` | `94.74%` | `5.26%` | Pleno (`0`, `00`, `1–36`) |
| `split` | 2 | `17:1` | `94.74%` | `5.26%` | Caballo |
| `street` | 3 | `11:1` | `94.74%` | `5.26%` | Calle |
| `corner` | 4 | `8:1` | `94.74%` | `5.26%` | Cuadro |
| `basket` | 5 | `6:1` | `92.11%` | `7.89%` | Top Line `0-00-1-2-3` |
| `sixline` | 6 | `5:1` | `94.74%` | `5.26%` | Seisena |
| `dozen` / `column` | 12 | `2:1` | `94.74%` | `5.26%` | Docenas / Columnas |
| `even_money` | 18 | `1:1` | `94.74%` | `5.26%` | Sin regla Surrender |
| `even_money` (Surrender) | 18 | `1:1` | `97.37%` | `2.63%` | Devuelve `50%` si cae `0` o `00` |

### 3.3 Los 4 Motores de Simulación (`RouletteSimulationEngine`)
1. **`csprng`**: Usa `secrets.SystemRandom()` (entropía criptográfica del SO). Soporta ponderación mediante `bias_map` cuando está activo.
2. **`prng_mt`**: Usa `random.Random(seed)` (Mersenne Twister) persistiendo `prng_step` en `table_config` para reproducibilidad determinista paso a paso.
3. **`prng_lcg`**: Generador Congruencial Lineal de 32 bits ($X_{n+1} = (1664525 X_n + 1013904223) \bmod 2^{32}$) incluido con fines académicos.
4. **`physics`**: Modelo cinemático rotacional:
   - Calcula tiempo de caída desde el carril superior $t_{\text{drop}} = (\omega_b - \omega_{\text{drop}}) / \alpha_b$.
   - Evalúa el ángulo relativo rotor–bola en $t_{\text{drop}}$, determina el diamante deflector más cercano (`0..7`), aplica rebote gaussiano ($\sigma = \text{deflector\_scatter}$) y, si existe `wheel_tilt > 0` o `bias_map`, pondera hacia el pozo gravitacional:
     $$w_i = m_i \cdot \max\left(0.2,\; 1 + 1.45 \cdot \text{tilt} \cdot \cos\left(\frac{2\pi(i - i_{\text{tilt}})}{38}\right)\right)$$
   - Retorna el diccionario `kinematics` que el cliente 3D interpola para hacer caer la bola en el bolsillo exacto `final_pocket_index`.

### 3.4 Pruebas Estadísticas (`analytics.py`)
- **Bondad de ajuste Chi-cuadrado ($\chi^2$, $df = 37$)**:
  $$\chi^2 = \sum_{i=0}^{37} \frac{(O_i - E)^2}{E}, \quad E = \frac{N}{38}$$
  El *p-valor* de cola superior $Q(df/2, \chi^2/2)$ se calcula en Python puro mediante expansión en serie para $x < a + 1$ y algoritmo de fracción continua de Lentz para $x \ge a + 1$.
- **Z-score por casilla**: $Z_i = (O_i - N/38) / \sqrt{N \cdot \frac{1}{38} \cdot \frac{37}{38}}$.
- **Entropía de Shannon**: $H = -\sum_{O_i > 0} p_i \log_2(p_i)$ comparada con $H_{\max} = \log_2(38) \approx 5.2479$ bits.
- **Prueba de Rachas Wald-Wolfowitz**: Sobre secuencias binarias (Rojo/Negro y Par/Impar, excluyendo ceros), con $p = \text{erfc}(|Z|/\sqrt{2})$.
- **Distancia Circular Consecutiva**: $\Delta_t = \min(|idx_t - idx_{t-1}|,\; 38 - |idx_t - idx_{t-1}|) \in [0, 19]$ para estudiar firma del crupier.
- **Simulador Monte Carlo y Backtester**: Emplea `fast_batch_draw()` con CDF precomputada y búsqueda binaria `bisect.bisect_left` ($O(\log 38)$ por giro), permitiendo procesar hasta `250,000` giros en décimas de segundo. En el Backtester, todas las estrategias seleccionadas corren sobre **idénticos arreglos de giros** para garantizar comparaciones sin sesgo muestral.

---

## 4. Esquema de Base de Datos SQLite (`data/roulette_lab.db`)

Gestionada exclusivamente por `python_engine/database.py` con `PRAGMA foreign_keys = ON` y consultas parametrizadas (`?`):

- **`sessions`**: `id (PK)`, `name`, `created_at`, `initial_bankroll`, `current_bankroll`, `is_active`.
- **`table_config`**: Registro único (`id = 1`), `config_json` (motor, semilla, paso PRNG, límites, regla Surrender, objeto `physics` y `bias_map`), `updated_at`.
- **`spins`**: `id (PK)`, `session_id (FK CASCADE)`, `spin_number`, `created_at`, `pocket`, `wheel_index`, `color`, `engine`, `total_wagered`, `total_return`, `net_profit`, `bets_json`, `kinematics_json`. Índice compuesto `idx_spins_session(session_id, id)`.
- **`experiments`**: `id (PK)`, `kind ('monte_carlo' | 'backtest')`, `title`, `created_at`, `params_json`, `summary_json`.

---

## 5. Referencia de la API REST (`/api/*`)

Todas las rutas son servidas por Express en `:3000/api/*` y enrutadas internamente a `127.0.0.1:8765/*`:

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Estado del motor Python, versión y conteo de casillas (`38`). |
| `GET` | `/api/state` | Estado completo: `wheel_order`, sesión activa, lista de sesiones, `config`, últimos 50 giros y `analytics`. |
| `POST` | `/api/spin` | Body: `{ bets: PlacedBet[] }`. Valida banca y límites, ejecuta giro en Python, guarda en SQLite y retorna `spin`, `payout`, `session`, `recent_spins`, `analytics`. |
| `POST` | `/api/quick-spins` | Body: `{ count: 1..1000 }`. Registra N giros rápidos de observación en la sesión activa. |
| `GET` | `/api/analytics?session_id=N` | Retorna informe estadístico completo de la sesión indicada (o activa). |
| `POST` | `/api/monte-carlo` | Ejecuta lote Monte Carlo (`500..250000` giros), guarda resumen en `experiments` y retorna curva de convergencia y distribución. |
| `POST` | `/api/backtest` | Ejecuta comparativa de estrategias (`1..120` sesiones × `20..3000` giros), guarda experimento y retorna métricas y trayectorias muestrales. |
| `GET` | `/api/experiments` | Lista los últimos 40 experimentos guardados en SQLite. |
| `GET` / `PUT` | `/api/config` | Consulta o actualiza configuración (`engine`, `seed`, `table_min`, `table_max`, `surrender_rule`, `physics`, `bias_map`, o `{ reset_defaults: true }`). |
| `POST` | `/api/sessions` | Body: `{ name, initial_bankroll }`. Crea y activa nueva sesión. |
| `POST` | `/api/sessions/activate` | Body: `{ session_id }`. Cambia la sesión activa. |
| `POST` | `/api/sessions/reset` | Body: `{ session_id, bankroll?, clear_spins? }`. Ajusta banca y opcionalmente limpia los giros. |
| `DELETE` | `/api/sessions/:id` | Elimina una sesión (protegido para mantener siempre al menos 1 sesión). |
| `GET` | `/api/export?format=csv\|json&scope=spins\|experiments\|all&session_id=N` | Genera descarga directa con `Content-Disposition: attachment`. |

---

## 6. Motor Gráfico 3D (`RouletteScene3D.tsx`)

### 6.1 Composición Procedural (`THREE.Group`)
Toda la escena es 100% procedural (cero archivos externos `.glb`/`.png` → cero errores 404):
- **Mesa y contacto**: Cilindro de tapete verde con textura procedural de paño, aro dorado perimetral y plano radial de sombra de contacto (`depthWrite: false`).
- **Cuenco de caoba (`LatheGeometry`)**: Perfil real con labio exterior, pista de bola y rampa inclinada + 8 diamantes deflectores (`InstancedMesh` alternando orientación tangencial/radial).
- **Rotor giratorio (`rotorGroup`)**:
  - Disco numérico de `2048×2048` (`CanvasTexture` en `SRGBColorSpace` con `anisotropy = getMaxAnisotropy()`) regenerado dinámicamente cuando cambia `bias_map`.
  - 38 trastes metálicos de latón en `InstancedMesh` (`computeBoundingSphere()`).
  - Cono interior de caoba y torreta torneada de latón con 4 brazos en cruz.
- **Iluminación PBR**: `RoomEnvironment` mediante `PMREMGenerator` + rig de 3 puntos (luz clave cálida con sombras suaves `PCFSoftShadowMap`, luz hemisférica fría y contraluz).

### 6.2 Alineación Matemática Exacta Rotor ↔ Bola
- En `createNumberRingTexture`, cada bolsillo `i` se dibuja centrado en $\theta_i = i \cdot \frac{2\pi}{38}$.
- Al aplicar `rotation.x = -Math.PI / 2` sobre el disco, el centro local de la casilla `i` queda en $(r \cos \theta_i,\; y,\; r \sin \theta_i)$.
- Cuando `rotorGroup.rotation.y = R`, la transformación de rotación en Y de Three.js coloca la casilla `i` en el ángulo mundial exacto:
  $$\phi_i(R) = \theta_i - R$$
- Durante la Fase 2 (caída y asentamiento), la bola interpola su espiral y rebotes directamente hacia $\phi_{\text{target}}(R)$ y al finalizar rota solidaria al rotor en ese mismo ángulo.

### 6.3 Rendimiento y Software WebGL
- Se detecta WebGL por software (`SwiftShader`, `llvmpipe`, `WARP`) mediante una sonda aislada (`loseContext()`). En software WebGL se desactivan sombras, antialias y damping de cámara, y el bucle usa `afterDraw()` (sincronización con `gl.fenceSync` + pausa de 80 ms) en lugar de saturar `requestAnimationFrame`.
- Ningún elemento superpuesto sobre el canvas usa CSS `backdrop-filter`.
- Se pre-asignan vectores/matrices auxiliares fuera del loop de render para evitar basura de memoria (GC) por frame y se liberan geometrías, materiales, texturas y `WebGLRenderer` al desmontar.

---

## 7. Motor de Audio Web Procedural (`src/utils/sound.ts`)

`CasinoSoundEngine` construye un grafo Web Audio API con bus maestro protegido por `DynamicsCompressorNode` (evita saturación en cascadas polifónicas) y dos sub-buses independientes (`sfxGain` y `musicGain`):

- **Síntesis Polifónica de Fichas (`playChipStack(stackDepth, denomination)`)**:
  - Cada impacto individual combina un impulso de ruido filtrado pasa-banda (`3.4 kHz`), **4 parciales modales inarmónicos** (`1820`, `3180`, `4890`, `6920 Hz`) con micro-desafinación aleatoria (timbre característico de arcilla/cerámica de casino) y un cuerpo grave de golpe sobre paño (`260 → 115 Hz`), paneado con `StereoPannerNode`.
  - La denominación ajusta el tono (`$500` más grave/pesado, `$1` más agudo).
  - Cuando `stackDepth > 1`, dispara entre `1` y `4` voces secundarias micro-escalonadas (`17–28 ms`) simulando el choque real de ficha contra pila.
- **Cascada y Barrido**: `playChipCascade(count)` para `2x` / `Repetir`; `playChipSweep()` para `Deshacer` / `Limpiar`.
- **Música de Fondo Opcional (`setMusicEnabled` / `setMusicVolume`)**:
  - Desactivada por defecto al iniciar (cumple políticas de autoplay).
  - Scheduler de baja latencia (`setInterval` con ventana lookahead de `350 ms` sobre `ctx.currentTime`) tocando una progresión jazz lounge de 8 compases a `82 BPM` (acordes tipo Rhodes con filtro pasa-bajos dinámico, contrabajo pulsado y escobillas suaves con swing).

---

## 8. Seguridad y Salvaguardas Implementadas

- **Cero inyección SQL**: Todas las operaciones en `python_engine/database.py` usan marcadores `?`.
- **Cero inyección de comandos**: `server.ts` lanza Python mediante `spawn('python3', [PYTHON_SCRIPT], { shell: false })`.
- **Prevención de SSRF**: El proxy Express restringe estrictamente las rutas a `ALLOWED_API_PREFIXES` y al destino fijo `127.0.0.1:PYTHON_PORT`.
- **Validación de entrada y cotas de recursos**: Límites estrictos de tamaño de cuerpo (`2 MB`), apuestas (`table_min..table_max`), giros Monte Carlo (`500..250,000`), sesiones de backtest (`1..120`) y pesos de sesgo (`0.1..10.0`).

---

## 9. Guía Rápida para Extender el Proyecto

### Agregar una nueva estrategia al Backtester
1. En `python_engine/analytics.py`, añade la clave y etiqueta en `STRATEGY_LABELS`.
2. Implementa su regla de dimensionamiento y actualización de estado dentro de `_simulate_single_strategy_session`.
3. Registra su identificador en `ALL_STRATEGIES` dentro de `src/components/SimulatorView.tsx`.

### Agregar un nuevo motor generador en Python
1. Implementa el generador en `python_engine/roulette_core.py` (en `RouletteSimulationEngine` y `fast_batch_draw`).
2. Añade su identificador al conjunto permitido en `sanitize_config_update` (`python_engine/server.py`).
3. Actualiza el tipo `EngineType` en `src/types/roulette.ts` y las listas de opciones en `AdminView.tsx`, `SimulatorView.tsx` y `App.tsx`.

---

## 10. Comandos de Desarrollo y Verificación

```bash
# Instalar dependencias Node
npm install

# Ejecutar en desarrollo (inicia Express + Vite + Python 3.11 en puerto 3000)
npm run dev

# Verificar tipos TypeScript
npm run lint

# Compilar bundle de producción
npm run build

# Verificar sintaxis del motor Python
python3 -m py_compile python_engine/roulette_core.py python_engine/analytics.py python_engine/database.py python_engine/server.py

# Iniciar en modo producción
NODE_ENV=production npm start
```
