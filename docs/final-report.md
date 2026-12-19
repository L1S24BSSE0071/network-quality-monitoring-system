# Final Report: Network Quality Monitoring System

## Problem and scope

The system checks whether chosen websites and servers are reachable, records how fast they respond, and raises warning, critical and recovery events when configurable latency thresholds are crossed. Only the author's own systems and publicly available websites are monitored; every target is added manually and the system does not scan networks.

## Design decisions

- **FastAPI + SQLite**: automatic API documentation at `/docs`, strict input validation, and a database that needs no server to install, which suits a prototype and a single-user deployment.
- **APScheduler** runs each enabled target at its own interval in background threads, so a slow target never blocks the API or other targets. Checks for the same target never overlap.
- **HTTP checks with httpx** measure the time until response headers arrive (connection, TLS and redirects included) without downloading the page body, so large pages do not distort latency. A deadline thread abandons a check whose DNS lookup hangs, so every check returns within about the configured timeout.
- **Ping checks** use the operating system's `ping` command with one echo request, avoiding raw sockets and admin rights. Output parsing handles Windows, macOS and Linux reply formats, sub-millisecond replies, timeouts, unreachable hosts and DNS failures.
- **Events only on state changes** (normal to warning, warning to critical, anything to recovered), so the event log stays readable instead of repeating on every check.
- **Dashboard in plain HTML/CSS/JavaScript** with a hand-drawn canvas latency chart: no build step, no chart library, works offline, and the warning/critical threshold lines are drawn on the chart. Target management, status filter, event log, alert banner and CSV export are all in the browser.
- **CSV report** is generated server-side from the same summary logic as the API, with spreadsheet formula-injection neutralised in user-supplied text.

## Implementation summary

Target CRUD with validation, manual and scheduled checks, threshold evaluation, uptime summaries with optional time windows, per-target and global event logs, CSV export, and the dashboard. Data model: `targets`, `check_results`, `events` (see `docs/design.md` for the ER and architecture diagrams).

## Testing

212 automated tests (pytest) cover the API, validation, checker error handling, ping parsing, threshold evaluation, scheduler behaviour, dashboard serving and CSV export. Tests use a throwaway database and never touch the network. The plan's scenarios map to tests: reachable, unreachable, slow (warning), recovery, invalid target, repeated state (one event per change), empty database, and deleted target.

## Limitations

- SQLite is intended for a prototype, not heavy production load.
- Ping depends on the OS `ping` command; restricted environments that block echo requests report a stored failure with a clear message.
- A refused connection can take about 3 seconds to report on Windows because the operating system retries.
- No authentication: the system is meant to run locally or on a trusted network.

## Future improvements

Email or webhook notifications, maintenance windows, role-based access, Docker deployment, and uptime refinements such as excluding maintenance periods.
