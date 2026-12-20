"""Import reports through an authenticated FinLens API session."""

import argparse
import getpass
import httpx

parser = argparse.ArgumentParser()
parser.add_argument("ticker", nargs="+")
parser.add_argument("--year", type=int, required=True)
parser.add_argument("--form", choices=["10-K", "10-Q"], default="10-K")
parser.add_argument("--email", required=True)
args = parser.parse_args()
with httpx.Client(base_url="http://localhost:8000/api/v1/", timeout=180) as api:
    api.post(
        "auth/login", json={"email": args.email, "password": getpass.getpass()}
    ).raise_for_status()
    api.headers["X-CSRF-Token"] = api.cookies["csrf"]
    try:
        for ticker in args.ticker:
            matches = (
                api.get("companies/search", params={"q": ticker})
                .raise_for_status()
                .json()
            )
            company = next((x for x in matches if x["ticker"] == ticker.upper()), None)
            if not company:
                print(ticker, "No SEC ticker match")
                continue
            reports = api.get(
                f"companies/{company['cik']}/filings",
                params={"kind": args.form, "year": args.year},
            ).raise_for_status()
            for filing in reports.json():
                result = api.post(
                    "documents/import",
                    json={
                        "ticker": ticker,
                        "url": filing["source_url"],
                        "year": args.year,
                    },
                )
                if result.status_code == 409:
                    print(ticker, "Already imported")
                    continue
                print(ticker, result.raise_for_status().json()["id"])
    finally:
        api.post("auth/logout")
