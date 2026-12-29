# Glow & Go

[![CI](https://github.com/KarenSamehS/glow-and-go/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/KarenSamehS/glow-and-go/actions/workflows/ci.yml)

An ordering system for a real small business in Egypt that buys from SHEIN UAE for its customers. Built with **NestJS, PostgreSQL, Prisma and React**.

**[Live site](https://glow-and-go-production.up.railway.app)** · **[Demo dashboard](https://glow-and-go-production.up.railway.app/demo)** (made-up data, no login)

![The dashboard, with made-up customer orders at every step](docs/images/customer-orders.png)

## The problem

Orders like these are usually taken in chat messages. Someone has to work out each price in another currency, remember who paid a deposit, check transfers by hand, and work out later whether it made money.

There is no payment gateway: customers pay by InstaPay, a bank transfer app, and send a screenshot. So the hard part is not a list of orders. It is **never counting money twice, losing an order, or letting a price change after it was agreed**, while two people press buttons at the same moment on slow phones.

| Customers                                       | The owner                                             |
| ----------------------------------------------- | ----------------------------------------------------- |
| Send a SHEIN cart or single items               | Confirms every price, with a suggestion to start from |
| Pay a deposit, and later the balance            | Checks each transfer, then confirms or rejects it     |
| Follow the order without an account             | Groups customer orders into one SHEIN order           |
| Choose delivery or pickup once the items arrive | Sees the costs and profit of each SHEIN order         |

| Placing an order                               | Following it                                          | Costs and profit (made-up amounts)                           |
| ---------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------ |
| ![The order form](docs/images/place-order.png) | ![An order that arrived](docs/images/track-order.png) | ![What one SHEIN order earned](docs/images/order-profit.png) |

## How it fits together

```mermaid
flowchart LR
  customer([Customer]) --> site
  owner([Owner]) --> site
  visitor([Demo visitor]) --> demo

  subgraph browser [In the browser]
    site["React site<br/>and dashboard"]
    demo["Demo dashboard<br/>recorded answers, no server"]
  end

  subgraph server [One server, one Docker image]
    api["NestJS API<br/>limits, login, validation"]
    rules["Orders, payments,<br/>batches, pricing"]
    worker["Email worker<br/>retries with longer waits"]
    api --> rules
  end

  site -->|"/api/v1"| api
  rules -->|"transactions, row locks"| db[("PostgreSQL<br/>orders, payments,<br/>email queue")]
  worker -->|"claims due emails"| db
  rules --> images["Cloudinary<br/>payment screenshots"]
  worker --> email["Resend<br/>emails to the owner"]
  api -->|"help questions"| ai["Gemini<br/>embeddings and answers"]
```

One NestJS app serves both the API and the built site. In the code and the database, a SHEIN order is a **batch**, and a customer's order is an **order**.

## The interesting parts

**Two things at the same moment.** Every change to an order first locks its row (`SELECT … FOR UPDATE`) inside a transaction, so two clicks happen one after the other and the second sees what the first did. Requests that lock several orders always take the lowest id first, so they cannot block each other. The tests confirm one deposit several times at once and check that the money counts once. → [`lock-order.ts`](api/src/orders/lock-order.ts), [`payments.e2e-spec.ts`](api/test/payments.e2e-spec.ts)

**The same request twice.** The form makes one `Idempotency-Key` and repeats it when it tries again. The same key returns the first order; the same key with other contents gets `422`. A test sends ten at once and expects one order. → [`idempotency-key.ts`](api/src/orders/idempotency-key.ts)

**One payment, counted once.** Payments use the same kind of key, one for each screenshot. A partial unique index in PostgreSQL refuses a second payment with that key on the same order, unless the first was rejected. The code checks first to give a clear answer, but the database has the last word. → [`schema.prisma`](api/prisma/schema.prisma)

**Emails that cannot get lost.** An alert is saved in the same transaction as the order it is about, then sent in the background, with up to six tries over about nine hours. Two servers never send the same one: each claims an alert in the database first. → [`alerts.service.ts`](api/src/alerts/alerts.service.ts)

**A help assistant that cites the guide.** The owner can ask how the app works in the dashboard. The API cuts [`docs/guide.md`](docs/guide.md) into sections, embeds each one once with Gemini and saves it in PostgreSQL. It then finds the sections closest to the question and has the model answer from those alone, naming each one it used. If no section is close enough, the model is not asked at all. A section is embedded again only when its text changes. It is off without a `GEMINI_API_KEY`. → [`help.service.ts`](api/src/help/help.service.ts), [`help.e2e-spec.ts`](api/test/help.e2e-spec.ts)

**Money.** Amounts are exact decimals in the code and text in JSON, never floating-point numbers. Each order keeps the exchange rate it was priced at. → [`pricing.service.ts`](api/src/pricing/pricing.service.ts)

**Security.** Passwords are hashed with Argon2. Access tokens last 15 minutes; the refresh token is in an `HttpOnly` cookie and only its hash is saved. A test reads every admin endpoint from Swagger and fails if one works without a login. Tracking gives the same answer whether the order number or the phone is wrong, and requests are limited per visitor. → [`auth/`](api/src/auth/)

## Why it is built this way

| Choice                               | Why                                                                                   | What it costs                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **One app**, not microservices       | One small business and one developer. Modules keep the parts separate                 | Everything is deployed together                                                       |
| **PostgreSQL** with real constraints | Money needs transactions, locks and unique indexes                                    | Some SQL is written by hand, because Prisma cannot describe every rule                |
| **A table as the queue**             | An alert and its order are saved together or not at all                               | It would not suit thousands of emails a minute                                        |
| **Prices confirmed by a person**     | SHEIN has no price feed for this, and reading its pages by program would break easily | The owner types each cart's items                                                     |
| **A demo with recorded answers**     | It cannot touch real customers, and needs no second server or shared password         | Nothing can be changed in it. To see the API work, [run it](#run-it) on your computer |

**Left out on purpose**

- **Redis:** a few emails a day and one server do not need a cache or a separate queue. The request limits are kept in memory, so a second server would need a shared store.
- **Payment webhooks:** no payment gateway is connected, so there is nothing to send them.
- **Multi-tenancy:** it is for one business.
- **Customer accounts:** the order number and the phone are enough to follow an order.

## Run it

You need [Docker](https://www.docker.com/products/docker-desktop/).

```sh
docker compose up
```

Once it is running, add ten made-up customer orders from another terminal:

```sh
docker compose exec api npm run demo
```

| Address                          | What you see                                                         |
| -------------------------------- | -------------------------------------------------------------------- |
| <http://localhost:5173>          | The site                                                             |
| <http://localhost:5173/admin>    | The dashboard. Log in with `admin@example.com` and `glow_local_only` |
| <http://localhost:5173/demo>     | The public demo                                                      |
| <http://localhost:3000/api/docs> | Every endpoint, to read and try (Swagger)                            |

That login works only on your computer. The [guide](docs/guide.md) explains every rule and endpoint, and how the live site is set up.

## Tests

More than 700 automated tests:

| Tests                  | What they cover                                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| **API, end to end**    | Real HTTP requests to a real PostgreSQL database, including requests sent at the same moment and wrong logins |
| **API, single parts**  | Prices, profit, allowed status changes, phone numbers, links and image types                                  |
| **Site and dashboard** | What people see and press, with a stand-in for the API                                                        |
| **Demo**               | Its recorded answers still match what the API says                                                            |

Every pull request also:

- checks formatting, lint and types;
- checks that the migrations match the Prisma schema;
- starts everything with Docker Compose, and takes one order through it to a paid deposit;
- builds the production image, limits it to the free server's 512 MB, and does the same.

A merge to `main` goes live only if all of that passes.

## Status

The site is online on [Railway](https://railway.com). Its emails, payment screenshots and request limits have been tested there. It has not taken a real customer's order yet.
