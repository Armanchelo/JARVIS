"""Arma la animación de inicio de la tablet:  python android/boot/build.py EDGE  ->  android/build/bootanimation.zip

Los cuadros van girados a la derecha: la tablet se cuelga horizontal, pero Android dibuja el inicio en vertical.
"""
import io, subprocess, sys, tempfile, zipfile
from pathlib import Path
from PIL import Image

LADO, COLUMNAS, ENTRADA, CICLO = 560, 8, 24, 36   # como en frames.html
aqui = Path(__file__).resolve().parent
sale = aqui.parent / 'build/bootanimation.zip'
sale.parent.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    foto = Path(tmp) / 'hoja.png'
    subprocess.run([sys.argv[1], '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files',
                    f'--user-data-dir={tmp}/perfil', f'--screenshot={foto}', f'--window-size={LADO * COLUMNAS},{LADO * 8}',
                    '--virtual-time-budget=5000', (aqui / 'frames.html').as_uri()], check=True, capture_output=True, timeout=60)
    hoja = Image.open(foto).convert('RGB')
    hoja.load()
with zipfile.ZipFile(sale, 'w', zipfile.ZIP_STORED) as z:   # Android exige el zip sin comprimir
    z.writestr('desc.txt', f'{LADO} {LADO} 15\nc 1 0 part0\np 0 0 part1\n')
    for i in range(ENTRADA + CICLO):
        x, y = i % COLUMNAS * LADO, i // COLUMNAS * LADO
        b = io.BytesIO()
        hoja.crop((x, y, x + LADO, y + LADO)).transpose(Image.Transpose.ROTATE_270).save(b, 'PNG', optimize=True)
        z.writestr(f'part{int(i >= ENTRADA)}/{i:03}.png', b.getvalue())
hoja.save(aqui.parent / 'build/boot-sheet.png')
print(sale, sale.stat().st_size // 1024, 'KB')
