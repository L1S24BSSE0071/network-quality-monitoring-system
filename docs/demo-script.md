# Demo Script (3-5 minutes)

1. **Start** (30s): `python -m uvicorn app.main:app --reload`, open http://127.0.0.1:8000/. Point out the empty state and KPI cards.
2. **Add targets** (60s): add an HTTP target (https://example.com, interval 10s) and a ping target (1.1.1.1). Show validation by first entering warning >= critical and reading the error.
3. **Live status** (60s): watch status, last check, latency and uptime fill in; press Check for an on-demand result. Filter by status.
4. **Alerting** (60s): add a target that will fail (https://nonexistent.invalid) or set very low thresholds; show the alert banner and the critical event in the event log, then fix it and show the recovery event.
5. **History and report** (45s): open History for a target, switch the range selector, point out the warning/critical lines; download the CSV report and open it.
6. **API and tests** (30s): show /docs, then `python -m pytest` (212 tests) as closing evidence.
