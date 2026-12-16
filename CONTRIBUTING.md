# Guía de Contribución — Roulette Lab 3D

Gracias por tu interés en contribuir a **Roulette Lab 3D**. Este documento establece las pautas técnicas y el flujo recomendado para proponer mejoras en el motor analítico en Python, la escena 3D en Three.js o la interfaz React.

---

## Flujo de Trabajo

1. Crea una rama descriptiva desde `main`:
   ```bash
   git checkout -b feat/nombre-de-mejora
   ```
2. Realiza cambios enfocados y coherentes (evita mezclar refactors no relacionados en un mismo Pull Request).
3. Ejecuta las verificaciones obligatorias antes de hacer commit.
4. Abre un Pull Request describiendo el problema, la solución y cómo probar los cambios.

---

## Estándares de Código

### Python (`python_engine/`)
- Mantén compatibilidad con **Python 3.11** usando únicamente la **librería estándar** (para preservar instalación instantánea sin dependencias nativas frágiles).
- Usa *type hints* en funciones públicas y docstrings concisos.
- Todas las consultas a SQLite deben ser **parametrizadas (`?`)**.
- Valida rangos y tipos en `python_engine/server.py` antes de ejecutar simulaciones intensivas.

### TypeScript / React / Three.js (`src/`)
- Código tipado estrictamente (`npm run lint` sin errores ni `any` innecesarios).
- Usa Tailwind CSS v4 y `tabular-nums` (`font-mono tabular-nums`) para toda métrica numérica.
- En la escena 3D (`RouletteScene3D.tsx`):
  - No instancies `THREE.Vector3`/`Matrix4` dentro del loop de animación.
  - Libera siempre geometrías, materiales y texturas en el cleanup.
  - Mantén cero dependencias de archivos externos (`.glb`, `.png`, `.mp3`); todo activo debe ser procedural.
  - No apliques `backdrop-filter` sobre elementos superpuestos al canvas WebGL.

---

## Checklist Pre-PR

Antes de enviar tu Pull Request, asegúrate de que todos los comandos pasen sin errores:

```bash
npm run lint
npm run build
python3 -m py_compile python_engine/roulette_core.py python_engine/analytics.py python_engine/database.py python_engine/server.py
```

- [ ] No se añadieron bases de datos locales (`data/*.db`) ni archivos `.env` al commit.
- [ ] Si se agregó una ruta en Python, quedó registrada en `ALLOWED_API_PREFIXES` de `server.ts`.
- [ ] Si se agregó una funcionalidad visible para el usuario, se actualizó `GuideView.tsx` / `DEVELOPER_DOCS.md`.

---

## Mantenedor del Proyecto

**Sebastian Alexander Pava Lombana** — *Ingeniero de Sistemas y Desarrollador de Software FullStack* (Desarrollador Principal).
