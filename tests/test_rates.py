import io
import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

from app import rates


def answer(day, **change):
    usd = {c.lower(): 2.5 for c in rates.CODES}
    usd.update({"usd": 1, "btc": 0.00001, "dem": 1.8}, **change)
    return {"date": day, "usd": usd}


class RatesTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.file = Path(folder.name) / "new" / "rates.json"

    def test_bundled_rates_have_every_currency(self):
        self.assertEqual(set(json.loads(rates.BUNDLED.read_text("utf-8"))["rates"]), set(rates.CODES))

    def test_old_currencies_crypto_and_bad_numbers_are_left_out(self):
        got = rates.clean(answer("2099-01-01", eur="2", gbp=-1, inr=0))["rates"]
        for code in ("BTC", "DEM", "EUR", "GBP", "INR"):
            self.assertNotIn(code, got)
        self.assertEqual(got["AED"], 2.5)

    def test_wrong_answers_are_refused(self):
        for bad in ([], {}, {"date": "x", "usd": {}}, {"date": "2099-01-01", "usd": {"usd": 1}}, answer("2099-01-01", usd=2)):
            with self.assertRaises(ValueError):
                rates.clean(bad)

    def test_second_source_is_used_when_the_first_fails(self):
        replies = [OSError("offline"), io.BytesIO(json.dumps(answer("2099-01-01")).encode())]
        self.assertEqual(rates.fetch(mock.Mock(side_effect=replies))["date"], "2099-01-01")
        self.assertIsNone(rates.fetch(mock.Mock(side_effect=OSError("offline"))))

    def test_new_rates_are_kept_for_the_next_start_and_asked_for_once_a_day(self):
        r = rates.Rates(self.file)
        r.now = {**r.now, "date": "2020-01-01"}
        new = rates.clean(answer(date.today().isoformat()))
        with mock.patch.object(rates, "fetch", return_value=new) as fetch:
            self.assertEqual(r.update(), new)
            r.update()
            self.assertEqual(fetch.call_count, 1)
        self.assertEqual(json.loads(self.file.read_text("utf-8")), new)

    def test_without_internet_the_old_rates_stay(self):
        r = rates.Rates(self.file)
        r.now = old = {**r.now, "date": "2020-01-01"}
        with mock.patch.object(rates, "fetch", return_value=None):
            self.assertEqual(r.update(), old)

    def test_a_damaged_file_is_ignored(self):
        self.file.parent.mkdir()
        self.file.write_text('{"date": 5', "utf-8")
        self.assertEqual(len(rates.Rates(self.file).now["rates"]), len(rates.CODES))


if __name__ == "__main__":
    unittest.main()
