"""Saca los eventos de un calendario iCal. La API lo corre aparte: `python calendar_feed.py <archivo> <desde> <hasta>`.

Aparte por lo mismo que extract.py: un calendario de años puede gastar mucha memoria. Las horas salen en
la zona de este equipo; `fin` de un evento de todo el día es su último día, no el siguiente como en iCal.
"""

import sys
from datetime import date, datetime, timedelta
from pathlib import Path

import extract


def eventos(ruta: Path, desde: date, hasta: date) -> list[dict]:
    import recurring_ical_events
    from icalendar import Calendar
    salida = []
    for e in recurring_ical_events.of(Calendar.from_ical(ruta.read_bytes())).between(desde, hasta):
        if str(e.get("STATUS", "")).upper() == "CANCELLED":
            continue
        inicio, fin = e.start, e.end
        todo_el_dia = not isinstance(inicio, datetime)
        if todo_el_dia:
            fin = max(inicio, fin - timedelta(days=1))
        else:  # sin zona es la hora local
            inicio, fin = (x.astimezone().replace(tzinfo=None) for x in (inicio, fin))
        salida.append({"titulo": str(e.get("SUMMARY", "")).strip()[:300] or "Sin título", "lugar": str(e.get("LOCATION", "")).strip()[:300],
                       "inicio": inicio.isoformat(), "fin": fin.isoformat(), "todo_el_dia": todo_el_dia})
    return sorted(salida, key=lambda x: (x["inicio"], x["fin"]))


if __name__ == "__main__":
    extract.correr(lambda: {"eventos": eventos(Path(sys.argv[1]), *map(date.fromisoformat, sys.argv[2:4]))})
