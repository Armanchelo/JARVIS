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

**Windows** (nativo, sin WSL; ya probado así)
```powershell
winget install --id CaddyServer.Caddy -e
winget install --id GitHub.cli -e
winget install --id Python.Python.3.14 -e   # solo si no hay Python 3.11+ (revisa con: py -0)
```
- Windows no tiene `sudo`, y nada de esto lo necesita.
- winget agrega `caddy` al PATH, pero las terminales que ya estaban abiertas no lo ven. Hay que abrir una terminal nueva o reiniciar VS Code. Mientras tanto, se puede usar la ruta completa: `$env:LOCALAPPDATA\Microsoft\WinGet\Packages\CaddyServer.Caddy_Microsoft.Winget.Source_8wekyb3d8bbwe\caddy.exe`.
- **No toques** la energía, la suspensión ni otras configuraciones de Windows. Esa computadora no es el servidor.

## 2. Clonar los proyectos

Ambos repos deben quedar en `~/Projects/`, porque el `Caddyfile` los busca ahí:

```bash
gh auth login                      # una sola vez, como el usuario Armanchelo
mkdir -p ~/Projects && cd ~/Projects
gh repo clone Armanchelo/JARVIS
gh repo clone Armanchelo/SHParro
```

Sin SHParro, todo funciona excepto `/shparro/` y la sección SHParro de la portada.

**Windows:** la carpeta no tiene que estar en `~/Projects`. Basta con que JARVIS y SHParro estén juntos dentro de una carpeta llamada `Projects`, por ejemplo `C:\python\2026\JARVIS\Projects\{JARVIS,SHParro}`. Al correr Caddy, `HOME` debe apuntar a la carpeta **que contiene** `Projects` (ver el paso 4).

## 3. Entorno de Python

```bash
cd ~/Projects/JARVIS
python3 -m venv .venv
.venv/bin/pip install -r api/requirements.txt
```

**Windows (PowerShell):**
```powershell
cd <carpeta>\Projects\JARVIS
py -m venv .venv
.venv\Scripts\pip install -r api\requirements.txt
```

Las versiones están fijas en `api/requirements.txt` (ahí dice cómo actualizarlas). GitHub corre las pruebas en cada push, en Linux y Windows (`.github/workflows/tests.yml`).

`api/.env` no está en git. Solo hace falta para la plática (`MODEL_API_KEY`, ver `api/.env.example`); lo demás funciona sin él. El dueño lo crea a mano en cada equipo. La API lo lee al arrancar, también en Windows. Nunca se sube a git.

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

- Los cambios en `public/` se ven al recargar el navegador. Caddy manda `Cache-Control: no-cache`, así que no hace falta Ctrl+Shift+R.
- Los cambios al `Caddyfile` requieren reiniciar Caddy (Ctrl+C y volver a correrlo).
- La vista del servidor (`/api/sistema`) muestra la computadora donde corre la API, con su nombre. En Windows no hay temperaturas ni salud de la batería. En macOS los valores salen en 0.

### Correr JARVIS en Windows

Cada comando va en **su propia terminal** de PowerShell. Uvicorn y Caddy se quedan corriendo y ocupan la terminal, así que si pegas los dos bloques juntos, Caddy nunca arranca.

```powershell
# Terminal 1: backend
cd <carpeta>\Projects\JARVIS\api
..\.venv\Scripts\uvicorn app:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2 (otra terminal): servidor web. HOME = la carpeta que contiene Projects
cd <carpeta>\Projects\JARVIS
$env:HOME = 'C:/python/2026/JARVIS'; caddy run --config Caddyfile --adapter caddyfile
```

Así el `Caddyfile` funciona sin cambios. Escribe `HOME` con diagonales normales (`/`).

**Notas para Claude en Windows:**
- Si el dueño va a correr los servidores en sus terminales, **no dejes otra copia corriendo en segundo plano**. Windows permite que dos procesos escuchen en el mismo puerto, y las peticiones pueden llegar a la copia vieja. Parecerá que `--reload` no aplica los cambios. Para ver quién ocupa los puertos:
  `Get-NetTCPConnection -LocalPort 8000,8080 -State Listen | Select LocalPort, OwningProcess`
- Si un cambio en `api/app.py` no aparece, detén uvicorn (Ctrl+C) y vuelve a correrlo.
- Usa `curl.exe` (no `curl`, que en PowerShell es otro comando) o Git Bash para probar: `curl.exe 127.0.0.1:8080/api/salud`.

### Probar desde el iPhone

El link de Tailscale (https://jarvis.taile903b4.ts.net/) siempre abre el **servidor**, no la computadora de desarrollo. Para ver ahí un cambio, hay que subirlo y actualizar el servidor (paso 5). En la computadora de desarrollo no se instala ni se publica nada con Tailscale, salvo que el dueño lo pida.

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
   - Si cambió `api/speak.py`: `systemctl --user restart jarvis-speech`
   - Si cambió `api/requirements.txt`: primero `.venv/bin/pip install -r api/requirements.txt`, luego el reinicio.
   - Si cambió el `Caddyfile`: `systemctl --user reload jarvis-web`
   - Los archivos de `public/` no requieren nada más.

Para SHParro es lo mismo: `git pull` en `~/Projects/SHParro` del servidor.

## Checklist para Claude

- [ ] Programas instalados: git, gh, Python 3.11+, Caddy. En Windows, con winget y sin WSL.
- [ ] `gh auth login` hecho. JARVIS y SHParro clonados en `~/Projects/` (en Windows, juntos dentro de una carpeta `Projects`).
- [ ] `.venv` creado y dependencias instaladas.
- [ ] Backend y Caddy corriendo, cada uno en su terminal (en Windows con `$env:HOME`). `curl 127.0.0.1:8080/api/salud` responde.
- [ ] Solo hay una copia de cada servidor escuchando en 8000 y 8080.
- [ ] La portada abre en http://127.0.0.1:8080/ (y `/shparro/` si se clonó).
- [ ] No se tocó nada exclusivo del servidor (systemd, tailscale serve, suspensión).
