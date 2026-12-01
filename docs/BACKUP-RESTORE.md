# INKHUB Backup & Restore (PostgreSQL 15)

Tools verified in-container: `pg_dump 15.20`, `psql 15.20` (version-matched to server).

## Backup (manual, local)

```powershell
# From C:\Users\Software\inkhub-medusa. Dumps go OUTSIDE the repo (never commit data).
$stamp = Get-Date -Format 'yyyy-MM-dd'
docker exec inkhub_postgres pg_dump -U postgres -d inkhub_medusa > "C:\Users\Software\inkhub-backups\inkhub_medusa_$stamp.sql"
```

- Plain-SQL format: portable, greppable, restorable with `psql` alone.
- Retention: keep **7 daily files**; prune older ones:
  ```powershell
  Get-ChildItem 'C:\Users\Software\inkhub-backups\inkhub_medusa_*.sql' |
    Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-7) } |
    Remove-Item
  ```
- Backups contain business data (later: customers, orders). Never commit them,
  never paste them into chats/logs. Production will need encryption + off-site copies.

## Test restore (into a SEPARATE database — never the live one)

> Run only with explicit approval. The commands below are safe by construction
> (separate `inkhub_medusa_restore_test` DB), but confirm before executing.

```powershell
docker exec inkhub_postgres psql -U postgres -c "CREATE DATABASE inkhub_medusa_restore_test;"
Get-Content 'C:\Users\Software\inkhub-backups\inkhub_medusa_<date>.sql' |
  docker exec -i inkhub_postgres psql -U postgres -d inkhub_medusa_restore_test
docker exec inkhub_postgres psql -U postgres -d inkhub_medusa_restore_test -t -c "SELECT count(*) FROM mikro_orm_migrations;"
# Expect 189. Spot-check domain counts (product, region) against live, then drop:
docker exec inkhub_postgres psql -U postgres -c "DROP DATABASE inkhub_medusa_restore_test;"
```

## Forbidden operations

- Never `DROP`/overwrite `inkhub_medusa`. No restore targets the live DB.
- Never `docker compose down -v` (destroys the `inkhub_postgres_data` volume).
- Never delete existing migrations; restore validation compares against the ledger.
