"""Autoprueba de la voz: Whisper, NeuTTS y el modelo simulados, sin red ni micrófono.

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
    dice, pedidos, habla = {"text": " Enciende la luz\n del cuarto. "}, [], 200

    def red(p: httpx.Request) -> httpx.Response:
        if p.url.path == "/inference":
            if dice is None:
                raise httpx.ConnectError("apagado")
            assert b'name="language"\r\n\r\nes' in p.content and b"RIFF" in p.content
            return httpx.Response(200, json=dice)
        if p.url.port == 8179:
            if habla is None:
                raise httpx.ConnectError("apagado")
            assert p.content.decode() == "Buenas noches, señor."
            return httpx.Response(habla, content=b"RIFF")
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

            for escrito, dicho in (
                ("Cuesta $1,250.50 y el dólar está en $18.40.", "Cuesta 1250 pesos con 50 centavos y el dólar está en 18 pesos con 40 centavos."),
                ("Son $1, $200.00, $50 MXN, $1,000,000 y $30 USD.", "Son un peso, 200 pesos, 50 pesos, 1000000 de pesos y 30 dólares."),
                ("Está en $18.4 o $18.4052.", "Está en 18 pesos con 40 centavos o 18 punto 4 0 5 2 pesos."),
                ("Debe $2.5 millones y US$1.", "Debe 2 punto 5 millones de pesos y un dólar."),
                ("Está a 3.5 km, a 1,250 m y a 0.05 de error. 12.", "Está a 3 punto 5 km, a 1250 m y a 0 punto 0 5 de error. 12."),
                ("A las 10:30 a.m. o a las 7:00 p. m. Abra SHParro.", "A las 10:30 a eme o a las 7:00 pe eme. Abra Shaparro."),
                ("En México, mexicanos de Oaxaca y mexiquenses. El mexicano es de Mexicali.", "En Méjico, mejicanos de oajaca y mejiquenses. El mejicano es de mejicali."),
                ("Tailscale ve a desktop-ci6j51e, iphone-13 y jarvis.", "Teilskeil ve a desktop ce, i, 6, jota, 5, 1, e, iphone-13 y Yarvis."),
                ("Sismo M 4.2, carta 1:50,000, 6.1 GB y UTC-6.", "Sismo magnitud 4 punto 2, carta 1 a 50000, 6 punto 1 gigas y UTC menos 6."),
                ("A 1,420 m s. n. m. La Ing. vio el No. 5 a las 11:30. No. 5 equipos.", "A 1420 metros sobre el nivel del mar La ingeniera vio el número 5 a las 11:30. No. 5 equipos."),
                ("El cemento, el 2026-12-31 y una noche exacta.", "El cemento, el 2026-12-31 y una noche exacta."),
                ("La IP es 127.0.0.1", "La IP es 127.0.0.1")):
                assert app._como_se_dice(escrito) == dicho, app._como_se_dice(escrito)
            r = await c.post("/api/hablar", json={"texto": "Buenas noches, señor."})
            assert (r.status_code, r.headers["content-type"], r.content) == (200, "audio/wav", b"RIFF")
            for texto in ("", "a" * 501):
                assert (await c.post("/api/hablar", json={"texto": texto})).status_code == 422
            for habla, estado in ((500, 502), (None, 503)):
                assert (await c.post("/api/hablar", json={"texto": "Buenas noches, señor."})).status_code == estado

            # Horas de silencio: cruzan la medianoche, callan a todos los equipos y «Probar» suena igual.
            habla = 200
            for cuerpo in ({"desde": "25:00", "hasta": "07:00"}, {"desde": "07:00", "hasta": "07:00"}, {"desde": "07:00"}):
                assert (await c.put("/api/platica/voz", json=cuerpo)).status_code == 422
            noche = {"desde": "22:00", "hasta": "07:00"}
            assert (await c.put("/api/platica/voz", json=noche)).json() == {"silencio": noche} == (await c.get("/api/platica/voz")).json()
            assert [app._en_silencio(h) for h in ("21:59", "22:00", "00:00", "06:59", "07:00")] == [False, True, True, True, False]
            await c.put("/api/platica/voz", json={"desde": "13:00", "hasta": "15:00"})
            assert [app._en_silencio(h) for h in ("12:59", "13:00", "15:00")] == [False, True, False]
            en_silencio, app._en_silencio = app._en_silencio, lambda _: True
            assert (await c.post("/api/hablar", json={"texto": "Buenas noches, señor."})).status_code == 204
            assert (await c.post("/api/hablar", json={"texto": "Buenas noches, señor.", "probar": True})).status_code == 200
            app._en_silencio = en_silencio
            assert (await c.put("/api/platica/voz", json=None)).json() == {"silencio": None} and not app._en_silencio("23:00")

            # Al modelo le llega el aviso solo si lo último se dictó.
            for marcas, avisa in (([True], True), ([None], False), ([True, None], False)):
                r = await c.post("/api/platica", json={"mensajes": [{"role": "user", "content": "hola", "voz": m} for m in marcas]})
                assert r.status_code == 200, r.text
                assert (pedidos[-1]["input"][-1] == {"role": "developer", "content": chat.POR_VOZ}) is avisa
    print("ok")


asyncio.run(main())
