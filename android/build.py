"""Compila la app de la tablet sin Gradle.

python android/build.py URL SDK JDK LLAVE   ->  android/build/jarvis.apk
SDK: carpeta con android-7.1.1/ y android-14/ (platform-25_r03 y build-tools_r34).
LLAVE: .jks; se crea si no existe. Guárdala fuera de git: sin ella no se puede actualizar la app instalada.
"""
import shutil, subprocess, sys, zipfile
from pathlib import Path
from xml.sax.saxutils import escape

url, sdk, jdk, llave = sys.argv[1], *map(Path, sys.argv[2:5])
if not url.startswith(('https://', 'http://')):
    sys.exit('La URL debe empezar con https:// (http:// solo para pruebas)')
aqui = Path(__file__).resolve().parent
sale, jar, bt = aqui / 'build', sdk / 'android-7.1.1/android.jar', sdk / 'android-14'
clave = ['--ks-pass', 'pass:jarvis']   # la protección es que el archivo no salga de la computadora


def corre(*a):
    subprocess.run([str(x) for x in a], check=True)


shutil.rmtree(sale, ignore_errors=True)
(sale / 'res/values').mkdir(parents=True)
(sale / 'res/values/strings.xml').write_text(f'<resources><string name="url">{escape(url)}</string></resources>', encoding='utf-8')
if not llave.exists():
    corre(jdk / 'bin/keytool', '-genkeypair', '-keystore', llave, '-storepass', 'jarvis', '-alias', 'jarvis',
          '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=JARVIS')
for i, res in enumerate((aqui / 'res', sale / 'res')):
    corre(bt / 'aapt2', 'compile', '--dir', res, '-o', sale / f'{i}.zip')
corre(bt / 'aapt2', 'link', '-I', jar, '--manifest', aqui / 'AndroidManifest.xml', '--java', sale, '--min-sdk-version', '25',
      '--target-sdk-version', '25', '--version-code', '1', '--version-name', '1', '-o', sale / 'base.apk', sale / '0.zip', sale / '1.zip')
corre(jdk / 'bin/javac', '-encoding', 'utf-8', '-source', '8', '-target', '8', '-Xlint:-options', '-bootclasspath', jar,
      '-cp', bt / 'core-lambda-stubs.jar', '-d', sale / 'clases', *aqui.glob('*.java'), sale / 'mx/jarvis/panel/R.java')
java = jdk / 'bin/java'
corre(java, '-cp', bt / 'lib/d8.jar', 'com.android.tools.r8.D8', '--min-api', '25', '--lib', jar, '--output', sale,
      *(sale / 'clases').rglob('*.class'))
with zipfile.ZipFile(sale / 'base.apk', 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(sale / 'classes.dex', 'classes.dex')
corre(bt / 'zipalign', '4', sale / 'base.apk', sale / 'jarvis.apk')
corre(java, '-jar', bt / 'lib/apksigner.jar', 'sign', '--ks', llave, *clave, sale / 'jarvis.apk')
print(sale / 'jarvis.apk')
