# Glow & Go guide

How the app works, for whoever runs or changes it. For what it is and why it is built this way, start with the [README](../README.md).

## What is in here

| Folder or file             | What it is                                             |
| -------------------------- | ------------------------------------------------------ |
| `api/`                     | The API: NestJS and TypeScript                         |
| `api/prisma/`              | The database tables, migrations and starting data      |
| `api/src/pricing/`         | Every price calculation, in one place                  |
| `api/src/orders/`          | Placing, tracking, pricing and moving orders along     |
| `api/src/batches/`         | Batches, the SHEIN shopping list, costs and profit     |
| `api/src/payments/`        | InstaPay payments, screenshots and refunds             |
| `api/src/alerts/`          | Emails to the owner, sent in the background            |
| `api/src/auth/`            | The admin login                                        |
| `api/src/settings/`        | The settings the owner can change                      |
| `web/`                     | The site: React, Vite and TypeScript                   |
| `web/src/order/`           | The order form                                         |
| `web/src/track/`           | Tracking an order, paying and choosing delivery        |
| `web/src/admin/`           | The owner's dashboard                                  |
| `web/src/demo/`            | The public demo of the dashboard                       |
| `web/src/index.css`        | The brand colors and fonts, for Tailwind               |
| `docker-compose.yml`       | Runs everything on your computer, including PostgreSQL |
| `Dockerfile`               | Builds the live site: the API and the site in one      |
| `.github/workflows/ci.yml` | The checks GitHub runs, and the deploy from `main`     |

`api/` and `web/` are separate projects, each with its own `package.json`.

## Run it

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/), or Docker Engine with the Compose plugin.

```sh
docker compose up
```

The first start takes longer, because it downloads the images and packages.

| Address                               | What you see                                  |
| ------------------------------------- | --------------------------------------------- |
| <http://localhost:5173>               | The site                                      |
| <http://localhost:5173/admin>         | The owner's dashboard                         |
| <http://localhost:3000/api/v1/health> | `{"status":"ok"}` from the API                |
| <http://localhost:3000/api/docs>      | Every API endpoint, to read and try (Swagger) |
| <http://localhost:8080>               | Adminer, for looking at the database          |

To place a test order, choose **Place order** on the site. If the API is still starting, the form says that the order may not have reached us; wait a few seconds and send it again.

To log in to Adminer, choose **PostgreSQL** as the system, then use server `postgres`, username `glow`, password `glow_local_only` and database `glow_and_go`. These values work only on your computer. The live site will use its own secrets, which never go in Git.

Changes to files in `api/src` and `web/src` reload by themselves. If they don't on Windows, keep the project inside WSL, or restart with `docker compose restart api web`.

| To do this                                    | Run                      |
| --------------------------------------------- | ------------------------ |
| Stop                                          | `Ctrl+C`                 |
| Remove the containers, but keep the data      | `docker compose down`    |
| Remove the containers **and delete the data** | `docker compose down -v` |

## Prices

`PricingService` in `api/src/pricing/` does every price calculation, following the approved design. Money is always an exact decimal, never a floating-point number. In requests and answers it is text, such as `"1320.00"`.

**Customers see no price until the owner confirms it.** They type no price either: they send links, and the site says that the price will be confirmed. The owner opens each link and types SHEIN's price in AED. The dashboard then suggests an EGP price for the item, which the owner can change. Nothing the customer can open shows SHEIN's price or that suggestion.

**Heavy items** (bags, shoes, coats, boots) are marked by the owner only, who types their price by hand. Customers are never asked whether an item is heavy.

| Limit on an order  | Value        |
| ------------------ | ------------ |
| Price of one piece | 9,999.99 AED |
| Pieces of one item | 99           |
| Different items    | 50           |

The exchange rate is read and set at `/api/v1/admin/exchange-rates`, after [logging in](#admin-login). A new rate must be above 0 and no more than 100, to catch typing 165 for 16.5. Rates are only added, never edited, so an order keeps the rate it was priced at.

## Orders

To try it, open <http://localhost:3000/api/docs>, choose `POST /api/v1/orders`, then **Try it out** and **Execute**. The example is filled in, and there is a second one for a cart. Put the order number you get, and the same phone, into `POST /api/v1/orders/track`.

- **A cart or single items:** the order form asks this first, then shows only the fields for that choice. A cart is one link (`cartUrl`), without sizes, colors or prices, because [the owner enters its items](#orders-sent-as-a-cart). An order has one or the other, never both.
- **Sending twice** makes one order. Each order needs an `Idempotency-Key` header, a random UUID that the page makes when the form opens and sends again if it repeats the request. The page keeps the key and what was typed until the order is placed or the tab is closed, so a reload loses nothing. The same key returns the first order; the same key with different contents is refused with `422`. To place a second order in Swagger, change the key.
- **Order numbers** are random, such as `GG-7K4M2Q`, without characters that look alike.
- **Phones** must be Egyptian mobile numbers. `010…` and `+2010…` count as the same number.
- **Links** must be https links on `shein.com` or its subdomains. A link from the SHEIN app's Share button (`onelink.shein.com/…?shc=…`) was checked and is accepted. A shared cart and a shared product have the same kind of link, so the app cannot tell them apart. To change the list, edit `api/src/orders/is-shein-link.ts`.
- **Tracking** needs the order number and the phone. It gives the same answer whichever one is wrong, and never shows the name, address, exchange rate or suggested price. It lists the items with the confirmed price of each, and any that were taken off.
- **To pay**, the customer sends a screenshot of the InstaPay transfer to `POST /api/v1/orders/:number/payments`. See [Payments](#payments).
- **Delivery or pickup** is chosen after the order arrives in Egypt, with `POST /api/v1/orders/:number/delivery`. The order form only asks for the city. The fee is shown then and paid with the balance. The choice can be changed until the order goes out.
- **A payment is due** when the price is confirmed (the deposit, unless [it is skipped](#managing-an-order)), and when the order is out for delivery or ready for pickup (the balance).

One visitor can send 10 orders in 10 minutes and track 20 times a minute. After that the API answers `429`. These limits count each visitor's address, so the live site sets `TRUSTED_PROXIES` to the number of proxies in front of it. Too low and all customers share one limit; too high and a visitor can avoid it.

### The tracking page

`/track` asks for the order number and the phone, then opens `/track/order`. The browser keeps both with that page, not in its address, so a reload still works and the phone stays out of links, history and server logs.

The page shows one next step at a time: wait for the price, pay the deposit, choose delivery or pickup, or pay the rest. It asks the API again whenever the customer comes back to it, such as from the InstaPay app. The API decides what is due; the page only shows it. Times are shown in Egypt's time zone.

The page tells customers the rules on cancelling and refunds before they pay. To change the text, edit `web/src/track/PaymentCard.tsx`, and `web/src/track/NextStep.tsx` for the 24 hours to report a problem.

## The dashboard

**Two kinds of order.** On the screen, an **order** is what the owner places with SHEIN, such as "Order 3", and it holds many **customer orders**. In the code, the API and the database, and in the rest of this guide, these are a **batch** and an **order**.

Open <http://localhost:5173/admin> and log in with the account that `docker compose up` creates. Its email and password are `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `docker-compose.yml`, and work only on your computer.

| Page            | What the owner does there                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| Customer orders | Finds and adds them, enters a cart's items, confirms prices, moves orders along, sends refunds           |
| Payments        | Compares each screenshot with InstaPay, then confirms or rejects it                                      |
| Orders          | Types the rate, the AED paid, the weight charges and notes, and sees what each one earned                |
| Settings        | Changes the fees, the deposit, the discount limit, the InstaPay address and the customers' exchange rate |

- **Prices:** typing another price marks the item as heavy, because the API takes typed prices only for heavy items. The API works out every total, so the page never disagrees with what is saved.
- **A newer version** of the site can be put online while the dashboard is open. The page then asks for a refresh (`web/src/admin/NewVersion.tsx`), because the API may refuse what an older page sends.
- **WhatsApp messages** are in `web/src/admin/orders/messages.ts`. The button opens WhatsApp with the text written; nothing is sent until the owner presses send. The link goes to the tracking page, where the customer types the order number and phone.
- **The access token** is kept in memory only. A reload gets a new one with the refresh cookie.

The sections below describe the API behind these pages.

## The demo

`/demo` shows the dashboard with ten made-up customer orders, to anyone and without a login. Every price, fee and rate in it is made up too.

It has no server. `web/src/demo/demo-api.ts` answers inside the browser with what the real API said when it was recorded in `web/src/demo/recording.json`, so nothing there can read or change the live database, even for someone who is logged in to the real dashboard. Changes are refused with "This is a demo, so nothing is saved."

A test in `api/test/demo.e2e-spec.ts` makes the same ten orders and compares the API's answers with the recording. When you change what the API answers, it fails until you record again:

1. Start with an empty database: `docker compose down -v`, then `docker compose up`. **This deletes the data on your computer.**
2. `docker compose exec -T api npm run demo -- --record /tmp/recording.json`
3. `docker compose cp api:/tmp/recording.json web/src/demo/recording.json`

`docker compose exec api npm run demo` alone fills your own copy, where everything can be changed. It refuses a database that already has orders, or that is not on your computer. It sends as many orders as one visitor may in 10 minutes, so run it first. Your own copy keeps its made-up phone numbers whole, and one may belong to someone, so don't send them messages.

## Admin login

To try it without the dashboard, open <http://localhost:3000/api/docs>, choose `POST /api/v1/admin/auth/login`, then **Try it out** and **Execute**. The example is the account that `docker compose up` creates. Copy the `accessToken` from the answer, choose **Authorize** at the top of the page and paste it. The admin endpoints now work.

- **The access token** goes with every admin request and lasts 15 minutes.
- **The refresh token** gets a new access token, so the owner logs in once every 7 days. It is in a cookie that scripts cannot read, and the database holds only its hash.
- **Logging out** ends that login at once, on that device only.
- **Limits:** one visitor can try to log in 10 times in 15 minutes.
- The cookie is only sent over https. Chrome, Edge and Firefox make an exception for `localhost`; Safari may not.

`GET /api/v1/admin/orders` lists orders, newest first, 20 to a page. These filters can be used together:

| Filter        | Example              | Shows                                                   |
| ------------- | -------------------- | ------------------------------------------------------- |
| `status`      | `?status=requested`  | Orders with that status                                 |
| `batch`       | `?batch=3`           | Orders in the batch with that id                        |
| `phone`       | `?phone=01012345678` | Orders from that phone, however it was written          |
| `depositPaid` | `?depositPaid=true`  | Orders whose deposit is confirmed or skipped, or is not |
| `search`      | `?search=mariam`     | Part of a name, an order number or a phone              |
| `need`        | `?need=price`        | Orders that wait for the owner, see below               |
| `page`        | `?page=2`            | The next 20                                             |

`need` is `price`, `payment_check`, `batch`, `shein_order` or `delivery`. `GET /api/v1/admin/orders/needs` counts each of them.

To protect a new endpoint, put `@AdminOnly()` on it or its controller. A test reads every `/admin/` endpoint from Swagger and fails if one works without a login.

The live site needs its own `JWT_SECRET`, long and random. The API does not start without one. Changing it makes every access token stop working.

## Managing an order

These steps are for the owner, so they need the [admin login](#admin-login).

1. **Enter the items,** only if the customer [sent a cart](#orders-sent-as-a-cart).
2. **Confirm the price:** `POST /admin/orders/:id/confirm-price` with every item. The first time, each one needs SHEIN's prices (`originalPriceAed` and `discountedPriceAed`), because orders sent as single items come without them; after that, the saved ones stay unless new ones are sent. Heavy items also need a typed price for one piece; the others are calculated. The discount limit can be changed in the same request. The customer then has 24 hours to pay the deposit. `POST /admin/orders/:id/preview-price` takes the same request and answers with what it would come to, saving nothing. Items may still miss SHEIN's prices there; the totals are then null.
3. **It joins a batch by itself** once its deposit is paid: the open batch with the nearest ordering day that has not passed. Without one it waits, and joins when the next batch is made (`POST /admin/batches`). `POST /admin/batches/:id/orders` moves orders to another open batch.
4. **Buy the items:** `GET /admin/batches/:id/shopping-list` gives every link, description, size, color and quantity to buy for orders whose deposit is paid or skipped. It names the orders it leaves out because theirs is not.
5. **Set the delivery fee for Cairo:** `PATCH /admin/orders/:id` with `courierFeeEgp`, because it depends on the weight. Until then a Cairo customer can only choose pickup. Alexandria's fee comes from the settings.
6. **Move it along:** `POST /admin/orders/:id/status`. The API refuses any move that is not in this list, says why, and records each one it makes.

| Move                                                | What it needs                                                         |
| --------------------------------------------------- | --------------------------------------------------------------------- |
| Requested to quoted                                 | Made by confirming the price                                          |
| Quoted back to requested                            | Made by changing a cart's items before any payment                    |
| Quoted to deposit paid                              | Made by confirming payments that reach the deposit, or by skipping it |
| Deposit paid back to quoted                         | Made by undoing a confirmed deposit or a skipped one                  |
| Deposit paid to ordered                             | The order is in a batch                                               |
| Ordered to arrived                                  | Nothing more                                                          |
| Arrived to out for delivery, or to ready for pickup | The customer has chosen it                                            |
| Either one to delivered                             | The whole balance is confirmed                                        |
| Requested or quoted to cancelled                    | No confirmed payment, and none waiting                                |
| Quoted, deposit paid or ordered to cancelled        | Every item is out of stock. Money paid is then owed back              |

**No deposit for one customer:** `POST /admin/orders/:id/skip-deposit`, once the price is confirmed and before it expires or any payment is sent. The order goes ahead at once and joins the next batch, and the customer pays everything when it arrives. It is saved as `deposit_paid` with a deposit of 0, so every later step is the same as for other orders; the pages show it as "No deposit". It counts for that order only, not for the customer's next one. `POST /admin/orders/:id/ask-deposit` undoes it until the order is placed with SHEIN, as long as no money was sent. The time to pay is not extended, so the price may have expired by then.

**An item is out of stock, wrong or damaged:** `POST /admin/orders/:id/items/:itemId/remove`. The total is worked out again. A deposit that was already paid stays the same, so the difference comes off the balance.

**Deleting an order:** `DELETE /admin/orders/:id`, whatever its status. It removes the order for good, with its items, payments, screenshots, refunds, history and unsent emails. If a payment is waiting or confirmed, the API refuses unless `evenIfPaid=true` is sent, so a payment that has just arrived cannot disappear unseen. The dashboard sends it only after warning about that money. Two things follow:

- The profit of the batch it was in changes, because its items no longer count.
- Its payments and screenshots are gone, so nothing shows that those transfers were already used.

It is meant for trial orders and mistakes. To close a real order, cancel it, which keeps the record.

**The exchange rate:** an order keeps the rate from when it was requested. If a quote runs out, confirming the price again uses today's rate.

Every change to an order locks it first (`api/src/orders/lock-order.ts`). Two clicks at the same moment then happen one after the other, and the second sees what the first did.

### Orders the owner adds

For a customer who ordered by message, the owner adds the order: **Add a customer order** in the dashboard, or `POST /admin/orders`. It takes what the order form takes, plus the prices that [confirming a price](#managing-an-order) takes, so the price is confirmed at once. With a cart link, the items are still typed in, each with a description. `POST /admin/orders/preview-price` works out the total before anything is saved.

`depositPaidEgp` says what the customer paid. It has to be sent, and either way the order joins the next batch at once:

- **The deposit is paid:** any amount up to the total. It is saved as a confirmed payment without a screenshot, and that amount becomes the order's deposit. The balance is then the total less what was really paid. If it was a mistake, undo the payment, which brings back the usual deposit.
- **No deposit for this customer:** `0`. It is the same as [skipping the deposit](#managing-an-order) of an order from the site, and can be undone in the same way.

The customer tracks it with the order number and phone, as any other order. The phone can be left out, and added later under **Change details**. Until then nobody can track the order, so the owner records its payments and chooses delivery or pickup. No email is sent about it. It needs an `Idempotency-Key`, so sending it twice adds one order.

### Orders sent as a cart

The app does not read SHEIN's pages, so the owner opens the cart and enters what is in it.

1. `GET /admin/orders` shows the cart's link in `cartUrl`. While the order has no items, the cart still needs them, and `estimatedItemsEgp` is null.
2. `PUT /admin/orders/:id/cart-items` saves them: a short description, quantity and SHEIN's prices, with size, color and the item's own link if there are any. Each save replaces the whole list.
3. From there it is like any other order. The customer sees each description with its price once the prices are confirmed.

Prices cannot be confirmed while there are no items. The items can be corrected until the customer sends a payment. If the price was already confirmed, it is taken back and has to be confirmed again.

The shopping list and the profit table give both links for each item. Where `sheinUrl` is null, use `cartUrl`.

### Settings

`GET` and `PUT /admin/settings` read and save the deposit, the discount limit, the hours to pay, the delivery fees and the InstaPay address. A change applies from then on; prices that are already confirmed stay the same. `GET /settings/public` gives the site the only parts visitors need: the deposit, the hours to pay and the date of the next batch.

## Batch costs and profit

For the owner only. Customers never see any of it.

**Profit = prices told to customers − (AED paid × the batch's rate) − weight charges.** `api/src/batches/batch-profit.ts` works it out each time it is read, so it is never saved and cannot go out of date.

| To do this, under `/admin/batches/:id`                      | Endpoint                              |
| ----------------------------------------------------------- | ------------------------------------- |
| See every item with its link and prices, and the profit     | `GET /profit`                         |
| Save the batch's rate, what was paid for its items, or both | `PATCH /costs`                        |
| Add a weight charge. A batch can have many, and they add up | `POST /weight-charges`                |
| Correct or delete a weight charge                           | `PATCH`, `DELETE /weight-charges/:id` |

**Deleting a batch:** `DELETE /admin/batches/:id` removes it for good with its rate, weight charges and notes, whatever its status. Its orders are never deleted:

- Orders whose deposit is paid but that are not bought yet join the next open batch, or wait for one.
- Orders already bought from SHEIN keep their status and carry on, but in no batch, and never join another. So their profit is no longer shown.
- The paid prices of its items are erased, because they were at the rate of this batch.

- **The paid price** is for all the pieces of an item together, not for one piece.
- **The rate** is what 1 AED cost, one for the whole batch. It is separate from the exchange rate that customers are priced at.
- **The paid price in EGP** is worked out for each item and rounded to piasters. The total paid is those amounts added up, so the column always matches the profit.
- **Not final:** `isFinal` stays false while a paid price or the rate is missing, and `missing` says which. The app cannot know whether another weight charge is coming, so that does not hold it back.
- **Only items whose deposit is paid or skipped** can have a paid price. An order cannot leave its batch while its items have one.
- **Out-of-stock and refunded pieces** do not count as sales. What was paid for them still counts as a cost, so if SHEIN gives the money back, lower the paid price.
- **Delivery fees** are left out.

## Payments

Customers pay in the InstaPay app, then send a screenshot. They type no reference number. The owner compares the screenshot with InstaPay and confirms or rejects it. `PaymentsService` in `api/src/payments/` holds every rule.

| To do this                                    | Endpoint                             |
| --------------------------------------------- | ------------------------------------ |
| See payments, the ones waiting first          | `GET /admin/payments`                |
| Open the screenshot                           | `GET /admin/payments/:id/screenshot` |
| Confirm the amount that arrived               | `POST /admin/payments/:id/confirm`   |
| Reject it, with a note that the customer sees | `POST /admin/payments/:id/reject`    |
| Undo a mistaken confirm or reject             | `POST /admin/payments/:id/reopen`    |
| Record money that was paid outside the site   | `POST /admin/orders/:id/payments`    |
| Record money sent back                        | `POST /admin/orders/:id/refunds`     |

- **Sending twice counts once.** Each payment needs an `Idempotency-Key` header, a random UUID that the page makes for each screenshot that is chosen and sends again if it repeats the request. A rejected payment can be sent again with the same key. The database enforces this too.
- **One transfer used for two payments is not noticed.** The owner has to check in InstaPay that a transfer was not already counted. Until 26 December 2026 customers typed the InstaPay reference, and the app compared them. Those payments keep their reference, and the dashboard still shows it.
- **One payment waits at a time** on each order.
- **Part of a deposit** can be confirmed. The order then asks for the rest.
- **Recorded by the owner:** a payment made outside the site needs only its amount and an `Idempotency-Key`, and is confirmed at once. Before the order goes ahead it is the deposit: any amount is enough, also after the time to pay, and the order joins the next batch. Undoing it brings back the deposit that was asked for before. Later it counts toward the balance. It is refused while another payment waits.
- **Limits:** a payment is never confirmed above the balance, and a refund never goes above the money owed to the customer.
- **Screenshots** must be JPEG, PNG or WebP images of 5 MB or less, checked by content.

On your computer, screenshots are saved in a folder (`SCREENSHOT_FOLDER`). The live site needs `CLOUDINARY_URL`, because its own disk is wiped at every update. The API does not start with neither. The dashboard shows each one through a Cloudinary link that stops working after 10 minutes.

To try the whole flow while the app is running, use `.github/order-flow.sh`. It makes an order, confirms its price, pays the deposit and confirms it.

## Email alerts

The owner gets an email when an order is placed, when a payment waits to be checked, and when a customer chooses delivery or pickup or changes that choice. They are off until `RESEND_API_KEY` and `ALERT_EMAIL_TO` are set (see `api/.env.example`).

- **The queue is a table**, `email_alerts`. An alert is saved in the same step as its order, payment or choice, so it cannot be lost if the server stops. The customer never waits for an email.
- **If sending fails**, it tries again after 1 minute, 5 minutes, 30 minutes, 2 hours and 6 hours, then gives up. The order is still in the dashboard, and the reason is in `last_error`. A retry that comes due while the server is stopped or asleep happens when it next starts.
- **No email is sent twice**, even with two servers: each try is claimed in the database, and Resend ignores a repeated key for 24 hours.
- **No customer details** are in the emails, only the order number and amounts.

Why not Redis with a queue library: it would be one more service to run and pay for, and an order could be saved while its alert was lost between the two. A few emails a day do not need it.

## The help assistant

The **Help** page in the dashboard answers questions about how the app works, in English or Arabic. It answers from this guide only, and shows which sections it used, so the owner can check them. It is off until `GEMINI_API_KEY` is set (see `api/.env.example`). A free key comes from [Google AI Studio](https://aistudio.google.com/apikey).

- **How it finds an answer:** the guide is cut at its `##` and `###` headings. Each section is turned into an embedding (a list of numbers that stands for its meaning) and saved in the `help_sections` table. A question gets an embedding too, and the four sections closest to it go to the model with the question.
- **When nothing matches**, it says so and does not ask the model, so it cannot make up an answer.
- **When the guide changes**, only the sections that changed are embedded again, at the next question. Sections that were taken out are deleted.
- **What it sends to Google:** the guide's sections and the owner's questions. No orders, customers or payments.
- **Limits:** 20 questions in 10 minutes per visitor. Google's free tier also has a daily limit; when it is reached, the page says to try again later.

The closeness needed to count as a match is 0.58, measured with real questions on 29 December 2026: questions the guide answers scored 0.60 to 0.70 with their best section, and unrelated ones no more than 0.555. If answers use unrelated sections, raise `MIN_SCORE` in `api/src/help/help.service.ts`; if good sections are missed, lower it.

Why not pgvector: the guide has a few dozen sections, so comparing a question with every one takes well under a millisecond in TypeScript. A plain array column needs no database extension, so it works on any PostgreSQL.

## The database

`docker compose up` creates the tables and adds the starting data by itself. The starting data is:

- one admin account. On your computer it is `admin@example.com` with password `glow_local_only`;
- the first exchange rate, 1 AED = 16.5 EGP;
- the settings: 30% deposit, 20% discount limit, 24 hours to pay, and delivery fees of 70 EGP (Alexandria), 140 EGP (Cairo up to 2 kg) and 190 EGP (Cairo up to 5 kg).

The InstaPay address is **not** set. It has to be added with `PUT /admin/settings` before customers can pay.

The seed only adds what is missing. It never changes a rate or a setting that is already there, and changes the password only [when asked to](#a-forgotten-password). The live site does this at every start, with its own `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

| File or folder              | What it is                                                   |
| --------------------------- | ------------------------------------------------------------ |
| `api/prisma/schema.prisma`  | The tables, as Prisma sees them                              |
| `api/prisma/migrations/`    | The SQL that builds them, including limits Prisma can't show |
| `api/src/starting-data.ts`  | The starting data                                            |
| `api/src/generated/prisma/` | Code Prisma writes for you. Not in Git; don't edit it        |

To change a table, copy `api/.env.example` to `api/.env` once. Then edit `schema.prisma` and, in `api/`, run `npm run db:migrate` and `npx prisma generate`. Commit the new migration with the schema. Never edit a migration that is already on `main`.

## The live site

Three free accounts, plus one for emails. Each limit was read on the provider's own page on 25 December 2026.

| Part                | Where                                                 | Free limits                                                         |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------------------------- |
| API and site        | [Railway](https://docs.railway.com/pricing/free-plan) | 30 days with $5 of use, then $5 of use a month and 0.5 GB of memory |
| Database            | [Neon](https://neon.com/docs/introduction/plans)      | 1 GB, 100 compute hours a month, and going back up to 6 hours       |
| Screenshots         | [Cloudinary](https://cloudinary.com/pricing)          | 25 credits a month. One credit is 1 GB kept, or 1 GB shown          |
| Emails to the owner | [Resend](https://resend.com/pricing)                  | 100 a day, 3,000 a month                                            |

Railway needs no card. After the 30-day trial, choose the Free plan and deploy again, or the site stays off. On the Free plan it sleeps when nobody visits, and stops until the next month if it uses up its $5. The Hobby plan keeps it always on for $5 a month, which includes $5 of use.

### How an update goes live

1. A pull request is merged into `main`, and GitHub runs every check.
2. Railway waits for them, and goes on only if all of them pass.
3. Railway builds the `Dockerfile` and starts it. `api/src/live.ts` applies new migrations, adds missing starting data, then starts the server.
4. Railway switches to the new version once `/api/v1/health` answers. If a step fails, the old version keeps running.

So a migration must also work with the version before it, which is still running while the migration is applied.

### Setting it up

1. **Neon:** make a project with PostgreSQL 18 in AWS Europe Central 1 (Frankfurt). In **Connect**, turn **Connection pooling** off and copy the connection string. Migrations need a direct connection.
2. **Cloudinary:** copy the API environment variable, without `CLOUDINARY_URL=` in front and with the real key and secret in it.
3. **Resend:** make an API key that can only send. Without a domain of your own, emails can only go to the address you signed up with.
4. **Railway:** make an empty project with an empty service, and connect this repository to it, on the `main` branch. In **Settings**, choose the region **EU West**, turn on **Wait for CI**, and set the health check to `/api/v1/health`. It finds the `Dockerfile` by itself.
5. In **Variables**, add the values below, then press **Deploy**.
6. In **Settings**, **Networking**, generate a domain for port 8080.

| Value             | What to put                                              |
| ----------------- | -------------------------------------------------------- |
| `DATABASE_URL`    | Neon's connection string                                 |
| `CLOUDINARY_URL`  | `cloudinary://key:secret@cloud-name`                     |
| `RESEND_API_KEY`  | Resend's key                                             |
| `GEMINI_API_KEY`  | Optional: a Google AI Studio key, for the help assistant |
| `ALERT_EMAIL_TO`  | The address you signed up to Resend with                 |
| `ADMIN_EMAIL`     | The email you will log in to the dashboard with          |
| `ADMIN_PASSWORD`  | A new password for it, with at least 12 characters       |
| `JWT_SECRET`      | A long random text, with at least 32 characters          |
| `TRUSTED_PROXIES` | `2`. See [below](#request-limits-behind-railway)         |

`ADMIN_PASSWORD` is only used to create the account, so changing it later does nothing.

### A forgotten password

Only someone who can log in to Railway can do this. There is no "forgot password" link on the site for a stranger to try.

1. In Railway, open the service, then **Variables**.
2. Add `NEW_ADMIN_PASSWORD` with a new password of at least 12 characters, and press **Deploy**. The site starts again.
3. Log in with the new password. Every device that was logged in is logged out.
4. Delete `NEW_ADMIN_PASSWORD`. Until then it changes nothing more, but a password should not be left lying around.

If the password is refused, the update fails, the old version keeps running and Railway's log says why. The email is `ADMIN_EMAIL`, on the same page.

### Request limits behind Railway

`TRUSTED_PROXIES` tells the API which address belongs to the visitor. Railway does not document the number, so it was measured on the live site on 26 December 2026. With `1`, everyone who came through the same Railway proxy shared one limit. With `2`, each visitor has their own, and a made-up `X-Forwarded-For` does not get around it. Measure it again if the host changes.

### Checked on the live site

On 26 December 2026, with real free accounts and a made-up order:

- **Emails:** the alert for a new order reached the owner's inbox.
- **Screenshots:** a payment picture was saved in Cloudinary and showed in the dashboard.
- **Expiring links:** a link made to last 15 seconds opened after 12 seconds, and Cloudinary refused it with `401` after 20. The dashboard's links are made the same way and last 10 minutes.

Cloudinary lets a browser keep a picture for 30 days. So an old link can still open in the browser that already showed it, but not in another one. On a shared computer, clear the browser's saved files after using the dashboard.

## Check your code

This needs [Node.js 24](https://nodejs.org). Run `npm ci` once in `api/` and once in `web/`, then use these inside either folder:

| Command             | What it does                          |
| ------------------- | ------------------------------------- |
| `npm run format`    | Formats the code with Prettier        |
| `npm run lint`      | Looks for likely mistakes with ESLint |
| `npm run typecheck` | Checks the TypeScript types           |
| `npm run build`     | Builds the production version         |
| `npm test`          | Runs the unit tests                   |
| `npm run test:e2e`  | Runs the API tests (`api/` only)      |

`npm run test:e2e` needs PostgreSQL running: `docker compose up -d postgres`. It makes its own databases, named `glow_and_go_test_…`, and leaves yours alone.

GitHub runs the same checks on every pull request. It also starts the whole app with Docker Compose, and builds the live site's image and takes one order through it.

If you add a package with `npm install`, restart that part so its container installs it too: `docker compose restart api` or `docker compose restart web`.
