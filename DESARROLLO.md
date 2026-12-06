# Trabajar en JARVIS desde otra computadora

Guía para preparar una computadora de **desarrollo**, para que Claude (o el dueño) la siga paso a paso. Lee también `CLAUDE.md`: explica la arquitectura y el proyecto completo.

## Antes de empezar: qué es servidor y qué es desarrollo

- **El servidor es la laptop `jarvis`** (Fedora, siempre prendida). Sirve https://jarvis.taile903b4.ts.net/ con sus datos reales en `data/jarvis.db`.
- **Esta otra computadora es solo para programar y probar.** Aquí JARVIS se corre a mano, en `http://127.0.0.1:8080`, con una base de datos propia que empieza vacía.

En la computadora de desarrollo **no** hagas lo siguiente. Es exclusivo del servidor y lo describe `CLAUDE.md`:
- No instales los servicios de `systemd/` ni actives *linger*.
- No ejecutes `tailscale serve`, porque el nombre `jarvis` ya es de la laptop.
- No desactives la suspensión ni cambies la tapa o el modo conservación de batería.
- No copies `data/jarvis.db` del servidor, salvo que el dueño lo pida. Contiene sus datos personales.

El dueño habla español: responde en español. Los comandos con `sudo` se le dan listos para copiar y él los ejecuta.

## 1. Programas necesarios

| Programa | Para qué |
|---|---|
| git y GitHub CLI (`gh`) | Clonar y subir cambios. Los repos son privados: se requiere `gh auth login`. |
| Python 3.11 o mayor | Backend (FastAPI). |
| Caddy 2 | Servidor web: sirve `public/` y `/shparro/`, y redirige `/api/*` al backend. |

Antes de instalar, revisa qué ya existe (`git --version`, `gh --version`, `python3 --version`, `caddy version`). Instala solo lo que falte:

**Fedora**
```bash
sudo dnf install git gh python3 python3-pip caddy
```

**Ubuntu / Debian**
```bash
sudo apt install git gh python3 python3-venv python3-pip caddy
```
Si `apt` no encuentra `gh` o `caddy`, sigue las instrucciones oficiales: https://cli.github.com y https://caddyserver.com/docs/install.
Ubuntu activa automáticamente un servicio `caddy` del sistema que ocupa el puerto 80. No estorba, pero puedes apagarlo con `sudo systemctl disable --now caddy`.

**macOS** (con Homebrew)
```bash
brew install git gh python caddy
```

**Windows:** usa WSL (Ubuntu) y sigue los pasos de Ubuntu. El `Caddyfile` usa rutas tipo `$HOME/Projects/...`, así que en Windows nativo no funciona sin cambios.

## 2. Clonar los proyectos

Ambos repos deben quedar en `~/Projects/`, porque el `Caddyfile` los busca ahí:

```bash
gh auth login                      # una sola vez, como el usuario TheCodingStudent
mkdir -p ~/Projects && cd ~/Projects
gh repo clone TheCodingStudent/JARVIS
gh repo clone TheCodingStudent/SHParro
```

Sin SHParro, todo funciona excepto `/shparro/` y el monitor izquierdo de la vista de herramientas.

## 3. Entorno de Python

```bash
cd ~/Projects/JARVIS
python3 -m venv .venv
.venv/bin/pip install -r api/requirements.txt
```

`api/.env` no está en git. Hoy no hace falta, porque ninguna API externa usa clave. Si algún día hay claves, el dueño las copia a mano desde el servidor. Nunca se suben a git.

## 4. Correr JARVIS

Abre dos terminales:

```bash
# Terminal 1: backend (se reinicia solo al guardar cambios)
cd ~/Projects/JARVIS/api
../.venv/bin/uvicorn app:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2: servidor web
cd ~/Projects/JARVIS
caddy run --config Caddyfile --adapter caddyfile
```

Abre http://127.0.0.1:8080/. La base de datos `data/jarvis.db` se crea sola la primera vez.

Comprobación rápida:
```bash
curl 127.0.0.1:8080/api/salud
```

- Los cambios en `public/` se ven al recargar el navegador. Si no aparecen, usa Ctrl+Shift+R.
- Los cambios al `Caddyfile` requieren reiniciar Caddy (Ctrl+C y volver a correrlo).
- La vista del servidor (`/api/sistema`) lee datos de Linux (`/proc`, `/sys`, `iw`). En otra máquina algunos valores saldrán vacíos o distintos. Es normal.

## 5. Subir cambios y actualizar el servidor

1. En la computadora de desarrollo:
   ```bash
   git add -A && git commit -m "..." && git push
   ```
2. En la laptop `jarvis` (el servidor):
   ```bash
   cd ~/Projects/JARVIS && git pull
   ```
   - Si cambió `api/app.py`: `systemctl --user restart jarvis-api`
   - Si cambió `api/requirements.txt`: primero `.venv/bin/pip install -r api/requirements.txt`, luego el reinicio.
   - Si cambió el `Caddyfile`: `systemctl --user reload jarvis-web`
   - Los archivos de `public/` no requieren nada más.

Para SHParro es lo mismo: `git pull` en `~/Projects/SHParro` del servidor.

## Checklist para Claude

- [ ] Programas instalados: git, gh, Python 3.11+, Caddy.
- [ ] `gh auth login` hecho; JARVIS y SHParro clonados en `~/Projects/`.
- [ ] `.venv` creado y dependencias instaladas.
- [ ] Backend y Caddy corriendo; `curl 127.0.0.1:8080/api/salud` responde.
- [ ] La portada abre en http://127.0.0.1:8080/ (y `/shparro/` si se clonó).
- [ ] No se tocó nada exclusivo del servidor (systemd, tailscale serve, suspensión).
