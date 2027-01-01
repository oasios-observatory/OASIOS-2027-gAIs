# DVL Local Scheduler Setup (`cron` & `systemd`)

This guide configures unattended local scheduling for the OASIOS Phase 1 `D0 → D1` cycle (`scripts/dvl-cycle.ts`) on Linux (Ubuntu/Debian).

## Single-writer & timing rules (UTC)

- **Always run the server with `OASIOS_AUTO_SYNC_ON_START=false`.**
- **SQLite single-writer lock:** `scripts/dvl-cycle.ts daily` writes committed `source_attempts` directly into `data/processed/oasios_store.sqlite` and fails closed if `data/processed/oasios_store.sqlite.writer.lock` is held by a running web server. Stop the web server during live `daily` CLI runs, or pass `--dry-run` for diagnostics while the server is running.
- **Exclusive cycle lock:** `data/dvl/.cycle.lock` prevents overlapping scheduler executions without touching SQLite's `.writer.lock`.
- **No clock overrides:** `scripts/dvl-cycle.ts` strictly uses the live process clock and rejects `--recorded-at`, `--resolved-at`, `--frozen-at`, `--at`, and `--now`.
- **Daily feed sync:** run once daily at **`06:00 UTC`**.
- **Weekly cycle (`dvl-week-rules-v3`):** `FREEZE_GRACE_HOURS = 24` closes **Tuesday `00:00:00.000Z`**. Schedule `weekly` for **Tuesday `00:15 UTC`** to run `freeze → resolve → score → register → brief` idempotently (resuming from the first incomplete step on restart).
- **D2 topic proposals (`dvl-topics.ts`):** keep gated until `npx tsx scripts/verify-embeddings.ts --model bge-m3` passes locally.
- **D5 `trend_based` scenarios (`dvl-trend-scenarios.ts`):** keep gated until dual-annotator human direction-benchmark validation passes.

## Prerequisites

Verify Node (`>= 22.18.0`, Node 24 LTS recommended) and prepare a log directory outside the repo:

```bash
pwd
which node
node -v
mkdir -p ~/.local/state/oasios-dvl/logs
```

Check CLI help and run an isolated dry-run rehearsal first:

```bash
npx tsx scripts/dvl-cycle.ts --help
npx tsx scripts/dvl-cycle.ts daily --dry-run
npx tsx scripts/dvl-cycle.ts status
```

---

## Option A — `systemd --user` Timers (Recommended)

Create unit files under `~/.config/systemd/user/`:

```bash
mkdir -p ~/.config/systemd/user
```

### 1. Daily Sync (`oasios-dvl-daily.service` + `.timer`)

`~/.config/systemd/user/oasios-dvl-daily.service`:

```ini
[Unit]
Description=OASIOS DVL Daily Feed Sync
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=/path/to/oasios
Environment=OASIOS_AUTO_SYNC_ON_START=false
ExecStart=/usr/bin/env npx tsx scripts/dvl-cycle.ts daily --store data/processed/oasios_store.sqlite
StandardOutput=append:%h/.local/state/oasios-dvl/logs/daily.log
StandardError=append:%h/.local/state/oasios-dvl/logs/daily.log
```

`~/.config/systemd/user/oasios-dvl-daily.timer`:

```ini
[Unit]
Description=Run OASIOS DVL Daily Sync at 06:00 UTC

[Timer]
OnCalendar=*-*-* 06:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
```

### 2. Weekly D0 → D1 Cycle (`oasios-dvl-weekly.service` + `.timer`)

`~/.config/systemd/user/oasios-dvl-weekly.service`:

```ini
[Unit]
Description=OASIOS DVL Weekly D0->D1 Cycle
After=network-online.target

[Service]
Type=oneshot
WorkingDirectory=/path/to/oasios
Environment=OASIOS_AUTO_SYNC_ON_START=false
ExecStart=/usr/bin/env npx tsx scripts/dvl-cycle.ts weekly --store data/processed/oasios_store.sqlite
StandardOutput=append:%h/.local/state/oasios-dvl/logs/weekly.log
StandardError=append:%h/.local/state/oasios-dvl/logs/weekly.log
```

`~/.config/systemd/user/oasios-dvl-weekly.timer`:

```ini
[Unit]
Description=Run OASIOS DVL Weekly Cycle every Tuesday at 00:15 UTC

[Timer]
OnCalendar=Tue *-*-* 00:15:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
```

Enable and verify the timers:

```bash
systemctl --user daemon-reload
systemctl --user enable --now oasios-dvl-daily.timer oasios-dvl-weekly.timer
systemctl --user list-timers 'oasios-dvl-*'
```

> Use `loginctl enable-linger "$USER"` on headless hosts so user timers keep firing while logged out.

---

## Option B — User `crontab` (Fallback)

Edit your crontab with `crontab -e`:

```cron
CRON_TZ=UTC
OASIOS_DIR=/path/to/oasios
LOG_DIR=$HOME/.local/state/oasios-dvl/logs
PATH=/usr/local/bin:/usr/bin:/bin
OASIOS_AUTO_SYNC_ON_START=false

# Daily feed sync at 06:00 UTC (requires web server stopped for live SQLite writes)
0 6 * * * cd "$OASIOS_DIR" && /usr/bin/env npx tsx scripts/dvl-cycle.ts daily --store data/processed/oasios_store.sqlite >> "$LOG_DIR/daily.log" 2>&1

# Weekly D0->D1 cycle every Tuesday at 00:15 UTC (resumable & idempotent)
15 0 * * 2 cd "$OASIOS_DIR" && /usr/bin/env npx tsx scripts/dvl-cycle.ts weekly --store data/processed/oasios_store.sqlite >> "$LOG_DIR/weekly.log" 2>&1
```

> If you manage Node with `nvm`, point `PATH` to `dirname $(which node)`.

Check current cycle health and open exceptions at any time (browser closed):

```bash
npx tsx scripts/dvl-cycle.ts status
```
