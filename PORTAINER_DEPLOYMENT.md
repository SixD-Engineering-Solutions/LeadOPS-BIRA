# Deploy LeadOps with its own database on the server

Use `docker-compose.portainer.yml` in Portainer's **Stacks > Add stack > Web editor**.
This file targets Docker Standalone and expects built images on the destination
Docker host or in an accessible registry. The original `docker-compose.yml`
remains the source-build configuration.

The stack runs three containers: `leadops-web` (nginx), `leadops-api` and
`leadops-db` (PostgreSQL). The database lives on the server's disk in the
`leadops-pgdata` volume; only the API can reach it. The existing data is copied
over from Aiven once — see **"Move the data off Aiven"** below. Uploaded
documents use the destination host's disk-backed `leadops-uploads` Docker volume.
An S3/MinIO bucket cannot replace this filesystem volume with the current app.

**Both volumes now hold the only copy of the data.** Set up the nightly backup
(`deploy/backup-db.sh`) and copy the backups off the server.

## 1. Make the images available on the destination

Build from the current repository on a Docker host matching the destination's
Linux CPU architecture. These commands do not start the app or touch Aiven:

```sh
docker build -t leadops-api:2026-09-30 ./Server
docker build --build-arg VITE_API_URL=/api -t leadops-web:2026-09-30 ./Client
```

**On Windows Git Bash**, prefix the web build with `MSYS_NO_PATHCONV=1` (or run it
from PowerShell/cmd). Git Bash otherwise rewrites `/api` to
`C:/Program Files/Git/api`, and the built site can't reach the API. Check with:
`docker run --rm --entrypoint sh leadops-web:<tag> -c 'grep -c "Program Files" /usr/share/nginx/html/assets/index-*.js'`
— it must print `0`.

If built directly on the destination Docker host, the images are ready for
Portainer. Images built on a PC are not automatically available on that server.
To transfer them without publishing to a registry:

```sh
docker image save --output leadops-images.tar leadops-api:2026-09-30 leadops-web:2026-09-30
```

Save the archive outside the repository, transfer it to the destination server,
then load it there:

```sh
docker image load --input leadops-images.tar
```

For this local-image route, set `IMAGE_PULL_POLICY=never` and use the two image
names above. For registry images, set their full repository/tag names, use
`IMAGE_PULL_POLICY=missing`, and configure private registry access in Portainer.
Use a new release tag for later builds so the deployed version is unambiguous.

## 2. Configure the stack

Name the stack `leadops` and paste `docker-compose.portainer.yml` into the editor.
Add these values in Portainer's environment-variable section. You can load
`Server/.env` into Portainer, but review its values for production. Do not paste
secrets into the YAML, commit them, or publish an environment file.

| Variable | Value |
| --- | --- |
| `LEADOPS_API_IMAGE` | Available API image, e.g. `leadops-api:2026-09-30` |
| `LEADOPS_WEB_IMAGE` | Available web image, e.g. `leadops-web:2026-09-30` |
| `IMAGE_PULL_POLICY` | `never` for images loaded on the server; `missing` for registry images |
| `POSTGRES_PASSWORD` | A new strong password for the server's database — **letters and digits only** (it goes into a connection URL). Generate one: `openssl rand -hex 24` |
| `POSTGRES_USER`, `POSTGRES_DB` | Optional; both default to `leadops` |
| `POSTGRES_IMAGE` | Optional; default `postgres:17-alpine`. Must be the same or a newer major version than Aiven's (the migration script checks). Decide before the first start — changing the major version later needs a dump and restore |
| `DB_VOLUME_NAME` | Optional; default `leadops-pgdata`, the database volume |
| `DATABASE_URL` | **Remove it.** The stack builds it from the values above |
| `JWT_SECRET` | A strong production secret of at least 32 characters |
| `FRONTEND_URL` | Exact public app origin, e.g. `https://crm.example.com`, without a trailing slash |
| `WEB_PORT` | `8080`, or another free server port |
| `DB_POOL_MAX` | Optional; default `10`. Aiven's 20-connection cap no longer applies |
| `UPLOADS_VOLUME_NAME` | `leadops-uploads`, or the exact existing destination volume name |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `FROM_EMAIL` | Working SMTP settings for password-reset codes |
| `JWT_EXPIRES_IN` | How long a sign-in lasts. Default `24h`; remove any old `7d` value |
| `MS_CLIENT_ID`, `MS_TENANT_ID` | "Sign in with Microsoft": the Application (client) ID and Directory (tenant) ID from the Azure app registration. Leave empty for password-only login. When set, Microsoft is the only way to sign in. |
| `MS_ALLOWED_TENANT_IDS` | Only when people from more than one Microsoft organisation sign in (e.g. `@sixdengineering.com` and `@sixdx.ai`): every allowed Directory (tenant) ID, comma-separated, including `MS_TENANT_ID`. The Azure app must then accept "Accounts in any organizational directory", and an admin of each other organisation must approve the app once. Empty = only `MS_TENANT_ID`. |
| `ADMIN_PASSWORD_LOGIN` | `false`. Emergency switch: `true` brings back password sign-in for admins only, if Microsoft sign-in breaks. Restart the API after changing it. |

Retaining a production JWT secret preserves existing tokens; changing it requires
users to sign in again. Do not reuse a weak development secret.

If Aiven has an IP allowlist, add the destination server's outbound public IP.
The host must be able to reach the database and SMTP endpoints. Configure the
HTTPS reverse proxy for the chosen public app URL to forward to `WEB_PORT`.

## 3. Preserve files and check migrations before accepting traffic

Uploaded file contents are separate from the database: copy them from the existing API host's
upload directory to the destination volume's `documents/` directory, keeping
their stored filenames. If `UPLOAD_DIR` was overridden on the source, use that
location. Ensure the destination API's `node` user can read and write the files.
Coordinate the final file copy with a pause in uploads on the old app.

### Move the data off Aiven (once)

`deploy/migrate-aiven-to-local.sh` copies everything from Aiven into `leadops-db`
and checks every table's row count matches. It only reads from Aiven, and it
refuses to touch a `leadops-db` that already has tables. Tested end to end
locally (28 tables, all counts matching; the API then starts, signs in and
`prisma migrate status` reports up to date).

1. Copy `deploy/migrate-aiven-to-local.sh` and `deploy/backup-db.sh` to the
   server, e.g. into `/opt/leadops/`, and `chmod +x` them.
2. Announce a short downtime. **Stop the old API** (the one still on Aiven), so
   nothing is saved there after the copy.
3. Deploy the stack with the new variables. `leadops-db` starts empty; the API
   starts too and logs database errors — expected until step 4.
4. On the server, from `/opt/leadops/`:
   ```sh
   AIVEN_DATABASE_URL='<the Aiven connection string, with ?sslmode=require>' ./migrate-aiven-to-local.sh
   ```
   It stops the API, dumps Aiven, restores, prints the row counts side by side,
   and starts the API again only if every table matches. Keep the
   `leadops-aiven-*.dump` file it leaves behind (off the server too).
5. Check: `docker run --rm --network <stack>_default -e DATABASE_URL='postgres://leadops:<POSTGRES_PASSWORD>@leadops-db:5432/leadops?sslmode=disable' <LEADOPS_API_IMAGE> npx prisma migrate status`
   → *"Database schema is up to date"*. If it lists pending migrations, run the
   same with `migrate deploy`.
6. Schedule the nightly backup (`crontab -e`):
   ```
   30 2 * * * /opt/leadops/backup-db.sh >> /opt/leadops/backups/backup.log 2>&1
   ```
   Run it once by hand first and confirm a `.dump` appears in `/opt/leadops/backups`.

Leave Aiven running for a week or two as a fallback: switching back is only
pointing `DATABASE_URL` at it again — but anything saved locally since the move
would not be there. Cancel the Aiven plan once you're confident.

Do not run the demo seed or `prisma migrate reset` against this database.

### Database updates on every redeploy

From `leadops-api:2026-10-30b` on, the API container applies any pending
database migrations itself every time it starts (`prisma migrate deploy`,
then the server). Redeploying the stack with a new image is all a release
needs — there's no separate migration step. Its log shows either
*"No pending migrations to apply."* or the ones it applied. If one fails, the
log says `[startup] Database migration FAILED` and the API starts anyway, so
the site stays up; run `npx prisma migrate deploy` in the `leadops-api`
container's console to see the error. Take a database backup before any
release, as before.

### Daily sync from the SharePoint sheet

From `leadops-api:2026-11-11` on, the API can pull the live business tracker
workbook from SharePoint/OneDrive once a day and refresh the Tracker's sheet
rows (Pipeline Tracker and Invoice & Billing Tracker tabs). Rows that come from
the app's own leads and invoices are never touched, and the app invoices'
amounts are added back onto the sector summary, so nothing is lost or counted
twice. Nothing is written unless the whole workbook reads correctly, and a file
with under half the rows the Tracker has now is refused. Without these settings
the sync is off.

**One-time setup in Azure (Entra ID → App registrations → the LeadOps app):**

1. **API permissions → Add → Microsoft Graph → Application permissions →
   `Files.Read.All`** → **Grant admin consent**. (Tighter alternative when the file
   is on a SharePoint *team site*: `Sites.Selected`, then grant the app read
   access to that one site.)
2. **Certificates & secrets → New client secret.** Copy its *Value* at once.
   Note its expiry date — the sync stops when it expires (admins get a
   notification); create a new one before then and update the variable.

**Stack variables:**

| Variable | Value |
| --- | --- |
| `SHEET_SYNC_SHARE_URL` | The workbook's sharing link (as copied from SharePoint's *Share → Copy link*) |
| `SHEET_SYNC_CLIENT_SECRET` | The client secret value from step 2 |
| `SHEET_SYNC_EVERY_MINUTES` | Optional; how often the sync runs, in minutes. Default `60` (hourly), minimum `15` |
| `SHEET_SYNC_CREATE_LEADS` | Optional; `off` stops the sync creating leads, proposals and projects from the sheet's deals (see below). Default on |
| `SHEET_SYNC_DRIVE_ID`, `SHEET_SYNC_ITEM_ID` | Optional, recommended once known: the file's permanent ids. After the first successful sync the API log prints them (`[sheet sync] file ids — …`). With them set, the sync keeps working even if the sharing link is changed or switched off; then `SHEET_SYNC_SHARE_URL` can be removed |
| `SHEET_SYNC_TENANT_ID`, `SHEET_SYNC_CLIENT_ID` | Optional; default to `MS_TENANT_ID` / `MS_CLIENT_ID` |

Restart the API. Its log shows `[sheet sync] on — every 60 minutes`,
and the first sync runs about a minute after start (then every interval; a
server that was down catches up when it's back; a failed run is retried an
interval later). Each run logs `[sheet sync] schedule: Pipeline 152 · Invoices 96 …`
or the reason it failed.

**Leads from the sheet.** After each sync, every deal in the Pipeline rows also
becomes a Lead (with a Proposal, and a Project when the sheet says PO Received)
in the app, assigned to the user whose first name is the sheet's Owner, with the
BM/Contact column's first matching user as BM — so it shows on that person's
dashboard, Leads, Proposals and Projects pages and on every admin's. A row is
found again by client + location + description; it is updated only when its
sheet row changed, and a lead deleted in the app is not brought back. Owners
that match nobody (or only an admin) leave the lead unassigned. To undo it:
set `SHEET_SYNC_CREATE_LEADS=off`, then run
`npx ts-node prisma/removeSheetLeads.ts --apply` inside the API container's
source (or ask for the equivalent SQL) — it removes those leads, their proposals
and projects, and skips any that have since gained invoices or documents.

Admins can also check and trigger it through the API:
`GET /api/tracker/sheet-sync` (status and recent runs) and
`POST /api/tracker/sheet-sync/run` (sync now; `{"force": true}` applies a
workbook even when it has far fewer rows).

**Keep in mind:** the workbook is the source of truth for the sheet rows —
edits made to those rows in the app (admin edits, approved change requests) are
replaced at the next sync, so make them in the workbook. Record each invoice in
one place only: an invoice raised in the app *and* typed into the workbook is
counted twice in the sector totals.

Keep the new site inaccessible to users until these steps are complete. Stop
the old API at cutover: multiple API processes sharing the database can run the
same reminder jobs and split live notifications.

## 4. Deploy and verify

Once images, configuration, file storage, and database compatibility are ready,
click **Deploy the stack**. Check both container logs for startup errors.

- Verify login and that existing leads, proposals, invoices, and totals load.
- Download an existing document, then test an upload and download.
- Test "Sign in with Microsoft" (and, while `ADMIN_PASSWORD_LOGIN=true`, an admin password reset email) and live notifications.
- Restart the API and confirm uploaded files remain available.
- Test through the actual HTTPS URL, including its `/api` proxy.

The current `/health` endpoint checks that Express responds; it does not check
Aiven connectivity. A green container alone does not establish a working app.

Back up the uploads volume separately from Aiven. Do not delete it when removing
or redeploying a stack. Object storage can hold backups; the running app still
uses the disk-backed volume.

Prepared locally only: destination server access, image transfer, deployment,
and live verification must be completed against the actual target environment.

## Meetings sheet sync (optional)

Pulls the meetings workbooks (e.g. the ADIPEC and Germany / GTC sheets) into the Meetings section, using the same Microsoft credentials as the tracker sync above. Add to the API container's environment:

- `SHEET_SYNC_MEETINGS_URLS` — one or more SharePoint / OneDrive sharing links, comma-separated. Unset = sync off.
- (testing only) `SHEET_SYNC_MEETINGS_FILES` — workbook paths on the server.

It runs on the same interval as the tracker sync (`SHEET_SYNC_EVERY_MINUTES`); admins also get a "Sync sheets" button on the Meetings page. A person is matched by event + company + name, so re-syncs update rather than duplicate; edits made in the app stay until that row changes in the sheet. The Azure app must be able to read the file (Files.Read.All, or Sites.Selected with the site granted) — a 403 in the run message means it can't. To undo: remove the variable and restart; meetings it created have a `sheet_key`.
