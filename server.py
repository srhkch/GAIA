#!/usr/bin/env python3
"""Nähe: die nächsten Sterne, Sonne in der Mitte.

Eine ADQL-Abfrage an das Gaia-Archiv, danach lokal unter cache/.
Wo jeder Stern sitzt, rechnet static/sketch.js.
"""

from __future__ import annotations

import csv
import json
import subprocess
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import StringIO
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
CACHE_PATH = ROOT / "cache" / "stars.json"
PORT = 8793
VERSION = 2
AIP = "https://gaia.aip.de/tap/async"

# Sterne näher als 12,5 pc mit verlässlicher Astrometrie.
# Gaia@AIP, weil die anonyme ESA-Abfrage nach 60 Sekunden abbricht.
QUERY = """
SELECT
  source_id, ra, dec, parallax, pmra, pmdec,
  radial_velocity, phot_g_mean_mag, bp_rp
FROM gaiadr4.gaia_source
WHERE parallax >= 80
  AND parallax_over_error > 10
  AND unreliable_astrometry = 'false'
  AND phot_g_mean_mag IS NOT NULL
""".strip()

NAMED = {
    "5853498713190525696": "Proxima Centauri",
    "4472832822427129472": "Barnard's Star",
    "3864972938605115520": "Wolf 359",
    "762815470562110464": "Lalande 21185",
    "4075141768785646848": "Ross 154",
    "1926461164913660160": "Ross 248",
    "5164707970261890560": "Epsilon Eridani",
    "6553614253923452800": "Lacaille 9352",
    "3796072592206250624": "Ross 128",
    "1872046609345556480": "61 Cygni A",
    "1872046574983497216": "61 Cygni B",
    "6412595290592307840": "Epsilon Indi",
    "2452378776434477184": "Tau Ceti",
}

LOCK = threading.Lock()
STATE = {
    "version": VERSION,
    "ready": False,
    "error": "",
    "stars": [],
}


def curl(args: list[str], timeout: int) -> subprocess.CompletedProcess:
    completed = subprocess.run(
        ["curl", "-sS", "-m", str(timeout), *args],
        capture_output=True,
    )
    if completed.returncode != 0:
        detail = completed.stderr.decode("utf-8", "replace").strip()
        raise RuntimeError(detail or "Could not reach Gaia@AIP")
    return completed


def header_value(blob: str, name: str) -> str:
    prefix = name.lower() + ":"
    for line in blob.splitlines():
        if line.lower().startswith(prefix):
            return line.split(":", 1)[1].strip()
    return ""


def curl_csv(query: str) -> str:
    started = curl(
        [
            "-D",
            "-",
            "-o",
            "/dev/null",
            "-X",
            "POST",
            AIP,
            "-H",
            "User-Agent: naehe/0.1",
            "--data-urlencode",
            "REQUEST=doQuery",
            "--data-urlencode",
            "LANG=ADQL",
            "--data-urlencode",
            "FORMAT=csv",
            "--data-urlencode",
            "queue=5m",
            "--data-urlencode",
            "PHASE=RUN",
            "--data-urlencode",
            "QUERY=" + query,
        ],
        timeout=60,
    )
    job = header_value(started.stdout.decode("utf-8", "replace"), "location")
    if not job.startswith("https://gaia.aip.de/tap/async/"):
        raise RuntimeError("Gaia@AIP did not accept the query")
    phase = ""
    for _ in range(80):
        phase = curl([job + "/phase"], timeout=30).stdout.decode().strip()
        if phase in {"COMPLETED", "ERROR", "ABORTED"}:
            break
        time.sleep(3)
    if phase != "COMPLETED":
        raise RuntimeError(f"Query ended: {phase or 'timed out'}")
    text = curl([job + "/results/result"], timeout=120).stdout.decode("utf-8")
    if not text.lstrip().lower().startswith("source_id"):
        raise RuntimeError(text[:240].strip() or "Empty reply from the archive")
    return text


def num(value: str):
    value = (value or "").strip()
    if not value or value.lower() == "null":
        return None
    return float(value)


def assign_names(stars: list[dict]) -> None:
    for star in stars:
        star["name"] = NAMED.get(star["id"], "")


def parse_stars(text: str) -> list[dict]:
    rows = list(csv.DictReader(StringIO(text)))
    stars = []
    for row in rows:
        parallax = num(row.get("parallax"))
        ra = num(row.get("ra"))
        dec = num(row.get("dec"))
        mag = num(row.get("phot_g_mean_mag"))
        if parallax is None or ra is None or dec is None or mag is None:
            continue
        if parallax < 80:
            continue
        stars.append(
            {
                "id": (row.get("source_id") or "").strip(),
                "ra": round(ra, 6),
                "dec": round(dec, 6),
                "parallax": round(parallax, 3),
                "pmra": None if num(row.get("pmra")) is None else round(num(row["pmra"]), 3),
                "pmdec": None if num(row.get("pmdec")) is None else round(num(row["pmdec"]), 3),
                "rv": None if num(row.get("radial_velocity")) is None else round(num(row["radial_velocity"]), 2),
                "g": round(mag, 3),
                "bpRp": None if num(row.get("bp_rp")) is None else round(num(row["bp_rp"]), 3),
                "name": "",
            }
        )
    stars.sort(key=lambda star: star["parallax"], reverse=True)
    assign_names(stars)
    return stars


def save_cache(stars: list[dict]) -> None:
    CACHE_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {"version": VERSION, "stars": stars}
    temporary = CACHE_PATH.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))
    temporary.replace(CACHE_PATH)


def load_cache() -> bool:
    if not CACHE_PATH.exists():
        return False
    try:
        saved = json.loads(CACHE_PATH.read_text())
    except (OSError, json.JSONDecodeError):
        return False
    if saved.get("version") != VERSION or not saved.get("stars"):
        return False
    STATE["stars"] = saved["stars"]
    STATE["ready"] = True
    STATE["error"] = ""
    return True


def fetch() -> None:
    try:
        stars = parse_stars(curl_csv(QUERY))
        if len(stars) < 10:
            raise RuntimeError("Too few stars from the archive")
        save_cache(stars)
        with LOCK:
            STATE["stars"] = stars
            STATE["ready"] = True
            STATE["error"] = ""
    except Exception as err:  # noqa: BLE001 — dem Browser den Grund zeigen
        with LOCK:
            STATE["ready"] = False
            STATE["error"] = str(err)[:300]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC), **kwargs)

    def log_message(self, fmt: str, *args) -> None:
        if args and str(args[1]).startswith("4"):
            super().log_message(fmt, *args)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self) -> None:
        if urlparse(self.path).path == "/api/stars":
            self.send_stars()
            return
        super().do_GET()

    def send_stars(self) -> None:
        with LOCK:
            payload = {
                "ready": STATE["ready"],
                "error": STATE["error"],
                "epoch": 2017.5,
                "count": len(STATE["stars"]),
                "stars": STATE["stars"] if STATE["ready"] else [],
            }
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    if not load_cache():
        threading.Thread(target=fetch, daemon=True).start()
    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Near  http://127.0.0.1:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
