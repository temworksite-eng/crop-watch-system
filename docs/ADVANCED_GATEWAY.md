# Signed sensor gateway

The station describes its monitored location. Native and web clients only receive authorized station metadata and approximate catalog areas. They never receive gateway keys.

## Reference hardware

Use a Raspberry Pi with a maintained Linux distribution, a BME280 breakout with suitable level shifting for the board, a ventilated radiation shield, and UTC time synchronized by the OS. Run the gateway on protected 5 V power and a managed Wi-Fi or wired connection. Confirm voltage, grounding, I²C address 0x76 or 0x77 and cabling with the board documentation.

The reference adapter reads air temperature and relative humidity every 300 seconds by default. Other sensor types use the JSON-line adapter protocol with the exact units and bounds in [catalog.json](../pilots/sensor/catalog.json). Use separate drivers for each physical sensor. Omit unavailable quantities. The manufacturer's RH tolerance is ±3 percentage points under the conditions in the [BME280 datasheet](https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf). Installation error, moisture and exposure can be larger. Compare each channel with a reference instrument under at least two representative conditions, document the installed shelter and date, and store only measured calibration notes. The reference driver marks readings provisional until field calibration is accepted. Only fresh valid readings trigger thresholds.

## Installation

1. Register a station and its approximate barangay as an Administrator. Keep it disabled while preparing the gateway.
2. Provision a private key from the authorized service console. Use a new filename. This action changes the station's active verifier immediately. Coordinate a rotating station's handoff so the spool can retry without loss.
   ```bash
   npm run station:ops -- issue STATION_UUID ADMIN_UUID /secure/path/new-station.key
   ```
   Transfer the key to the authorized gateway as a private file. Use directory mode 0700 and file mode 0600. Only the service console needs the server-only database credential.
3. On the gateway copy `pilots/sensor/gateway.py` and `catalog.json`, prepare a private spool directory and configure the three gateway variables described in the release guide. Install the official Adafruit BME280 circuit-python dependencies and enable the Pi I²C interface for a real adapter. The JSON-lines adapter and simulator use Python's standard library.
4. Activate the station. Start the daemon with a service user that can read the sensor and write its own private spool. Set OS time synchronization and restart on failure.
   ```bash
   python3 gateway.py daemon --spool /var/lib/cropwatch/live.sqlite3 --interval 300
   python3 gateway.py status --spool /var/lib/cropwatch/live.sqlite3
   ```
5. After rotation replace the credential file atomically and keep the same spool. After revocation the gateway keeps unsent readings. Restore authorized configuration or recover the encrypted system backup with its original station identity before resequencing.

## Wire protocol and tests

HTTPS JSON contains up to 12 readings with strict increasing sequence, supported unit and range, a UTC measured timestamp and quality. Optional health fields include firmware, queue depth, buffer-full flag, signal and power if measured. Each request signs `cw.station.v1\nSTATION_UUID\nEPOCH_SECONDS\nNONCE_UUID\nSHA256_EXACT_BODY` with HMAC-SHA256 and key equal to SHA-256 of the station token. The token is never sent during signed ingestion. Its private verifier is equivalent to a signing key and must be protected. The server validates clock skew within five minutes and records the nonce for 12 minutes. HTTPS-only transports reject redirects.

The SQLite outbox keeps sequence numbers through outages and restarts. It checks file health or defers without deleting a corrupt spool. It rejects a substantial backward clock jump, checks available disk, sets row and database size limits, and retries transient errors with bounded exponential backoff and jitter. It retains all unsent rows. An already accepted batch can be retried using a fresh signed nonce. Acknowledged sequences are removed only after a successful response.

```bash
python3 -m unittest discover -s pilots/sensor -p 'test_*.py'
python3 gateway.py simulate --spool /tmp/cropwatch-fixture.sqlite3
python3 gateway.py status --spool /tmp/cropwatch-fixture.sqlite3 --simulation-spool
```

Set a fictional `CROPWATCH_STATION_ID` when running the simulator. The simulator records a distinct spool mode and cannot upload through the normal gateway commands. Operators must use isolated staging for manually injected packets. See [the field checklist](ADVANCED_ACCEPTANCE.md) for the hardware acceptance gates.
