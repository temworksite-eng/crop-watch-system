from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import gateway
fixture_signature = "81f0f76c75f9d5619a37ea66e0072864a3ebaed061645b5ecf0b4e73b2ae3d79"


class GatewayTest(unittest.TestCase):
    def test_signed_batch_changes_when_body_or_nonce_changes(self):
        station = "00000000-0000-4000-8000-000000000111"
        nonce = "00000000-0000-4000-8000-000000000222"
        credential = "cws_" + "1" * 64
        headers = gateway.signature_headers(station, credential, b'{"readings":[]}', 1794827000, nonce)
        self.assertEqual(headers["X-CW-Timestamp"], "1794827000")
        self.assertEqual(headers["X-CW-Signature"], fixture_signature)
        self.assertNotEqual(gateway.signature_headers(station, credential, b'{}', 1794827000, nonce), headers)

    def test_full_spool_and_restart_preserve_unsent_sequence(self):
        station = "00000000-0000-4000-8000-000000000111"
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "stage.sqlite3"
            db = gateway.open_spool(path, station)
            sample = gateway.simulated_sample()
            gateway.record(db, sample)
            db.close()
            db = gateway.open_spool(path, station)
            self.addCleanup(db.close)
            pending = gateway.MAX_PENDING
            self.addCleanup(setattr, gateway, "MAX_PENDING", pending)
            gateway.MAX_PENDING = 1
            with self.assertRaises(gateway.BufferFull):
                gateway.record(db, sample)
            with self.assertRaises(ValueError):
                gateway.sync(db, lambda batch, power: 0)
            self.assertEqual(gateway.sync(db, lambda batch, power: batch[-1]["sequence"]), 1)
            self.assertEqual(gateway.record(db, sample), 1)
            self.assertEqual(db.execute("select sequence from pending").fetchone()[0], 2)
            with self.assertRaises(ValueError):
                gateway.open_spool(path, station, simulated=True)


if __name__ == "__main__":
    unittest.main()
