"""La voz de JARVIS: convierte texto en WAV con NeuTTS, en 127.0.0.1:8179.

Corre aparte de la API, con su propio entorno, para que esta siga ligera. Lo llama /api/hablar (app.py).
El modelo y la voz están en ~/.local/share/jarvis-speech/, fuera de git. Instalación: CLAUDE.md, «Voz».
"""

import io
import wave
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import numpy as np
from neutts import NeuTTSMini

CARPETA = Path.home() / ".local/share/jarvis-speech"
GANANCIA = 2  # NeuTTS habla bajo: sus picos rondan 0.4

tts = NeuTTSMini(str(CARPETA / "model"), seed=0, telemetry=False)
tts.add_voice("jarvis", str(CARPETA / "voice.mtv"), (CARPETA / "voice.txt").read_text(encoding="utf-8").strip(), language="es")


class Hablar(BaseHTTPRequestHandler):
    timeout = 10  # atiende de uno en uno: que una conexión colgada no lo detenga

    def do_POST(self) -> None:
        texto = self.rfile.read(int(self.headers["Content-Length"])).decode()
        audio = tts.infer(texto, speaker="jarvis", language="es")
        b = io.BytesIO()
        with wave.open(b, "wb") as w:
            w.setparams((1, 2, tts.sample_rate, 0, "NONE", ""))
            w.writeframes((np.clip(audio * GANANCIA, -1, 1) * 32767).astype("<i2").tobytes())
        self.send_response(200)
        self.send_header("Content-Type", "audio/wav")
        self.send_header("Content-Length", str(b.tell()))
        self.end_headers()
        self.wfile.write(b.getvalue())

    def log_message(self, *_) -> None:
        """Sin una línea por frase en el registro."""


HTTPServer(("127.0.0.1", 8179), Hablar).serve_forever()
