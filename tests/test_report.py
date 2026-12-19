"""CSV report export."""
import csv
import io


def _rows(response):
    return list(csv.DictReader(io.StringIO(response.text)))


def test_report_csv_headers_and_attachment(client, make_target):
    make_target(name="Example")
    response = client.get("/targets/report.csv")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "network-quality-report.csv" in response.headers["content-disposition"]
    rows = _rows(response)
    assert len(rows) == 1
    assert rows[0]["name"] == "Example"
    assert rows[0]["status"] == "unknown"
    assert rows[0]["total_checks"] == "0"


def test_report_csv_empty_database(client):
    response = client.get("/targets/report.csv")
    assert response.status_code == 200
    assert _rows(response) == []


def test_report_csv_neutralises_formula_injection(client, make_target):
    make_target(name="=2+5")
    rows = _rows(client.get("/targets/report.csv"))
    assert rows[0]["name"] == "'=2+5"
