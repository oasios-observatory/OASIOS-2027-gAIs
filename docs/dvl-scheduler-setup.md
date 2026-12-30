# DVL Local Scheduler Setup (`cron` & `systemd`)

This guide configures offline/local scheduling for the OASIOS DVL pipeline on Linux (Ubuntu/Debian) as a fallback to GitHub Actions scheduled workflows.

## Coverage prerequisites

The daily examples below default to a dry run. They can fetch sources and write a diagnostic digest, but cannot establish weekly coverage. Use stateful server collection or, with the server stopped, add `--write-store data/processed/oasios_store.sqlite` to the daily command. Verify the persistence result and `attempts_added`. See [weekly source rules](dvl-d0-rules.md) and [writer ownership](storage-authority.md). Without committed history a freeze creates an immutable incomplete snapshot. The optional `--digest` flag verifies a referenced digest for that week and never supplies missing observations.

## Timing Rules (UTC)
- **Daily feed sync:** run once daily (e.g., `06:00 UTC`).
- **Weekly snapshot freeze (`dvl-week-rules-v3`):** `FREEZE_GRACE_HOURS = 24` closes **Tuesday `00:00:00.000Z`**. Schedule the freeze job for **Tuesday `00:15 UTC`**.
- **Weekly D1/D3/D4 scripts:** run after the Tuesday freeze completes (e.g., **Tuesday `00:30 UTC`**).
- **D2 topic proposals (`dvl-topics.ts`):** only enable after `npx tsx scripts/verify-embeddings.ts --model bge-m3` returns `pass: true` locally.
- **D5 `trend_based` generation (`dvl-trend-scenarios.ts`):** keep manual/gated until human direction-benchmark validation passes (`kappa >= 0.7`, `accuracy >= 0.8`, zero leakage).

## Prerequisites
Find your exact repo path and Node 24 binary:
```bash
pwd
which node
node -v   # must be >= 22.18.0 (Node 24 LTS recommended)
```

Create a log directory inside your home folder (outside the repo):
```bash
mkdir -p ~/.local/state/oasios-dvl/logs
```

Test each command manually **once** before enabling timers:
```bash
cd /path/to/oasios
npx tsx scripts/run-scheduled-sync.ts --help
npx tsx scripts/freeze-weekly-snapshot.ts --help
npx tsx scripts/dvl-trends.ts --help
```

---

## Option A — User `crontab` (Simplest)
Edit your crontab with `crontab -e` and adjust `OASIOS_DIR` / `PATH` if needed:

```cron
CRON_TZ=UTC
OASIOS_DIR=/path/to/oasios
LOG_DIR=$HOME/.local/state/oasios-dvl/logs
PATH=/usr/local/bin:/usr/bin:/bin

# Daily feed sync at 06:00 UTC (dry-run by default; use --write-store data/processed/oasios_store.sqlite only with server stopped)
0 6 * * * cd "$OASIOS_DIR" && /usr/bin/env npx tsx scripts/run-scheduled-sync.ts >> "$LOG_DIR/sync.log" 2>&1

# Weekly snapshot freeze every Tuesday at 00:15 UTC
15 0 * * 2 cd "$OASIOS_DIR" && /usr/bin/env npx tsx scripts/freeze-weekly-snapshot.ts --week "$(date -u -d '7 days ago' +\%G-W\%V)" >> "$LOG_DIR/freeze.log" 2>&1

# Weekly D4 constrained trend analysis every Tuesday at 00:35 UTC
35 0 * * 2 cd "$OASIOS_DIR" && /usr/bin/env npx tsx scripts/dvl-trends.ts analyze --snapshots data/dvl/snapshots --out data/dvl/trends-latest.json >> "$LOG_DIR/trends.log" 2>&1
```

> If you manage Node with `nvm`, point `PATH` to the exact `node` bin directory (`dirname $(which node)`) instead of relying on shell init scripts.

Verify installed entries:
```bash
crontab -l
```

---

## Option B — `systemd --user` Timers (Better Logging & Retries)
Create unit files under `~/.config/systemd/user/`:
```bash
mkdir -p ~/.config/systemd/user
```

### 1. Daily Sync (`oasios-dvl-sync.service` + `.timer`)
`~/.config/systemd/user/oasios-dvl-sync.service`:
```ini
[Unit]
Description=OASIOS DVL Daily Feed Sync
After=network-online.target

[Service]
Type=oneshot
WorkingDirectory=/path/to/oasios
ExecStart=/usr/bin/env npx tsx scripts/run-scheduled-sync.ts
StandardOutput=append:%h/.local/state/oasios-dvl/logs/sync.log
StandardError=append:%h/.local/state/oasios-dvl/logs/sync.log
```

`~/.config/systemd/user/oasios-dvl-sync.timer`:
```ini
[Unit]
Description=Run OASIOS DVL Daily Feed Sync at 06:00 UTC

[Timer]
OnCalendar=*-*-* 06:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
```

### 2. Weekly Freeze (`oasios-dvl-freeze.service` + `.timer`)
`~/.config/systemd/user/oasios-dvl-freeze.service`:
```ini
[Unit]
Description=OASIOS DVL Weekly Snapshot Freeze
After=network-online.target

[Service]
Type=oneshot
WorkingDirectory=/path/to/oasios
ExecStart=/bin/sh -c 'npx tsx scripts/freeze-weekly-snapshot.ts --week "$(date -u -d "7 days ago" +%%G-W%%V)"'
StandardOutput=append:%h/.local/state/oasios-dvl/logs/freeze.log
StandardError=append:%h/.local/state/oasios-dvl/logs/freeze.log
```

`~/.config/systemd/user/oasios-dvl-freeze.timer`:
```ini
[Unit]
Description=Run OASIOS DVL Weekly Snapshot Freeze Tuesday 00:15 UTC

[Timer]
OnCalendar=Tue *-*-* 00:15:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
```

### Enable & Check Status
```bash
systemctl --user daemon-reload
systemctl --user enable --now oasios-dvl-sync.timer oasios-dvl-freeze.timer
systemctl --user list-timers 'oasios-dvl-*'
```

*(For user timers to run while logged out, run `loginctl enable-linger $USER` once.)*

## Safety Notes
- Always keep non-overwriting backups enabled when using `--write-store` (see [research data authority](storage-authority.md)).
- Do **not** point automated sync jobs at `data/seed/oasios_store.json`.
- Review `sync.log` and `freeze.log` after the first two weekly cycles to confirm `completeness: "complete"` before relying on D4's 12-week window.
