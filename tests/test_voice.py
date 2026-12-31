"""Autoprueba de la voz a texto: Whisper y el modelo simulados, sin red ni micrófono.

    python tests/test_voice.py
"""

import array
import asyncio
import io
import json
import math
import os
import sys
import tempfile
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "api"))
import httpx

import app
import chat

os.environ["MODEL_API_KEY"] = "prueba"
app.DB_PATH = Path(tempfile.mkdtemp()) / "prueba.db"


def wav(segundos: float, volumen: int, hz: int = 16000) -> bytes:
    b = io.BytesIO()
    with wave.open(b, "wb") as w:
        w.setparams((1, 2, hz, 0, "NONE", ""))
        w.writeframes(array.array("h", (int(volumen * math.sin(i / 5)) for i in range(int(segundos * hz)))).tobytes())
    return b.getvalue()


async def main() -> None:
    dice, pedidos = {"text": " Enciende la luz\n del cuarto. "}, []

    def red(p: httpx.Request) -> httpx.Response:
        if p.url.path == "/inference":
            if dice is None:
                raise httpx.ConnectError("apagado")
            assert b'name="language"\r\n\r\nes' in p.content and b"RIFF" in p.content
            return httpx.Response(200, json=dice)
        pedidos.append(json.loads(p.content))
        return httpx.Response(200, json={"output": [{"type": "message", "content": [{"type": "output_text", "text": "¿Cuál luz?"}]}],
                                         "usage": {"input_tokens": 1, "output_tokens": 1}})

    async with app.lifespan(app.app):
        app.client = httpx.AsyncClient(transport=httpx.MockTransport(red))
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app.app), base_url="http://x") as c:
            async def voz(cuerpo: bytes) -> tuple:
                r = await c.post("/api/voz", content=cuerpo)
                return r.status_code, r.json()

            assert await voz(wav(2, 5000)) == (200, {"texto": "Enciende la luz del cuarto."})
            assert (await voz(wav(2, 60)))[0] == 422  # silencio: ni se le pregunta a Whisper
            assert (await voz(wav(.2, 5000)))[0] == 422  # un golpe no es voz
            assert (await voz(wav(16, 5000)))[0] == 413
            assert (await voz(wav(2, 5000, 8000)))[0] == 415
            assert (await voz(b"no es audio"))[0] == 415 and (await voz(b""))[0] == 415
            dice = {"text": "[MÚSICA]"}
            assert (await voz(wav(2, 5000)))[0] == 422
            dice = {"error": "x"}
            assert (await voz(wav(2, 5000)))[0] == 502
            dice = None
            assert (await voz(wav(2, 5000)))[0] == 503

            # Al modelo le llega el aviso solo si lo último se dictó.
            for marcas, avisa in (([True], True), ([None], False), ([True, None], False)):
                r = await c.post("/api/platica", json={"mensajes": [{"role": "user", "content": "hola", "voz": m} for m in marcas]})
                assert r.status_code == 200, r.text
                assert (pedidos[-1]["input"][-1] == {"role": "developer", "content": chat.POR_VOZ}) is avisa
    print("ok")


asyncio.run(main())
