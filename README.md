# Glow & Go

A web app for taking and tracking Glow & Go's SHEIN orders. Customers send an order request, pay by InstaPay and follow their order; the owner manages prices, batches, payments and delivery from a dashboard.

**Status:** project setup (week 1). The site shows a placeholder page that checks the API is running. No order features exist yet.

## What is in here

| Folder or file             | What it is                                             |
| -------------------------- | ------------------------------------------------------ |
| `api/`                     | The API: NestJS and TypeScript                         |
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

GitHub runs the same checks on every pull request, and also starts the whole app with Docker Compose.

If you add a package with `npm install`, restart that part so its container installs it too: `docker compose restart api` or `docker compose restart web`.
