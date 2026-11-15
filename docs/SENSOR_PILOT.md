# CropWatch sensor station pilot

## Pilot setup

| Component | Initial choice |
|---|---|
| Gateway | Raspberry Pi with Raspberry Pi OS, Python 3.11 or later, I²C enabled and clock synchronization. |
| Sensor | Bosch BME280 breakout on the default I²C bus. Capture air temperature and relative humidity first. Check breakout voltage and wiring instructions, and verify the I²C address is `0x76` or `0x77`. |
| Placement | Ventilated radiation shield at the chosen pilot location. Keep gateway power and heat away from the sensing element. Use the approved barangay in CropWatch. |
| Range | BME280 operating range of −40 to 85 °C and 0 to 100% relative humidity. See the datasheet for the narrower accuracy test conditions. |
| Accuracy | The datasheet lists typical tolerances of ±0.5 °C from 0 to 65 °C and ±3 percentage points for relative humidity from 20 to 80% at 25 °C. Compare the assembled station with a calibrated reference at the field site. Record the sensor revision, comparison conditions and observed error. |
| Calibration | Hold the reference next to the pilot sensor in stable, shaded conditions. Compare several matched readings across the intended operating range. Record dates, offsets, instrument IDs, and uncertainty. The initial firmware labels readings provisional. |
| Schedule | Start with a five-minute sample, followed by a separate upload timer. Monitor delays at three sampling intervals and offline status at ten. |
| Power and connection | Use a regulated supply sized for the gateway, with a suitable backup supply if needed. Use approved Wi-Fi or Ethernet. Power percentage is optional and must come from a real power measurement. |
| Additional sensors | The API accepts soil moisture in percent, rainfall in millimetres, and soil pH. Add a sensor driver and document its range, units, measurement conditions and calibration before transmitting its readings. |

[Manufacturer datasheet](https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf)

## Provision and connect

1. Use an isolated CropWatch staging project and enable the sensor pilot in Module settings after configuring the server. In **Sensor stations**, register the approximate barangay and record the calibration information. Copy the one-time credential into a restricted gateway environment file. Configure the gateway station ID and staging origin.
2. Install the Adafruit Blinka BME280 driver into a gateway Python environment after confirming Raspberry Pi compatibility. Lock the driver and OS versions selected for the physical pilot.
3. Put the spool on durable local storage. Keep its folder accessible to the gateway service account. The SQLite sequence persists across restarts and should be backed up with the gateway configuration. If the spool is lost, register a replacement station or restore the spool from backup before resuming.
4. Activate the station in CropWatch. On the gateway, sample and upload.

```bash
python3 pilots/sensor/gateway.py sample-bme280 --spool /var/lib/cropwatch/readings.sqlite3
python3 pilots/sensor/gateway.py sync --spool /var/lib/cropwatch/readings.sqlite3
python3 pilots/sensor/gateway.py status --spool /var/lib/cropwatch/readings.sqlite3
```

Run sampling and upload from independent timers so the spool remains available while connectivity is down. The `sync` command sends an authenticated heartbeat when its queue is empty. Keep the private token out of shell history, URL parameters and logs. When rotating the key, update the gateway without resetting its station sequence. Revoking a key deactivates the station.

## Transmission contract

The gateway posts up to 12 ordered readings to `/api/gateway/stations/<station UUID>/readings` over HTTPS. A reading includes `sequence`, `sensor_type`, `value`, `unit`, `measured_at` (UTC) and `quality`. The backend stores receipt time, area and the station's configured calibration note. The body optionally supplies `power_percent`. An empty `readings` array is a heartbeat. The server responds with `accepted_through` only after validating and committing the batch.

Retain unacknowledged readings. Sequences must be contiguous. A retry of the same data is idempotent. A differing payload with an existing sequence or a missing sequence needs investigation before upload proceeds. The gateway stores ordered readings and samples without network connectivity. The server authenticates, validates, and records them. Website and Android clients read role-authorized station summaries after synchronization.

## Physical acceptance

Confirm a real reading from the sensor on the gateway. Compare it with the reference instrument, then confirm the measurement time, server receipt time, quality, approximate area and readout on both platforms. Disconnect and reconnect the gateway and check ascending upload order, duplicate handling, stale/offline state and recovery. Revoke the key and confirm the old gateway receives an authorization error. A station represents its monitored location. Record field results before describing the pilot as operational.
