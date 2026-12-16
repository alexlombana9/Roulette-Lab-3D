# Roulette Lab 3D

> **Laboratorio web interactivo en 3D para la simulación e investigación matemática, estadística y física de la ruleta americana real (`38` casillas: `0`, `00` y `1–36`), impulsado por un núcleo analítico en Python 3.11.**

![Python](https://img.shields.io/badge/Python-3.11%20stdlib-3776AB?style=flat-square)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square)
![Three.js](https://img.shields.io/badge/Three.js-WebGL%203D-000000?style=flat-square)
![SQLite](https://img.shields.io/badge/SQLite-Local%20DB-003B57?style=flat-square)
![TailwindCSS](https://img.shields.io/badge/Tailwind%20CSS-v4-06B6D4?style=flat-square)

---

## Tabla de Contenidos

1. [Acerca del Proyecto](#acerca-del-proyecto)
2. [Características Principales](#características-principales)
3. [Requisitos Previos](#requisitos-previos)
4. [Instalación y Ejecución Rápida](#instalación-y-ejecución-rápida)
5. [Guía Rápida de Módulos](#guía-rápida-de-módulos)
6. [Arquitectura General](#arquitectura-general)
7. [Documentación para Desarrolladores](#documentación-para-desarrolladores)
8. [Contribución](#contribución)
9. [Autor y Créditos](#autor-y-créditos)
10. [Aviso de Uso Científico](#aviso-de-uso-científico)

---

## Acerca del Proyecto

**Roulette Lab 3D** reproduce con rigor matemático y fidelidad visual una ruleta americana de casino (secuencia física exacta de Las Vegas, pagos reales de mesa y límites configurables) acoplada a un motor de ciencia de datos escrito en **Python 3.11**.

El objetivo es permitir a investigadores, estudiantes de probabilidad y desarrolladores:
- Contrastar generadores aleatorios modernos (**CSPRNG**) contra pseudoaleatorios deterministas (**Mersenne Twister**, **LCG 32-bit**) y un **motor de física rotacional** con deflectores e inclinación mecánica.
- Auditar la **Ley de los Grandes Números** en cientos de miles de giros Monte Carlo.
- Comprobar empíricamente el comportamiento, *drawdown* y tasa de quiebra de sistemas clásicos de progresión (**Martingala, Paroli, Fibonacci, D'Alembert, Labouchère, James Bond**) bajo límites reales de banca y mesa.
- Inyectar sesgos mecánicos controlados y medir cuántos giros requiere la prueba **Chi-cuadrado ($\chi^2$)** para detectarlos.

---

## Características Principales

- **Escena 3D Interactiva (Three.js PBR)**:
  - Rueda americana procedural completa: cuenco de caoba, pista superior, 8 diamantes deflectores, rotor giratorio con los 38 bolsillos en el orden exacto de Las Vegas, 38 trastes de latón, torreta central y bola de marfil.
  - Trayectoria de bola acoplada a la telemetría cinemática devuelta por Python.
  - 4 vistas de cámara suavizadas (`Mesa`, `Rueda`, `Cenital`, `Seguir Bola`), `OrbitControls` y modo inspección libre (`Ocultar Controles`).
- **Motor Científico en Python 3.11 (Cero dependencias externas de pip)**:
  - 4 motores intercambiables en vivo: `Física 3D`, `CSPRNG (secrets)`, `Mersenne Twister (semilla)` y `LCG 32-bit`.
  - Reglas reales de casino americano (`Pleno 35:1` a `Suertes Sencillas 1:1`, incluida la `Cesta 0-00-1-2-3` de `6:1` con `7.89%` de ventaja de la casa y la regla opcional **Surrender** de Atlantic City con `2.63%`).
- **Laboratorio de Analítica Estadística**:
  - Prueba de bondad de ajuste **Chi-cuadrado ($\chi^2$, $df = 37$)** con cálculo exacto del *p-valor*.
  - **Entropía de Shannon ($H$)**, **Prueba de Rachas Wald-Wolfowitz**, **Z-scores por casilla**, **Mapa de Calor Radial** en orden físico, **8 Octantes físicos** y **Histograma de Distancia Consecutiva** (detector de firma del crupier).
- **Simulador Masivo Monte Carlo y Backtester**:
  - Hasta `250,000` giros por corrida en Python con curva de convergencia RTP.
  - Comparativa simultánea de **7 estrategias** ejecutadas sobre exactamente las mismas secuencias de giros.
- **Panel de Administración Interna y Persistencia SQLite**:
  - Ajuste fino de física rotacional, inclinación mecánica visible en 3D (`Tilt`), inyector visual de sesgo por casilla o sector, gestión de sesiones etiquetadas en SQLite local y exportación directa en **CSV** y **JSON**.
- **Audio Web Polifónico + Música Lounge Opcional**:
  - Síntesis procedural Web Audio API de fichas de arcilla apiladas según profundidad y denominación, cascada (`2x` / `Repetir`), barrido (`Limpiar`), ticks de bola y música lounge jazz opcional con control de volumen independiente.
- **Guía Dinámica Integrada**:
  - Pestaña `Guía` con buscador, calculadora interactiva de pagos/probabilidades, lista de práctica, panel lateral de ayuda contextual y recorrido guiado de 6 pasos.

---

## Requisitos Previos

- **Node.js** `>= 20.x` (y `npm`)
- **Python** `>= 3.11` (solo utiliza la librería estándar; no requiere `pip install` ni entornos virtuales obligatorios)
- Navegador moderno con soporte **WebGL 2** y **Web Audio API**

---

## Instalación y Ejecución Rápida

```bash
# 1. Clonar el repositorio
git clone <URL_DEL_REPOSITORIO>
cd <CARPETA_DEL_PROYECTO>

# 2. Instalar dependencias del servidor bridge y frontend
npm install

# 3. Iniciar la aplicación completa (Express + Vite + Motor Python 3.11)
npm run dev
```

Al iniciar, el servidor estará disponible en:
- **Aplicación Web**: `http://localhost:3000`
- **Healthcheck del motor Python**: `http://localhost:3000/api/health`

### Variables de Entorno Opcionales
Puedes copiar `.env.example` a `.env` si deseas personalizar puertos:

| Variable | Predeterminado | Descripción |
| :--- | :---: | :--- |
| `PORT` | `3000` | Puerto público del servidor Express / interfaz web. |
| `PYTHON_ENGINE_PORT` | `8765` | Puerto interno local (`127.0.0.1`) del servicio Python 3.11. |
| `NODE_ENV` | `development` | Usar `production` junto con `npm run build && npm start`. |

### Compilación y Producción

```bash
npm run lint
npm run build
NODE_ENV=production npm start
```

---

## Guía Rápida de Módulos

| Sección | Función Principal |
| :--- | :--- |
| **Mesa 3D** | Jugar con el paño americano completo, controlar cámaras 3D, efectos polifónicos de fichas, música lounge y acumular giros rápidos (`+50 Muestra`). |
| **Analítica** | Auditar aleatoriedad con $\chi^2$, p-valor, Entropía, Rachas, Mapa Radial físico, 8 Octantes, distancia consecutiva y registro de telemetría. |
| **Simulador** | Correr simulaciones Monte Carlo (hasta `250,000` giros) y comparar 7 estrategias de progresión con trayectorias de banca y tasa de quiebra. |
| **Administración** | Cambiar motores Python, fijar semillas, calibrar física/inclinación, inyectar sesgos mecánicos, activar *Surrender* y gestionar sesiones SQLite. |
| **Guía** | Consultar manual interactivo con buscador, calculadora de probabilidades, lista de verificación y recorrido guiado de 6 pasos. |
| **Exportar Datos** | Descargar giros de sesión (`CSV`), historial de experimentos (`CSV`) o respaldo integral (`JSON`). |

---

## Arquitectura General

```text
Navegador (React 19 + Three.js 3D + Web Audio API)
        │  REST JSON / CSV (/api/*)
        ▼
Servidor Bridge (Express en puerto 3000 + Vite)
        │  HTTP interno localhost (127.0.0.1:8765)
        ▼
Motor Científico (Python 3.11: roulette_core, analytics, database, server)
        │  Sentencias SQL parametrizadas
        ▼
Base de Datos Local SQLite (data/roulette_lab.db)
```

---

## Documentación para Desarrolladores

Para profundizar en los detalles técnicos de implementación, consulta la documentación especializada del repositorio:

- **[`DEVELOPER_DOCS.md`](./DEVELOPER_DOCS.md)**: Referencia técnica completa para desarrolladores. Incluye:
  - Estructura detallada de módulos y responsabilidades.
  - Fórmulas matemáticas exactas (física rotacional, pozo gravitacional por inclinación, $\chi^2$ con gamma incompleta regularizada, Wald-Wolfowitz, Entropía de Shannon).
  - Esquema completo de **SQLite** e índices.
  - Contrato detallado de la **API REST** con ejemplos reales de *request* y *response* JSON.
  - Ciclo de vida de un giro 3D y alineación exacta de coordenadas UV ↔ rotor ↔ bola en **Three.js**.
  - Arquitectura del grafo **Web Audio API** (síntesis polifónica de fichas y scheduler de música lounge).
  - Invariantes de seguridad, depuración, pruebas automatizadas y guía para añadir nuevas estrategias o motores.
- **[`CONTRIBUTING.md`](./CONTRIBUTING.md)**: Estándares de código, flujo de ramas/PRs y checklist de verificación antes de contribuir.

---

## Contribución

Las contribuciones orientadas a mejorar los modelos físicos, incorporar nuevas pruebas estadísticas (por ejemplo, autocorrelación o pruebas espectrales sobre PRNGs), añadir estrategias al backtester o perfeccionar la escena 3D son bienvenidas. Consulta [`CONTRIBUTING.md`](./CONTRIBUTING.md) antes de abrir un Pull Request.

---

## Autor y Créditos

**Desarrollador Principal:** **Sebastian Alexander Pava Lombana**  
*Ingeniero de Sistemas y Desarrollador de Software FullStack*

Diseño integral de arquitectura FullStack, desarrollo del motor analítico y de simulación en Python 3.11, escena interactiva 3D en Three.js, interfaz de laboratorio en React/TypeScript, persistencia SQLite y motor de audio Web.

---

## Aviso de Uso Científico

Este software es una **herramienta académica y de simulación local** diseñada exclusivamente para el estudio de la probabilidad, la física aplicada, los algoritmos generadores y el análisis estadístico. No utiliza dinero real, no se conecta a plataformas de apuestas externas ni promueve el juego con dinero real.
