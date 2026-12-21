# Glow & Go

A web app for taking and tracking Glow & Go's SHEIN orders. Customers send an order request, pay by InstaPay and follow their order; the owner manages prices, batches, payments and delivery from a dashboard.

**Status:** price calculations (week 3). The API can estimate a price in EGP. It cannot take orders yet, and the site shows a placeholder page that checks the API is running.

## What is in here

| Folder or file             | What it is                                             |
| -------------------------- | ------------------------------------------------------ |
| `api/`                     | The API: NestJS and TypeScript                         |
| `api/prisma/`              | The database tables, migrations and starting data      |
| `api/src/pricing/`         | Every price calculation, in one place                  |
| `web/`                     | The site: React, Vite and TypeScript                   |
| `docker-compose.yml`       | Runs everything on your computer, including PostgreSQL |
| `.github/workflows/ci.yml` | Checks that GitHub runs on pull requests and on `main` |

`api/` and `web/` are separate projects, each with its own `package.json`.

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/), or Docker Engine with the Compose plugin.

```sh
docker compose up
```

The first start takes longer, because it downloads the images and packages.

| Address                               | What you see                         |
| ------------------------------------- | ------------------------------------ |
| <http://localhost:5173>               | The site                             |
| <http://localhost:3000/api/v1/health> | `{"status":"ok"}` from the API       |
| <http://localhost:8080>               | Adminer, for looking at the database |

The site should say "The API is connected." It may say "cannot be reached" while the API is still starting; refresh after a few seconds.

To log in to Adminer, choose **PostgreSQL** as the system, then use server `postgres`, username `glow`, password `glow_local_only` and database `glow_and_go`. These values work only on your computer. The live site will use its own secrets, which never go in Git.

Changes to files in `api/src` and `web/src` reload by themselves. If they don't on Windows, keep the project inside WSL, or restart with `docker compose restart api web`.

| To do this                                    | Run                      |
| --------------------------------------------- | ------------------------ |
| Stop                                          | `Ctrl+C`                 |
| Remove the containers, but keep the data      | `docker compose down`    |
| Remove the containers **and delete the data** | `docker compose down -v` |

## Prices

`PricingService` in `api/src/pricing/` does every price calculation, following the approved design. Money is always an exact decimal, never a floating-point number. In requests and answers it is text, such as `"1320.00"`.

To get an estimate while the app is running:

```sh
curl http://localhost:3000/api/v1/quotes -H 'Content-Type: application/json' -d '{
  "items": [{ "originalPriceAed": "100", "discountedPriceAed": "50", "quantity": 1 }],
  "city": "cairo",
  "deliveryMethod": "courier"
}'
```

Nothing is saved. The estimate leaves out heavy surcharges, and for Cairo it shows both delivery fees, because those are decided when the price is confirmed.

| Limit on an estimate | Value        |
| -------------------- | ------------ |
| Price of one piece   | 9,999.99 AED |
| Pieces of one item   | 99           |
| Different items      | 50           |

The exchange rate is read and set at `/api/v1/admin/exchange-rates`. **That address refuses everyone until the admin login is built in week 5.** A new rate must be above 0 and no more than 100, to catch typing 165 for 16.5. Rates are only added, never edited, so an order keeps the rate it was priced at.

## The database

`docker compose up` creates the tables and adds the starting data by itself. The starting data is:

- one admin account. On your computer it is `admin@example.com` with password `glow_local_only`. There is no login page yet;
- the first exchange rate, 1 AED = 16.5 EGP;
- the settings: 30% deposit, 20% discount limit, 24 hours to pay, and delivery fees of 70 EGP (Alexandria), 140 EGP (Cairo up to 2 kg) and 190 EGP (Cairo up to 5 kg).

The InstaPay address is **not** set. It has to be added, as the setting `instapay_address`, before customers can pay.

The seed only adds what is missing. It never changes a password, a rate or a setting that is already there. For the live site, run it with your own `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD`, never the ones above.

| File or folder              | What it is                                                   |
| --------------------------- | ------------------------------------------------------------ |
| `api/prisma/schema.prisma`  | The tables, as Prisma sees them                              |
| `api/prisma/migrations/`    | The SQL that builds them, including limits Prisma can't show |
| `api/prisma/seed.ts`        | The starting data                                            |
| `api/src/generated/prisma/` | Code Prisma writes for you. Not in Git; don't edit it        |

To change a table, copy `api/.env.example` to `api/.env` once. Then edit `schema.prisma` and, in `api/`, run `npm run db:migrate`. Commit the new migration with the schema. Never edit a migration that is already on `main`.

## Check your code

This needs [Node.js 24](https://nodejs.org). Run `npm ci` once in `api/` and once in `web/`, then use these inside either folder:

| Command             | What it does                              |
| ------------------- | ----------------------------------------- |
| `npm run format`    | Formats the code with Prettier            |
| `npm run lint`      | Looks for likely mistakes with ESLint     |
| `npm run typecheck` | Checks the TypeScript types               |
| `npm run build`     | Builds the production version             |
| `npm test`          | Runs the unit tests (`api/` only for now) |
| `npm run test:e2e`  | Runs the API tests (`api/` only for now)  |

`npm run test:e2e` needs PostgreSQL running: `docker compose up -d postgres`. It makes its own databases, named `glow_and_go_test_…`, and leaves yours alone.

GitHub runs the same checks on every pull request, and also starts the whole app with Docker Compose.

If you add a package with `npm install`, restart that part so its container installs it too: `docker compose restart api` or `docker compose restart web`.
