"""Keep readings in an ordered, station-bound SQLite outbox and upload in batches."""

from argparse import ArgumentParser
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import hmac
import json
import math
import os
from pathlib import Path
import random
import shutil
import stat
import re
import sqlite3
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID, uuid4

SENSORS = json.loads(Path(__file__).with_name("catalog.json").read_text())
FIRMWARE = "CropWatch Gateway 2.1"
MAX_PENDING = 45_000
MAX_DB_BYTES = 64 * 1024 * 1024
LOW_DISK_BYTES = 20 * 1024 * 1024


class BufferFull(ValueError):
    pass


def open_spool(path, station, simulated=False):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    descriptor = os.open(path, os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise ValueError("The spool must be a private file.")
        os.fchmod(descriptor, 0o600)
    finally:
        os.close(descriptor)
    db = sqlite3.connect(path, timeout=15)
    try:
        db.execute("pragma journal_mode=wal")
        db.execute("pragma synchronous=full")
        db.execute("pragma wal_autocheckpoint=64")
        page_size = db.execute("pragma page_size").fetchone()[0]
        db.execute(f"pragma max_page_count={MAX_DB_BYTES//page_size}")
        if db.execute("pragma quick_check").fetchone()[0] != "ok":
            raise ValueError("The spool failed validation; preserve it for recovery.")
        with db:
            db.execute("create table if not exists station (key text primary key, value text not null)")
            db.execute("create table if not exists pending (sequence integer primary key autoincrement, reading text not null)")
            db.execute("insert or ignore into station values ('id',?)", (station,))
            db.execute("insert or ignore into station values ('mode',?)", ("simulation" if simulated else "field",))
            if db.execute("select value from station where key='mode'").fetchone()[0] != ("simulation" if simulated else "field"):
                raise ValueError("Use a separate spool for simulation and field readings.")
            if db.execute("select value from station where key='id'").fetchone()[0] != station:
                raise ValueError("Use a separate spool for a different station.")
    except BaseException:
        db.close()
        raise
    return db

def checked_data(sample):
    kind, value, when, quality = (sample.get(field) for field in ("sensor_type", "value", "measured_at", "quality"))
    if kind not in SENSORS:
        raise ValueError("Unknown sensor type.")
    unit, minimum, maximum = SENSORS[kind]
    if type(value) not in (int, float) or not math.isfinite(value) or not minimum <= value <= maximum or sample.get("unit") != unit:
        raise ValueError("Sensor value or unit is outside the expected range.")
    if quality not in ("valid", "provisional", "suspect"):
        raise ValueError("Unknown quality state.")
    if not isinstance(when, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z", when):
        raise ValueError("Supply the actual measurement time as an ISO 8601 UTC timestamp ending in Z.")
    timer = datetime.fromisoformat(when)
    if timer.timestamp() > time.time() + 300 or timer.year < 2020:
        raise ValueError("Correct the gateway UTC clock before recording.")
    return {"sensor_type":kind, "value":value, "unit":unit, "measured_at":when, "quality":quality}

def record(db, samples):
    checked = [checked_data(sample) for sample in samples]
    rows = [(json.dumps(sample, ensure_ascii=False, allow_nan=False),) for sample in checked]
    db.execute("begin immediate")
    try:
        count = db.execute("select count(*) from pending").fetchone()[0]
        location = Path(db.execute("pragma database_list").fetchone()[2]).parent
        if count + len(rows) > MAX_PENDING or shutil.disk_usage(location).free < LOW_DISK_BYTES:
            raise BufferFull("Spool is full. Sync it or free disk space; queued readings are preserved.")
        last = db.execute("select value from station where key='last_measurement'").fetchone()
        latest = max(datetime.fromisoformat(sample["measured_at"]).timestamp() for sample in checked) if checked else None
        if last and latest is not None and latest < float(last[0]) - 300:
            raise ValueError("Gateway clock moved backwards. Synchronize it before sampling again.")
        db.executemany("insert into pending(reading) values (?)", rows)
        if latest is not None:
            db.execute("insert into station values ('last_measurement',?) on conflict(key) do update set value=excluded.value",
                       (str(max(latest, float(last[0]) if last else latest)),))
        db.commit()
    except BaseException:
        db.rollback()
        raise
    return len(rows)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None

def signature_headers(station, credential, data, now=None, nonce=None):
    stamp = str(int(time.time() if now is None else now))
    nonce = str(uuid4()) if nonce is None else nonce
    template = "\n".join(("cw.station.v1", station, stamp, nonce, hashlib.sha256(data).hexdigest()))
    signature = hmac.new(hashlib.sha256(credential.encode()).digest(), template.encode(), hashlib.sha256).hexdigest()
    return {"X-CW-Timestamp": stamp, "X-CW-Nonce": nonce, "X-CW-Signature": signature}


def transport(origin, station, credential, batch, power, health=None):
    url = f"{origin}/api/gateway/stations/{station}/readings"
    payload = {"readings": batch, "health": health or {"firmware": FIRMWARE}}
    if power is not None:
        payload["power_percent"] = power
    data = json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    request = Request(url, data=data, method="POST", headers={
        "Content-Type": "application/json", "Accept": "application/json",
        **signature_headers(station, credential, data),
    })
    with build_opener(NoRedirect()).open(request, timeout=15) as response:
        raw = response.read(4097)
        if len(raw) > 4096:
            raise ValueError("Gateway acknowledgement exceeded its size limit.")
        return json.loads(raw).get("accepted_through")

def sync(db, send, power=None, heartbeat=True, max_batches=100):
    acknowledged = 0
    for _ in range(max_batches):
        batch = [{"sequence":seq, **json.loads(data)} for seq,data in db.execute(
            "select sequence,reading from pending order by sequence limit 12"
        )]
        if not batch and (acknowledged or not heartbeat):
            break
        accepted = send(batch, power)
        if type(accepted) is not int or accepted < 0 or (batch and accepted < batch[-1]["sequence"]):
            raise ValueError("Server returned an incomplete acknowledgement. The local queue is intact.")
        if not batch:
            break
        with db:
            db.execute("delete from pending where sequence <= ?", (batch[-1]["sequence"],))
        acknowledged += len(batch)
    return acknowledged

def bme280_sample(bus, address):
    # The optional hardware driver is loaded only for a real sensor sample.
    import board
    from adafruit_bme280.basic import Adafruit_BME280_I2C

    if bus != 1:
        raise ValueError("The Raspberry Pi pilot uses the default I2C bus.")
    sensor = Adafruit_BME280_I2C(board.I2C(), address=address)
    stamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return [
        {"sensor_type":"air_temperature","value":round(sensor.temperature,2),"unit":"°C","measured_at":stamp,"quality":"provisional"},
        {"sensor_type":"relative_humidity","value":round(sensor.relative_humidity,2),"unit":"%","measured_at":stamp,"quality":"provisional"},
    ]

def gateway_sender(db, station, params):
    origin = os.environ.get("CROPWATCH_GATEWAY_ORIGIN", "").rstrip("/")
    url = urlsplit(origin)
    if url.scheme != "https" or not url.hostname or any((url.path, url.query, url.fragment, url.username, url.password)):
        raise ValueError("Set CROPWATCH_GATEWAY_ORIGIN to the HTTPS CropWatch origin.")
    token_file = os.environ.get("CROPWATCH_STATION_TOKEN_FILE")

    def send(batch, power):
        count = db.execute("select count(*) from pending").fetchone()[0]
        for attempt in range(4):
            # Read at send time so an atomic credential-file replacement works without a restart.
            token = Path(token_file).read_text().strip() if token_file else os.environ.get("CROPWATCH_STATION_TOKEN", "")
            if not re.fullmatch(r"cws_[0-9a-f]{64}", token):
                raise ValueError("Set the station credential in the configured key file.")
            health = {"firmware": FIRMWARE, "queue_depth": count, "buffer_full": count >= MAX_PENDING}
            if params.signal is not None:
                health["signal_dbm"] = params.signal
            try:
                return transport(origin, station, token, batch, power, health)
            except HTTPError as error:
                if error.code not in (429, 500, 502, 503, 504) or attempt == 3:
                    raise ValueError(f"The gateway endpoint returned HTTP {error.code}. Readings stay queued.") from None
            except OSError:
                if attempt == 3:
                    raise
            time.sleep(random.uniform(1, 2) * 2**attempt)
    return send


def simulated_sample():
    stamp = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return [{"sensor_type": "air_temperature", "unit": "°C", "value": 24.0 + 2 * math.sin(time.monotonic()/20),
             "measured_at": stamp, "quality": "provisional"}]


def main():
    os.umask(0o077)
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("ingest-stdin","sample-bme280","sync","daemon","status","simulate"))
    parser.add_argument("--spool", type=Path, default=Path("cropwatch-sensor.sqlite3"))
    parser.add_argument("--bme-address", type=lambda value: int(value,0), default=0x76, choices=[0x76,0x77])
    parser.add_argument("--power", type=int, choices=range(101), metavar="0..100")
    parser.add_argument("--signal", type=int, choices=range(-160,1), metavar="-160..0")
    parser.add_argument("--interval", type=int, default=300, metavar="60..86400")
    parser.add_argument("--simulation-spool", action="store_true", help="Read a simulator spool with the status command.")
    params = parser.parse_args()
    try:
        if not 60 <= params.interval <= 86400:
            raise ValueError("Sampling interval must be between 60 and 86400 seconds.")
        station = str(UUID(os.environ.get("CROPWATCH_STATION_ID","")))
        simulated = params.action == "simulate" or (params.action == "status" and params.simulation_spool)
        with closing(open_spool(params.spool, station, simulated=simulated)) as db:
            if params.action == "ingest-stdin":
                for line in sys.stdin:
                    if line.strip():
                        record(db,[json.loads(line)])
            elif params.action == "sample-bme280":
                record(db,bme280_sample(1,params.bme_address))
            elif params.action == "status":
                count, oldest = db.execute("select count(*),min(sequence) from pending").fetchone()
                print(f"{count} queued readings. Next sequence: {oldest if oldest is not None else 'none'}.")
            elif params.action == "simulate":
                print(f"{record(db, simulated_sample())} simulated reading staged locally.")
            elif params.action == "sync":
                print(f"{sync(db,gateway_sender(db,station,params),params.power)} queued readings acknowledged.")
            else:
                send = gateway_sender(db, station, params)
                while True:
                    started = time.monotonic()
                    try:
                        record(db,bme280_sample(1,params.bme_address))
                    except (ValueError,OSError,ImportError,sqlite3.Error) as error:
                        print(f"Sampling deferred ({type(error).__name__}).",file=sys.stderr,flush=True)
                    try:
                        print(f"{sync(db,send,params.power,max_batches=12)} readings acknowledged.",flush=True)
                    except (ValueError,OSError,sqlite3.Error) as error:
                        print(f"Synchronization deferred ({type(error).__name__}).",file=sys.stderr,flush=True)
                    time.sleep(max(1, params.interval - (time.monotonic() - started)))
    except KeyboardInterrupt:
        return 0
    except (ValueError,OSError,sqlite3.Error,ImportError) as error:
        print(f"Gateway operation deferred ({type(error).__name__}). Check configuration, clock, spool and connectivity.",file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
