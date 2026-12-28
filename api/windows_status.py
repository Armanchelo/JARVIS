"""Estado del equipo cuando JARVIS corre en Windows. Misma forma que `_sistema` en app.py.

Lo que Windows no da sin permisos de administrador (temperaturas, salud de la batería) va en None.
"""
import ctypes
import json
import os
import re
import shutil
import socket
import subprocess
import time
from ctypes import wintypes


class _Memoria(ctypes.Structure):
    _fields_ = [("tamano", wintypes.DWORD), ("carga", wintypes.DWORD)] + [
        (n, ctypes.c_ulonglong) for n in ("total", "disponible", "x1", "x2", "x3", "x4", "x5")]


class _Paginacion(ctypes.Structure):
    _fields_ = [("tamano", wintypes.DWORD), ("reservado", wintypes.DWORD),
                ("total", ctypes.c_size_t), ("usada", ctypes.c_size_t), ("pico", ctypes.c_size_t)]


class _Energia(ctypes.Structure):
    _fields_ = [(n, ctypes.c_ubyte) for n in ("conectada", "bandera", "porcentaje", "ahorro")] + [
        ("restante", wintypes.DWORD), ("completa", wintypes.DWORD)]


def _correr(*cmd: str, codificacion: str = "utf-8") -> str:
    try:
        return subprocess.run(cmd, capture_output=True, encoding=codificacion, errors="replace", timeout=3).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""


def _swap() -> tuple[int, int]:
    """Total y usado de los archivos de paginación, en páginas de memoria."""
    suma = [0, 0]

    @ctypes.WINFUNCTYPE(wintypes.BOOL, ctypes.c_void_p, ctypes.POINTER(_Paginacion), wintypes.LPCWSTR)
    def sumar(_, info, __):
        suma[0] += info.contents.total
        suma[1] += info.contents.usada
        return True

    ctypes.windll.kernel32.K32EnumPageFilesW(sumar, None)
    return suma[0], suma[1]


def _uso_cpu() -> float:
    """Fracción ocupada del procesador durante un tercio de segundo."""
    def tiempos() -> tuple[int, int]:
        t = [wintypes.FILETIME() for _ in range(3)]  # ocioso, núcleo (incluye el ocioso) y usuario
        ctypes.windll.kernel32.GetSystemTimes(*map(ctypes.byref, t))
        ocioso, nucleo, usuario = ((x.dwHighDateTime << 32) + x.dwLowDateTime for x in t)
        return ocioso, nucleo + usuario
    o1, t1 = tiempos()
    time.sleep(.33)
    o2, t2 = tiempos()
    return round(1 - (o2 - o1) / (t2 - t1), 3) if t2 > t1 else 0.0


def leer_wifi(texto: str) -> dict | None:
    """Lee `netsh wlan show interfaces`, en español o en inglés."""
    red = re.search(r"^\s*SSID\s*:\s*(.+?)\s*$", texto, re.M)
    senal = re.search(r":\s*(\d+)%", texto)
    canal = re.search(r"^\s*(?:Canal|Channel)\s*:\s*(\d+)", texto, re.M)
    if not (red and senal):
        return None
    return {"red": red[1], "senal_pct": int(senal[1]),
            "banda": ("5 GHz" if int(canal[1]) > 14 else "2.4 GHz") if canal else None}


def _tailscale() -> bool:
    exe = shutil.which("tailscale") or os.path.expandvars(r"%ProgramFiles%\Tailscale\tailscale.exe")
    try:
        return json.loads(_correr(exe, "status", "--json"))["BackendState"] == "Running"
    except (ValueError, KeyError, TypeError):
        return False


def _caddy() -> bool:
    try:
        socket.create_connection(("127.0.0.1", 8080), timeout=1).close()
        return True
    except OSError:
        return False


def leer() -> dict:
    k = ctypes.windll.kernel32
    k.GetTickCount64.restype = ctypes.c_ulonglong
    mem = _Memoria(tamano=ctypes.sizeof(_Memoria))
    k.GlobalMemoryStatusEx(ctypes.byref(mem))
    energia = _Energia()
    k.GetSystemPowerStatus(ctypes.byref(energia))
    swap_total, swap_usada = _swap()
    pagina = 4096  # x64 y ARM64
    disco = shutil.disk_usage("/")
    return {
        "encendido_seg": k.GetTickCount64() // 1000,
        "memoria": {"total": mem.total, "disponible": mem.disponible,
                    "swap_total": swap_total * pagina, "swap_usada": swap_usada * pagina,
                    "zram_datos": None, "zram_comprimido": None},
        "cpu": {"uso": _uso_cpu(), "nucleos": os.cpu_count(), "temp_c": None},
        "disco": {"total": disco.total, "usado": disco.used, "temp_c": None},
        # 255 es "desconocido": un equipo sin batería.
        "bateria": None if energia.porcentaje > 100 else {
            "porcentaje": energia.porcentaje, "conectada": energia.conectada == 1,
            "conservacion": None, "salud": None},
        "wifi": leer_wifi(_correr("netsh", "wlan", "show", "interfaces", codificacion="oem")),
        "servicios": {"Web (Caddy)": _caddy(), "API": True, "Tailscale": _tailscale()},
    }


if __name__ == "__main__":  # autoprueba: python windows_status.py
    _es = " SSID   : Casa 5\n BSSID  : d8:21\n Canal  : 52\n Se\ufffdal  : 82% \n"
    assert leer_wifi(_es) == {"red": "Casa 5", "senal_pct": 82, "banda": "5 GHz"}
    assert leer_wifi(" SSID : x\n Channel : 6\n Signal : 40%\n")["banda"] == "2.4 GHz"
    assert leer_wifi("No hay interfaz") is None
    if os.name == "nt":
        _d = leer()
        assert 0 < _d["memoria"]["disponible"] < _d["memoria"]["total"] and 0 <= _d["cpu"]["uso"] <= 1
        assert _d["memoria"]["swap_usada"] <= _d["memoria"]["swap_total"] and _d["encendido_seg"] > 0
    print("ok")
