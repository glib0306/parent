# SLPPCS – Deployment

## Components

| Process | Default bind | Start command |
|---|---|---|
| AI service | 127.0.0.1:5001 (never expose publicly; set `AI_PORT` to change) | `ai-engine\.venv\Scripts\python.exe -m api.server` |
| API | :4000 | `cd backend && npm run build && npm start` |
| Web | :3000 | `cd frontend && npm run build && npm start` |
| Database | MySQL 5.6+ / MariaDB 10.x | – |

Put IIS or nginx in front of web and API with TLS; route `/api/` to :4000 and everything else to :3000.

## First deployment

```powershell
# 1. Database user (least privilege)
mysql -u root -e "CREATE DATABASE slppcs_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  CREATE USER 'slppcs'@'localhost' IDENTIFIED BY '<strong password>';
  GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, REFERENCES, LOCK TABLES ON slppcs_db.* TO 'slppcs'@'localhost';"

# 2. Dependencies: one install in the project root; backend/ and frontend/ have no node_modules
#    of their own and their scripts run the tools from ..\node_modules. Node 12.22 + npm 6.14.
npm ci

# 3. API
cd backend
copy .env.example .env      # then edit: NODE_ENV=production, DB_*, JWT_ACCESS_SECRET (64 random chars),
                            # AI_INTERNAL_KEY, CORS_ORIGINS, APP_URL, COOKIE_SECURE=true, SMTP_* for email
npm run build
npm run db:migrate
npx ts-node --transpile-only src/database/seed.ts --roles-only
npm start

# 4. AI service
cd ..\ai-engine
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m training.train
$env:AI_INTERNAL_KEY = '<same key as backend>'
.\.venv\Scripts\python.exe -m api.server

# 5. Web
cd ..\frontend
copy .env.example .env.local   # NEXT_PUBLIC_API_URL=https://<host>/api/v1
npm run build
npm start
```

Sign in as the super administrator and create each school under **Schools**; this also creates the school's first administrator and shows their temporary password, which must be changed at first sign-in.

On Windows, start `next build` / `next start` from a path whose drive letter is upper case (`C:\...`). A lower-case `c:\` working directory makes webpack load some modules twice and every page fails to prerender; if that happened once, delete `frontend\.next\cache` before building again.

Run each process as a Windows service (e.g. NSSM) so they restart on failure.

## Operations

* Backups: schedule `npm run db:backup` daily; copy `database/backups/` off the server; test a restore monthly (see DBD.md).
* Logs: the API writes JSON lines to stdout; capture them with the service wrapper.
* Health: `GET /api/v1/health` (database check) and `GET http://127.0.0.1:5001/health`.
* Retention: schedule `npm run db:purge` daily (`npm run db:purge -- --dry` lists what it would delete).
* Reports are generated in the API process (`REPORT_WORKER_CONCURRENCY`, default 1); queued jobs resume after a restart.
* Upgrades: `npm run db:migrate` is safe to run repeatedly; it applies only new migration files.
