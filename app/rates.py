"""Exchange rates, so the page can show the money in any currency.

rates.json comes with the program and works without internet. Newer rates are fetched only
when somebody chooses a currency other than dollars, at most once a day.
"""
import json
import urllib.request
from datetime import date
from pathlib import Path

SOURCES = ("https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json",
           "https://latest.currency-api.pages.dev/v1/currencies/usd.min.json")
BUNDLED = Path(__file__).with_name("rates.json")
# The currencies countries use today. The source also has old ones, metals and crypto.
CODES = """AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP
CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS
INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU
MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK
SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD
XCG XOF XPF YER ZAR ZMW ZWG""".split()


def clean(data):
    """Keep only what we know and can use. Raises ValueError if the answer is not a list of rates."""
    try:
        day = date.fromisoformat(data["date"]).isoformat()
        found = {c: data["usd"].get(c.lower()) for c in CODES}
    except (AttributeError, KeyError, TypeError) as e:
        raise ValueError("not a list of rates") from e
    rates = {c: r for c, r in found.items() if isinstance(r, (int, float)) and 0 < r < 1e9}
    if rates.get("USD") != 1 or len(rates) < 100:
        raise ValueError("not a list of rates")
    return {"date": day, "rates": rates}


def fetch(open_url=urllib.request.urlopen):
    for url in SOURCES:
        try:
            request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with open_url(request, timeout=8) as answer:
                return clean(json.loads(answer.read(1_000_000)))
        except (OSError, ValueError):
            continue
    return None


class Rates:
    def __init__(self, file):
        self.file, self.tried = file, None
        self.now = json.loads(BUNDLED.read_text("utf-8"))
        try:
            saved = json.loads(file.read_text("utf-8"))
            if saved["date"] > self.now["date"] and saved["rates"]["USD"] == 1:
                self.now = saved
        except (OSError, ValueError, KeyError, TypeError):
            pass

    def update(self):
        today = date.today().isoformat()
        if self.now["date"] < today and self.tried != today:
            new = fetch()
            if new:
                self.tried = today
                if new["date"] > self.now["date"]:
                    self.now = new
                    try:
                        self.file.parent.mkdir(parents=True, exist_ok=True)
                        self.file.write_text(json.dumps(new), "utf-8")
                    except OSError:
                        pass  # it still works, only not remembered for the next start
        return self.now


if __name__ == "__main__":  # python -m app.rates   puts today's rates into the program
    BUNDLED.write_text(json.dumps(fetch(), indent=1) + "\n", "utf-8")
