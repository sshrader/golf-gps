# Golf GPS test app

Shows the distance in yards to the green you marked for each hole.

Run locally: `npm start`, then open http://localhost:3000

Deploy: in Railway, New Project > Deploy from GitHub repo, then generate a domain.

Greens are saved in each browser. Use Export / Import to move them between devices.

## Players and admin

- `/` is for players: pick a published course and use GPS. No login.
- `/admin` is for setting up courses. Publishing needs `SYNC_CODE`.

## Cloud storage

In Railway, add a PostgreSQL database, then set these variables on the app service:

- `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
- `SYNC_CODE` = a passphrase you choose

Use "Save to cloud" and "Load from cloud" in the app.
