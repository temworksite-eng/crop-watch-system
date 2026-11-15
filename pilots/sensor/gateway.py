"""Keep readings in an ordered, station-bound SQLite outbox and upload in batches."""

from argparse import ArgumentParser
from contextlib import closing
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import sys
import time
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID

SENSORS = {
    "soil_moisture": ("%", 0, 100),
    "air_temperature": ("°C", -40, 85),
    "relative_humidity": ("%", 0, 100),
    "rainfall": ("mm", 0, 500),
    "soil_ph": ("pH", 0, 14),
}

def open_spool(path, station):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    descriptor = os.open(path, os.O_CREAT | os.O_RDWR, 0o600)
    os.close(descriptor)
    db = sqlite3.connect(path, timeout=15)
    try:
        db.execute("pragma journal_mode=wal")
        db.execute("pragma synchronous=full")
        with db:
            db.execute("create table if not exists station (key text primary key, value text not null)")
            db.execute("create table if not exists pending (sequence integer primary key autoincrement, reading text not null)")
            db.execute("insert or ignore into station values ('id',?)", (station,))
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
    datetime.fromisoformat(when)
    return {"sensor_type":kind, "value":value, "unit":unit, "measured_at":when, "quality":quality}

def record(db, samples):
    rows = [(json.dumps(checked_data(sample), ensure_ascii=False, allow_nan=False),) for sample in samples]
    with db:
        db.executemany("insert into pending(reading) values (?)", rows)
    return len(rows)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None

def transport(origin, station, credential, batch, power):
    url = f"{origin}/api/gateway/stations/{station}/readings"
    payload = {"readings": batch}
    if power is not None:
        payload["power_percent"] = power
    request = Request(url, data=json.dumps(payload).encode("utf-8"), method="POST", headers={
        "Authorization":f"Bearer {credential}", "Content-Type":"application/json",
        "Accept":"application/json",
    })
    with build_opener(NoRedirect()).open(request, timeout=20) as response:
        return json.load(response).get("accepted_through")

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

def main():
    os.umask(0o077)
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("ingest-stdin","sample-bme280","sync","status"))
    parser.add_argument("--spool", type=Path, default=Path("cropwatch-sensor.sqlite3"))
    parser.add_argument("--bme-address", type=lambda value: int(value,0), default=0x76, choices=[0x76,0x77])
    parser.add_argument("--power", type=int, choices=range(101), metavar="0..100")
    params = parser.parse_args()
    try:
        station = str(UUID(os.environ.get("CROPWATCH_STATION_ID","")))
        with closing(open_spool(params.spool, station)) as db:
            if params.action == "ingest-stdin":
                for line in sys.stdin:
                    if line.strip():
                        record(db,[json.loads(line)])
            elif params.action == "sample-bme280":
                record(db,bme280_sample(1,params.bme_address))
            elif params.action == "status":
                count, oldest = db.execute("select count(*),min(sequence) from pending").fetchone()
                print(f"{count} queued readings. Next sequence: {oldest if oldest is not None else 'none'}.")
            else:
                origin = os.environ.get("CROPWATCH_GATEWAY_ORIGIN","").rstrip("/")
                url = urlsplit(origin)
                token = os.environ.get("CROPWATCH_STATION_TOKEN","")
                if url.scheme != "https" or not url.hostname or any((url.path,url.query,url.fragment,url.username,url.password)):
                    raise ValueError("Set CROPWATCH_GATEWAY_ORIGIN to the HTTPS CropWatch origin.")
                if not re.fullmatch(r"cws_[0-9a-f]{64}",token):
                    raise ValueError("Set the station credential in CROPWATCH_STATION_TOKEN.")
                def send(batch, power):
                    for attempt in range(3):
                        try:
                            return transport(origin,station,token,batch,power)
                        except HTTPError as error:
                            if error.code not in (429,502,503,504) or attempt == 2:
                                raise
                        except OSError:
                            if attempt == 2:
                                raise
                        time.sleep(2**(attempt+1))
                print(f"{sync(db,send,params.power)} queued readings acknowledged.")
    except (ValueError, OSError, sqlite3.Error, ImportError) as error:
        print(f"Gateway operation deferred. {error}",file=sys.stderr)
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
