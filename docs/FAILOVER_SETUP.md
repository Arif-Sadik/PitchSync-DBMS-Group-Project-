# PitchSync Dual-Database Failover & MongoDB Guide

PitchSync supports running **Oracle 19c** as the primary relational store with **MongoDB** as an automatic hot standby, coordinated by a disk-backed **Temp JSON Engine** and deferred sync worker.

## Architecture Overview

1. **Availability Check (`Oracle Active?`)**
   - Every read probes/checks the `HealthMonitor` for Oracle 19c (`FAILOVER_HEALTH_TIMEOUT_MS`, cached for `FAILOVER_HEALTH_INTERVAL_MS`).
   - **Oracle Active (`Yes`)**: Reads go to Oracle 19c. When `FAILOVER_READ_AFTER_SYNC=true` and Oracle has pending queued writes from an earlier outage, those writes are drained first (up to `FAILOVER_RECOVERY_DRAIN_WAIT_MS`) before serving reads.
   - **Oracle Inactive (`No`)**: Reads automatically fall back to MongoDB. Mid-request connectivity failures trip the circuit breaker immediately and fail over to MongoDB.

2. **Temp JSON Engine & Deferred Sync (`src/lib/db/failover/`)**
   - All writes validate against `table-registry.generated.json` (34 Oracle tables), freeze defaults (`SYSDATE`, `SYSTIMESTAMP`, `is_deleted`), and append durably (`fsync`) to `<FAILOVER_TEMP_DIR>/journal.jsonl`.
   - Writes execute immediately on the active database (`Oracle 19c` when active, otherwise `MongoDB`).
   - Each target (`oracle`, `mongo`) tracks its own status in `<FAILOVER_TEMP_DIR>/acks.jsonl`.
   - When the standby/recovering database becomes active again, `SyncWorker` replays pending entries in write/per-record/foreign-key order, idempotently (`MERGE INTO` in Oracle, `$set`/`$setOnInsert` in MongoDB), using exponential backoff on transient failures.

---

## Setup & Configuration

### 1. Prepare Oracle 19c for Explicit ID Sync
Run the generated identity migration once on your Oracle PDB (`PITCHPDB`) using Node (`npm run oracle:v006`) or SQL*Plus so `SyncWorker` can supply matching primary keys created during MongoDB-only fallback:

```bash
npm run oracle:v006
```

Or via SQL*Plus:

```sql
@database/migrations/V006__identity_by_default.sql
```

### 2. Configure `.env.local`
Copy the failover & MongoDB variables from `.env.example` into `.env.local` and supply your credentials:

```env
FAILOVER_ENABLED=true
FAILOVER_TEMP_DIR=.data/failover

MONGODB_URI=mongodb+srv://fatemayeasmin311_db_user:<db_password>@cluster0.lq2i0kt.mongodb.net/
MONGODB_PASSWORD=your_actual_atlas_password
MONGODB_DB_NAME=pitchsync
MONGODB_USE_TRANSACTIONS=true
```

> `resolveMongoUri` automatically substitutes and URL-encodes `<db_password>` using `MONGODB_PASSWORD` so credentials never have to be stored inline inside `MONGODB_URI`.

### 3. Seed MongoDB from PitchSync SQL Seeds
The seed importer parses `database/seeds/v003_demo_data.sql`, `V004__seed_integrity_access.sql`, and `V005__seed_integrity_demo.sql` (272 rows across 33 collections, including `V005` normalization updates) and creates indexes:

```bash
# Preview parsed counts without connecting
npm run mongo:seed -- --dry-run

# Seed MongoDB (idempotent)
npm run mongo:seed

# Optionally activate the 8 local demo login accounts in MongoDB
npm run mongo:activate-local
```

### 4. Verify Health & On-Demand Sync
- `GET /api/health/database`: reports `{ status, activeReadTarget, failover: { health, journal } }`.
- `POST /api/health/database` (requires `super-admin` or `board-admin` session): triggers immediate `syncNow()`.
- CLI on-demand sync & journal inspection:

```bash
npm run failover:sync
```

### 5. Run Tests
```bash
npm test
npm run typecheck
npm run lint
```
