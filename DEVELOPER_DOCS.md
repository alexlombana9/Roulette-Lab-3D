# Documentación Técnica Detallada para Desarrolladores — Roulette Lab 3D

> **Desarrollador Principal:** Sebastian Alexander Pava Lombana — *Ingeniero de Sistemas y Desarrollador de Software FullStack*

Referencia de ingeniería completa del proyecto **Roulette Lab 3D**. Cubre arquitectura de procesos, estructura modular, modelos matemáticos y físicos en **Python 3.11**, contratos exactos de la API REST con payloads JSON, esquema relacional **SQLite**, pipeline 3D en **Three.js**, grafo de síntesis **Web Audio API**, pruebas, depuración y patrones de extensión.

---

## Tabla de Contenidos

1. [Arquitectura del Sistema y Ciclo de Vida de Procesos](#1-arquitectura-del-sistema-y-ciclo-de-vida-de-procesos)
2. [Mapa de Módulos y Responsabilidades](#2-mapa-de-módulos-y-responsabilidades)
3. [Núcleo Algorítmico y Matemático en Python 3.11](#3-núcleo-algorítmico-y-matemático-en-python-311)
4. [Especificación de las 7 Estrategias del Backtester](#4-especificación-de-las-7-estrategias-del-backtester)
5. [Esquema de Base de Datos SQLite](#5-esquema-de-base-de-datos-sqlite)
6. [Contrato Completo de la API REST (con Ejemplos JSON)](#6-contrato-completo-de-la-api-rest-con-ejemplos-json)
7. [Flujo de Estado de un Giro End-to-End](#7-flujo-de-estado-de-un-giro-end-to-end)
8. [Pipeline 3D en Three.js y Alineación Matemática](#8-pipeline-3d-en-threejs-y-alineación-matemática)
9. [Motor de Audio Polifónico y Música Lounge (Web Audio API)](#9-motor-de-audio-polifónico-y-música-lounge-web-audio-api)
10. [Sistema de Guía Dinámica y Ayuda Contextual](#10-sistema-de-guía-dinámica-y-ayuda-contextual)
11. [Seguridad, Validación e Invariantes del Sistema](#11-seguridad-validación-e-invariantes-del-sistema)
12. [Pruebas, Depuración y Perfilado](#12-pruebas-depuración-y-perfilado)
13. [Recetas de Extensión](#13-recetas-de-extensión)

---

## 1. Arquitectura del Sistema y Ciclo de Vida de Procesos

La aplicación adopta una arquitectura de **dos procesos locales coordinados** para combinar renderización WebGL fluida a 60 FPS en el navegador con cálculo estadístico y simulación en Python 3.11 sin dependencias externas:

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                FRONTEND SPA (React 19 + TypeScript + Tailwind v4)          │
│                                                                            │
│  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────────────┐  │
│  │ Escena 3D WebGL  │  │ Audio Procedural │  │ Vistas y Ayuda Dinámica  │  │
│  │ • Three.js PBR   │  │ • Web Audio API  │  │ • BettingDock            │  │
│  │ • OrbitControls  │  │ • Fichas polifón.│  │ • AnalyticsView (SVG)    │  │
│  │ • CanvasTextures │  │ • Música Lounge  │  │ • SimulatorView (MC/BT)  │  │
│  └────────┬─────────┘  └──────────────────┘  │ • AdminView + GuideView  │  │
│           └──────────────────┬───────────────┴──────────────────────────┘  │
└──────────────────────────────┼─────────────────────────────────────────────┘
                               │ HTTP JSON / CSV (/api/*)
                               ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                  SERVIDOR BRIDGE (server.ts — Express :3000)               │
│  • Arranca y supervisa python_engine/server.py (spawn shell: false)        │
│  • Auto-reinicio tras 1s si el subproceso Python termina inesperadamente   │
│  • Espera readiness vía GET 127.0.0.1:8765/health (timeout 10s)            │
│  • Filtra rutas contra ALLOWED_API_PREFIXES y hace proxy streaming         │
│  • Monta Vite middleware (dev) o archivos estáticos /dist (prod)           │
└──────────────────────────────────────┬─────────────────────────────────────┘
                                       │ HTTP interno 127.0.0.1:8765
                                       ▼
┌────────────────────────────────────────────────────────────────────────────┐
│             MOTOR ANALÍTICO Y DE SIMULACIÓN (Python 3.11 stdlib)           │
│                                                                            │
│  ThreadingHTTPServer + threading.Lock (mutaciones atómicas sobre SQLite)   │
│  ┌────────────────────┐  ┌───────────────────────┐  ┌───────────────────┐  │
│  │ roulette_core.py   │  │ analytics.py          │  │ database.py       │  │
│  │ • 38 casillas USA  │  │ • Chi², p-val, Z, H   │  │ • SQLite3 local   │  │
│  │ • 4 motores giro   │  │ • Rachas W-W          │  │ • Queries '?'     │  │
│  │ • Física 3D/sesgos │  │ • Monte Carlo (250k)  │  │ • Export CSV/JSON │  │
│  │ • Pagos/Surrender  │  │ • Backtester (7 est.) │  └───────────────────┘  │
│  └────────────────────┘  └───────────────────────┘                         │
└────────────────────────────────────────────────────────────────────────────┘
```

### Ciclo de Apagado Limpio
`server.ts` intercepta `SIGINT` y `SIGTERM`, establece `shuttingDown = true`, envía `SIGTERM` al subproceso Python y cierra el servidor HTTP para evitar procesos huérfanos en el puerto `8765`.

---

## 2. Mapa de Módulos y Responsabilidades

### Backend y Servidor Bridge
| Archivo | Responsabilidad Principal |
| :--- | :--- |
| `/server.ts` | Orquestador Express en puerto `3000`, supervisor de Python, proxy `/api/*` con lista blanca y hosting de Vite / `dist/`. |
| `/python_engine/roulette_core.py` | Secuencia `AMERICAN_WHEEL`, conjuntos de apuestas (`RED_NUMBERS`, `DOZEN_*`, `COL_*`, `BASKET_NUMBERS`), `resolve_bet_targets`, `evaluate_bets`, `LCGGenerator`, `build_pocket_weights`, `RouletteSimulationEngine` y `fast_batch_draw`. |
| `/python_engine/analytics.py` | Funciones matemáticas puras (`_regularized_gamma_p`, `_regularized_gamma_q`, `chi2_p_value`, `wald_wolfowitz_runs_test`), `compute_session_analytics`, `run_monte_carlo` y `run_strategy_backtest`. |
| `/python_engine/database.py` | Clase `LabDatabase`: creación de esquema SQLite, CRUD de sesiones, registro de giros/experimentos y serializadores CSV/JSON (`export_data`). |
| `/python_engine/server.py` | `RouletteHTTPHandler` (`ThreadingHTTPServer`), `sanitize_config_update`, control de tamaño máximo de payload (`2 MB`) y enrutamiento REST interno. |

### Frontend Web (React 19 + TypeScript + Three.js)
| Archivo | Responsabilidad Principal |
| :--- | :--- |
| `/src/types/roulette.ts` | Tipos TS sincronizados con Python (`LabStatePayload`, `SpinKinematics`, `SessionAnalytics`, `MonteCarloResult`, `BacktestResult`, `TableConfig`). |
| `/src/services/api.ts` | Wrapper `apiFetch<T>` y objeto `rouletteApi` con descarga `Blob` para CSV/JSON sin usar `window.open`. |
| `/src/utils/sound.ts` | Singleton `soundEngine` (`CasinoSoundEngine`): síntesis polifónica de fichas, cascadas, barrido, ticks de bola, acordes de pago y música lounge opcional. |
| `/src/components/RouletteScene3D.tsx` | Escena Three.js procedural, texturas `CanvasTexture`, física de animación acoplada a Python, cámaras con damping y soporte `isSoftwareGl`. |
| `/src/components/BettingDock.tsx` | Paño interactivo americano, selector de modos internos, rack de fichas, seguimiento de profundidad de pila por casilla y pizarra de últimos 14 giros. |
| `/src/components/AnalyticsView.tsx` | Dashboard estadístico en SVG puro (Mapa Radial físico, barras de 38 números, octantes, distancia consecutiva, rachas y log de auditoría). |
| `/src/components/SimulatorView.tsx` | Interfaz de Monte Carlo (curva de convergencia RTP en SVG) y Backtester (trayectorias muestrales + tabla comparativa) + tabla de experimentos SQLite. |
| `/src/components/AdminView.tsx` | Consola interna de motores, semillas, física rotacional, inclinación 3D, inyector visual de sesgo y administración de sesiones SQLite. |
| `/src/components/HelpTooltip.tsx` | `HelpTip` (popovers accesibles con `Esc`/click-outside), `ContextHelpDrawer` y `GuidedTourBar` (recorrido guiado de 6 pasos). |
| `/src/components/GuideView.tsx` | Guía interactiva con buscador, calculadora en vivo de pagos/probabilidades, checklist persistida en `localStorage` y 3 experimentos guiados. |
| `/src/App.tsx` | Shell principal, barra superior de 3 zonas, estado global sincronizado con `/api/state`, control de audio/música y coordinación de giros 3D. |

---

## 3. Núcleo Algorítmico y Matemático en Python 3.11

### 3.1 Secuencia Física de la Ruleta Americana (`AMERICAN_WHEEL`)
Orden horario exacto de 38 bolsillos (`index 0..37`):
```python
AMERICAN_WHEEL = [
    "0", "28", "9", "26", "30", "11", "7", "20", "32", "17",
    "5", "22", "34", "15", "3", "24", "36", "13", "1",
    "00", "27", "10", "25", "29", "12", "8", "19", "31", "18",
    "6", "21", "33", "16", "4", "23", "35", "14", "2",
]
```

### 3.2 Reglas de Pago y Ventaja de la Casa
| `type` | Números cubiertos | Ratio | Retorno bruto (por $1) | RTP Teórico | Ventaja Casa |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `straight` | 1 | `35:1` | `$36` | `94.74%` | `5.26%` |
| `split` | 2 | `17:1` | `$18` | `94.74%` | `5.26%` |
| `street` | 3 | `11:1` | `$12` | `94.74%` | `5.26%` |
| `corner` | 4 | `8:1` | `$9` | `94.74%` | `5.26%` |
| `basket` | 5 (`0,00,1,2,3`) | `6:1` | `$7` | `92.11%` | `7.89%` |
| `sixline` | 6 | `5:1` | `$6` | `94.74%` | `5.26%` |
| `dozen` / `column` | 12 | `2:1` | `$3` | `94.74%` | `5.26%` |
| `even_money` | 18 | `1:1` | `$2` | `94.74%` | `5.26%` |
| `even_money` + `surrender_rule` | 18 (+50% en `0/00`) | `1:1` | `$2` / `$0.50` | `97.37%` | `2.63%` |

### 3.3 Motores de Giro (`RouletteSimulationEngine`)
- **`csprng`**: `secrets.SystemRandom()`. Sin estado de semilla; si `bias_map` contiene pesos $\neq 1.0$, aplica muestreo ponderado por CDF.
- **`prng_mt`**: `random.Random(seed)` sincronizado mediante `prng_step` en SQLite para garantizar reproducibilidad exacta incluso tras reiniciar el servidor.
- **`prng_lcg`**: $X_{n+1} = (1664525 \cdot X_n + 1013904223) \bmod 2^{32}$, útil para estudiar limitaciones de generadores congruenciales lineales.
- **`physics`**:
  1. Perturba ligeramente las velocidades iniciales ($\omega_w \pm 8\%$, $\omega_b \pm 7\%$) emulando la mano del crupier.
  2. Calcula el tiempo hasta la caída crítica del carril superior: $t_{\text{drop}} = \text{clamp}\left(\frac{\omega_b - \omega_{\text{drop}}}{\alpha_b},\; 1.6,\; 4.2\right)$.
  3. Evalúa $\theta_{\text{rotor}}(t_{\text{drop}})$ y $\theta_{\text{ball}}(t_{\text{drop}})$ en sentidos opuestos, determina el diamante deflector impactado (`0..7`) y calcula el bolsillo relativo inicial.
  4. Suma un rebote gaussiano discreto $\Delta_{\text{bounce}} = \text{round}(\mathcal{N}(0, \sigma^2))$ vía transformada de Box-Muller.
  5. Si existe `wheel_tilt > 0` o `bias_map`, combina la trayectoria con el pozo gravitacional:
     $$w_i = m_i \cdot \max\left(0.2,\; 1 + 1.45 \cdot \text{tilt} \cdot \cos\left(\frac{2\pi(i - i_{\text{tilt}})}{38}\right)\right)$$

### 3.4 Pruebas Estadísticas Puras en Python (`analytics.py`)
- **Chi-cuadrado ($\chi^2$, $df = 37$)**: Implementa $Q(a, x)$ (gamma incompleta regularizada superior) con precisión de $10^{-12}$ usando expansión en serie para $x < a + 1$ y fracción continua de Lentz para $x \ge a + 1$.
- **Entropía de Shannon**: $H = -\sum_{O_i > 0} p_i \log_2(p_i)$ frente a $H_{\max} = \log_2(38) \approx 5.2479275$ bits.
- **Rachas Wald-Wolfowitz**: Sobre secuencias binarias (Rojo/Negro y Par/Impar, ignorando `0`/`00`) con $p = \text{erfc}(|Z| / \sqrt{2})$.
- **Octantes físicos (8 sectores)**: Partición contigua de los 38 bolsillos alineada a los 8 diamantes deflectores.
- **Distancia circular consecutiva**: $\Delta_t = \min(|idx_t - idx_{t-1}|,\; 38 - |idx_t - idx_{t-1}|) \in [0, 19]$.
- **Monte Carlo rápido (`fast_batch_draw`)**: Usa `bisect.bisect_left(cdf, u)` ($O(\log 38)$ por giro) y muestrea la curva de convergencia a 80 puntos equidistantes para mantener el payload JSON ligero.

---

## 4. Especificación de las 7 Estrategias del Backtester

Todas las estrategias se evalúan en `_simulate_single_strategy_session` sobre **los mismos arreglos de resultados** (comparación controlada sin varianza diferencial), respetando `initial_bankroll`, `table_min`, `table_max`, `stop_win` y `surrender_rule`:

| ID | Estrategia | Mecánica Implementada |
| :--- | :--- | :--- |
| `flat` | Apuesta Plana | Apuesta constante `base_bet` a Rojo en cada giro (grupo de control). |
| `martingale` | Martingala Clásica | Apuesta a Rojo; tras perder duplica (`min(table_max, wager * 2)`), tras ganar reinicia a `base_bet`. |
| `paroli` | Martingala Inversa | Duplica tras ganar hasta completar 3 victorias seguidas y reinicia; al perder vuelve a `base_bet`. |
| `fibonacci` | Progresión Fibonacci | Avanza 1 índice en `[1, 1, 2, 3, 5, 8...]` al perder (tope índice 30) y retrocede 2 al ganar. |
| `dalembert` | Sistema D'Alembert | Aumenta `+1` unidad base al perder y reduce `-1` unidad al ganar (mínimo 1 unidad). |
| `labouchere` | Cancelación Labouchère | Secuencia inicial `[1, 2, 3, 2, 1]`; apuesta suma de extremos, elimina extremos al ganar o añade las unidades perdidas al final (reinicia al vaciarse o superar 40 términos). |
| `james_bond` | Sistema James Bond | Distribuye 20 unidades escaladas por giro: `70%` a `19–36` (`1:1`), `25%` a seisena `13–18` (`5:1`) y `5%` a `0` (`35:1`). |

---

## 5. Esquema de Base de Datos SQLite

Archivo local: `data/roulette_lab.db` (creado automáticamente al iniciar `LabDatabase` con `PRAGMA foreign_keys = ON`).

```sql
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    initial_bankroll REAL NOT NULL,
    current_bankroll REAL NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS table_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    config_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS spins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL,
    spin_number INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    pocket TEXT NOT NULL,
    wheel_index INTEGER NOT NULL,
    color TEXT NOT NULL,
    engine TEXT NOT NULL,
    total_wagered REAL NOT NULL DEFAULT 0,
    total_return REAL NOT NULL DEFAULT 0,
    net_profit REAL NOT NULL DEFAULT 0,
    bets_json TEXT NOT NULL DEFAULT '[]',
    kinematics_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_spins_session ON spins(session_id, id);

CREATE TABLE IF NOT EXISTS experiments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at TEXT NOT NULL,
    params_json TEXT NOT NULL,
    summary_json TEXT NOT NULL
);
```

---

## 6. Contrato Completo de la API REST (con Ejemplos JSON)

Base URL local: `http://localhost:3000/api` (proxy hacia `http://127.0.0.1:8765`).

### `GET /api/health`
```json
{ "status": "ok", "python": "3.11.2", "wheel_pockets": 38 }
```

### `GET /api/state`
Devuelve `wheel_order`, `session`, `sessions`, `config`, `recent_spins` (últimos 50, más reciente primero) y `analytics`.

### `POST /api/spin`
**Request:**
```json
{
  "bets": [
    { "id": "b1", "label": "Pleno 17", "type": "straight", "numbers": ["17"], "amount": 25 },
    { "id": "b2", "label": "Rojo", "type": "even_money", "selection": "red", "amount": 50 }
  ]
}
```
**Response (resumido):**
```json
{
  "spin": {
    "id": 42,
    "spin_number": 42,
    "pocket": "17",
    "wheel_index": 9,
    "color": "black",
    "engine": "physics",
    "total_wagered": 75.0,
    "total_return": 900.0,
    "net_profit": 825.0,
    "kinematics": {
      "rotor_start_angle": 1.842,
      "rotor_omega": 2.51,
      "ball_start_angle": 4.103,
      "ball_omega": 13.8,
      "drop_time": 2.42,
      "settle_time": 1.61,
      "total_duration": 4.03,
      "deflector_index": 3,
      "bounce_hops": -1,
      "final_pocket_index": 9
    }
  },
  "payout": { "total_wagered": 75.0, "total_return": 900.0, "net_profit": 825.0, "bets": [...] },
  "session": { "id": 1, "current_bankroll": 3325.0, "spin_count": 42 },
  "analytics": { "chi_squared": 34.12, "p_value": 0.60412 }
}
```

### `POST /api/quick-spins`
- Request: `{ "count": 100 }` (cotas `1..1000`).
- Registra N giros de observación (`total_wagered = 0`) en la sesión activa y devuelve `added`, `session`, `recent_spins` y `analytics`.

### `POST /api/monte-carlo`
**Request:**
```json
{
  "num_spins": 50000,
  "engine": "csprng",
  "seed": 20260417,
  "bet_profile": "red",
  "unit_bet": 10,
  "use_active_bias": false,
  "surrender_rule": false
}
```
Devuelve `{ result: MonteCarloResult, experiment: ExperimentRecord }`.

### `POST /api/backtest`
**Request:**
```json
{
  "strategies": ["flat", "martingale", "fibonacci", "dalembert"],
  "initial_bankroll": 1000,
  "base_bet": 10,
  "spins_per_session": 250,
  "num_sessions": 40,
  "stop_win": 500,
  "table_min": 1,
  "table_max": 2000,
  "engine": "csprng",
  "seed": 20260417,
  "surrender_rule": false,
  "use_active_bias": false
}
```
Devuelve `{ result: BacktestResult, experiment: ExperimentRecord }`.

### `PUT /api/config`
Acepta actualización parcial de `engine`, `seed`, `table_min`, `table_max`, `surrender_rule`, `physics`, `bias_map` o `{ "reset_defaults": true }`.

### Gestión de Sesiones y Exportación
- `POST /api/sessions`: `{ "name": "Test Sesgo 00", "initial_bankroll": 5000 }`
- `POST /api/sessions/activate`: `{ "session_id": 2 }`
- `POST /api/sessions/reset`: `{ "session_id": 1, "bankroll": 2500, "clear_spins": true }`
- `DELETE /api/sessions/:id`
- `GET /api/export?format=csv|json&scope=spins|experiments|all&session_id=1`

---

## 7. Flujo de Estado de un Giro End-to-End

1. El usuario coloca fichas en `BettingDock` → se valida saldo y `table_max` en cliente y se dispara `soundEngine.playChipStack(nextStackDepth, chip)`.
2. Al pulsar **Girar Rueda**, `App.tsx` bloquea controles (`spinning = true`) y llama `POST /api/spin`.
3. Python adquiere `state_lock`, revalida banca y límites, ejecuta `sim_engine.spin_once(config)`, liquida pagos, actualiza SQLite y retorna `SpinResponsePayload`.
4. `App.tsx` guarda temporalmente la respuesta en `pendingSpinPayloadRef` (sin revelar aún el saldo final para mantener el suspenso real) y pasa `ActiveSpinAnimation` a `RouletteScene3D`.
5. `RouletteScene3D` anima el rotor y la bola siguiendo `drop_time`, `settle_time` y `final_pocket_index`.
6. Al asentarse la bola en el bolsillo exacto, `RouletteScene3D` ilumina el marcador dorado, dispara `soundEngine.playSettle(won)` e invoca `onSpinAnimationComplete(spinId)`.
7. `App.tsx` aplica `pendingSpinPayloadRef` al estado (actualizando banca, pizarra y analítica), limpia las fichas del tapete y muestra el toast de resultado.

---

## 8. Pipeline 3D en Three.js y Alineación Matemática

### Jerarquía del Grafo de Escena
- `tableGroup`: superficie de tapete (`CylinderGeometry` + textura procedural de paño), aro de latón y plano de sombra de contacto (`depthWrite: false`).
- `wheelRoot` (inclinable en X/Z según `wheel_tilt` y `tilt_pocket`):
  - `bowlMesh`: cuenco de caoba (`LatheGeometry` con 11 puntos de perfil y `clearcoat: 0.92`).
  - `diamondInstanced`: 8 diamantes deflectores (`InstancedMesh`, alternando orientación tangencial y radial).
  - `rotorGroup` (rotación en Y):
    - `numberRingMesh`: `CircleGeometry` con `CanvasTexture` `2048×2048` (`SRGBColorSpace`, `anisotropy = max`). Se regenera únicamente cuando cambia `bias_map`.
    - `fretInstanced`: 38 trastes de latón (`InstancedMesh` con `computeBoundingSphere()`).
    - `coneMesh` + `turretMesh` + 4 brazos con perillas (`MeshPhysicalMaterial`, `metalness: 0.94`, `anisotropy: 0.75`).
    - `winHighlight`: sector dorado semitransparente que resalta el bolsillo ganador.
- `ballMesh`: esfera de marfil (`clearcoat: 1.0`) cuya posición mundial al girar libre o asentada se sincroniza con el rotor.

### Ecuación de Alineación Exacta
Al proyectar una textura 2D sobre `CircleGeometry` rotada `-Math.PI / 2` en X, un punto en canvas `(cx + R cos θ, cy + R sin θ)` corresponde a la coordenada local `(r cos θ, y, r sin θ)`. Al aplicar `rotorGroup.rotation.y = R`, el ángulo mundial exacto del bolsillo `i` es:
$$\phi_i(R) = i \cdot \frac{2\pi}{38} - R$$
Esto garantiza correspondencia exacta entre el índice devuelto por Python, el número pintado en el aro, los 38 trastes y la posición de reposo de la bola.

### Salvaguardas de Rendimiento WebGL
- Sonda `isSoftwareGl` vía `WEBGL_debug_renderer_info` (liberada con `loseContext()`): desactiva sombras, antialiasing y damping en entornos software y agenda frames mediante `afterDraw()` (`gl.fenceSync` + cooldown de `80 ms`).
- Ningún contenedor HTML sobre el canvas emplea `backdrop-filter`.
- Limpieza total en el teardown de `useEffect`: `cancelAnimationFrame`, `clearTimeout`, `ResizeObserver.disconnect`, `controls.dispose`, `geometry.dispose`, `material.dispose`, `texture.dispose` y `renderer.dispose`.

---

## 9. Motor de Audio Polifónico y Música Lounge (`src/utils/sound.ts`)

```text
[Chip Voices / Ball Ticks / Settle] ──► sfxGain (0.85) ──┐
                                                         ├──► DynamicsCompressor ──► destination
[Rhodes + Upright Bass + Brushes]   ──► musicGain (var) ─┘
```

- **`playChipStack(stackDepth, denomination)`**:
  - Cada ficha combina: (1) ruido pasa-banda `3.4 kHz` (`18 ms`), (2) 4 parciales modales inarmónicos (`1820`, `3180`, `4890`, `6920 Hz`) con jitter de afinación y (3) cuerpo triangular grave `260 → 115 Hz` + `StereoPannerNode`.
  - La denominación escala el tono (`$500` más grave `0.88x`, `$1` más brillante `1.10x`).
  - `stackDepth > 1` genera hasta 4 voces secundarias desplazadas `17–28 ms` con atenuación progresiva y dispersión estéreo.
- **`playChipCascade(count)` / `playChipSweep()`**: Usados al duplicar (`2x`), repetir apuestas, deshacer o limpiar.
- **Música Lounge Procedural (`setMusicEnabled` / `setMusicVolume`)**:
  - Inactiva al arranque; scheduler lookahead (`120 ms` intervalo, `350 ms` ventana adelantada sobre `ctx.currentTime`) en progresión jazz de 8 compases (`Dm9 – G13 – Cmaj9 – A7b13 – Fmaj7 – Em7 – Dm7 – G9sus4`) a `82 BPM`.

---

## 10. Sistema de Guía Dinámica y Ayuda Contextual

- **`HelpTip`** (`src/components/HelpTooltip.tsx`): Botón `?` accesible que despliega popovers con título, explicación y consejo práctico; se cierra con `Esc` o clic externo.
- **`ContextHelpDrawer`**: Panel lateral derecho sincronizado automáticamente con la vista activa (`Mesa 3D`, `Analítica`, `Simulador`, `Administración`) con acceso directo a la guía completa y al recorrido guiado.
- **`GuidedTourBar`**: Recorrido interactivo de 6 pasos que navega automáticamente `activeTab` al módulo correspondiente mientras guía al usuario.
- **`GuideView`** (`src/components/GuideView.tsx`): Buscador y filtros por módulo, calculadora en tiempo real de pagos/probabilidades (38 casillas), 3 recetas de experimentos y lista de progreso persistida en `localStorage` (`roulette_lab_guide_checklist_v1`).

---

## 11. Seguridad, Validación e Invariantes del Sistema

Al modificar o extender el código, respeta siempre estas invariantes:
1. **SQL parametrizado**: Nunca interpolar variables en cadenas SQL dentro de `database.py`; usar exclusivamente `?`.
2. **Sin ejecución de shell**: Nunca cambiar `shell: false` en `server.ts` ni pasar argumentos provenientes del usuario a `spawn`.
3. **Lista blanca de rutas proxy**: Toda nueva ruta expuesta en `python_engine/server.py` debe registrarse explícitamente en `ALLOWED_API_PREFIXES` en `server.ts`.
4. **Cotas numéricas en servidor**: Mantener límites máximos en `/monte-carlo` (`250,000`), `/quick-spins` (`1,000`), `/backtest` (`120` sesiones × `3,000` giros) y tamaño de cuerpo (`2 MB`).
5. **Alineación física de la rueda**: Nunca alterar `AMERICAN_WHEEL` en un solo lado; mantener sincronizados `python_engine/roulette_core.py` y `src/types/roulette.ts`.

---

## 12. Pruebas, Depuración y Perfilado

### Verificación Rápida de Sintaxis y Tipos
```bash
# TypeScript y compilación Vite
npm run lint
npm run build

# Sintaxis Python
python3 -m py_compile python_engine/roulette_core.py python_engine/analytics.py python_engine/database.py python_engine/server.py
```

### Prueba Unitaria Rápida del Motor Python
```bash
python3 -c "
import sys; sys.path.insert(0, 'python_engine')
from roulette_core import AMERICAN_WHEEL, DEFAULT_CONFIG, RouletteSimulationEngine, evaluate_bets
from analytics import run_monte_carlo, run_strategy_backtest

assert len(AMERICAN_WHEEL) == 38 and len(set(AMERICAN_WHEEL)) == 38
eng = RouletteSimulationEngine(DEFAULT_CONFIG)
for e in ['physics', 'csprng', 'prng_mt', 'prng_lcg']:
    assert eng.spin_once({**DEFAULT_CONFIG, 'engine': e})['pocket'] in AMERICAN_WHEEL
assert evaluate_bets([{'type':'even_money','selection':'red','amount':100}], '00', 1, 5000, True)['total_return'] == 50.0
mc = run_monte_carlo({'num_spins': 10000, 'engine': 'prng_mt', 'seed': 123}, DEFAULT_CONFIG)
bt = run_strategy_backtest({'num_sessions': 10, 'spins_per_session': 100}, DEFAULT_CONFIG)
print('OK', mc['empirical_rtp_pct'], len(bt['results']))
"
```

### Inspección Local de Endpoints y SQLite
```bash
# Probar estado en vivo
curl -s http://127.0.0.1:3000/api/health
curl -s http://127.0.0.1:3000/api/state | python3 -m json.tool | head -n 40

# Inspeccionar sesiones en SQLite desde Python
python3 -c "import sqlite3; c=sqlite3.connect('data/roulette_lab.db'); print(c.execute('SELECT id, name, current_bankroll FROM sessions').fetchall())"
```

---

## 13. Recetas de Extensión

### Añadir una nueva estrategia de apuesta al Backtester
1. Agrega el identificador y nombre en `STRATEGY_LABELS` dentro de `python_engine/analytics.py`.
2. Implementa su cálculo de apuesta y actualización de estado en `_simulate_single_strategy_session`.
3. Añade la opción al arreglo `ALL_STRATEGIES` en `src/components/SimulatorView.tsx`.

### Añadir un nuevo motor generador (ej. Xoshiro256** o PCG64)
1. Implementa el generador y su soporte en `RouletteSimulationEngine._uniform` y `fast_batch_draw` (`python_engine/roulette_core.py`).
2. Agrégalo a la validación de `sanitize_config_update` en `python_engine/server.py`.
3. Registra el tipo en `EngineType` (`src/types/roulette.ts`) y en los selectores de `AdminView.tsx`, `SimulatorView.tsx` y `App.tsx`.

### Añadir una nueva prueba estadística (ej. Autocorrelación Lag-1)
1. Implementa la función matemática pura en `python_engine/analytics.py` e inclúyela en el diccionario retornado por `compute_session_analytics`.
2. Expón el campo en la interfaz `SessionAnalytics` (`src/types/roulette.ts`).
3. Renderízalo con formato `font-mono tabular-nums` y un `HelpTip` descriptivo en `src/components/AnalyticsView.tsx`.

---

## Créditos de Ingeniería

- **Desarrollador Principal y Arquitecto FullStack:** **Sebastian Alexander Pava Lombana**  
  *Ingeniero de Sistemas y Desarrollador de Software FullStack*
