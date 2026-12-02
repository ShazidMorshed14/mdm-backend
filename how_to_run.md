# How to run

```bash
# 1. env
cp configs/.env.example configs/.env.development   # then edit values

# 2. Postgres + Redis
docker compose --env-file=./configs/.env.development up -d

# 3. install, migrate, seed
npm install
npm run migrate:dev          # applies prisma/migrations
npm run seed:dev             # roles, super admin, demo org, default policy

# 4. run
npm run dev                  # http://localhost:3340/api/v1  ·  Swagger: /api/docs
```

Login in Swagger with `POST /api/v1/auth/login` (`SEED_SUPER_ADMIN_EMAIL` / `SEED_SUPER_ADMIN_PASSWORD`), then paste
`accessToken` / `refreshToken` / `validateToken` into the Authorize dialog.

Devices are managed by one of two providers:
- **Manush Shield agent** (own app, no Google needed): [agent.md](src/modules/agent/agent.md) and `../manush-mdm-agent-app/README.md`.
- **Google AMAPI** (needs quota): [GOOGLE_SETUP.md](GOOGLE_SETUP.md).

Running backend, panel and agent together: [../RUN_GUIDE.md](../RUN_GUIDE.md).

After pulling new code, apply new migrations with `npm run migrate:dev` (or `npx dotenv -e ./configs/.env.development -- npx prisma migrate deploy`) and restart `npm run dev`.

## Production

```bash
docker build -t manush-mdm-backend:v1 -f Dockerfile.production .
# run with env vars from your secret store + mount the service-account key,
# and run `npx prisma migrate deploy` before rolling out.
```
