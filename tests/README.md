# Muster browser and API tests

Playwright tests for Muster, written in TypeScript. They run against a real backend and a real PostgreSQL database; nothing is stubbed except a few error responses the backend rarely produces.

- 160 browser tests in `specs/ui`, each run on three projects: desktop Chromium, iOS WebKit and Android Chrome.
- Four of those are smoke journeys: full flows with two signed-in users in separate browsers.
- Over 130 API tests in `specs/api`, ported from the old `backend/e2e` suite onto the same clients and fixtures. They need no browser and run in a few seconds.

## Running

Requirements: Node LTS, the backend running on `:8088`, and its database reachable.

```bash
cp .env.example .env      # set DATABASE_URL to the database the backend uses
npm install
npx playwright install chromium webkit
```

| Command | What it runs |
|---|---|
| `npm test` | every project |
| `npm run test:ui` | the three browser projects |
| `npm run test:api` | the API project |
| `npm run test:smoke` | the four smoke journeys (`@smoke`) |
| `npx playwright test inbox --project=ui-chromium` | one spec on one project |
| `npm run lint && npm run typecheck` | ESLint (with the Playwright rules) and `tsc` |

The frontend is started for you. Locally, Playwright reuses a dev server already on `:5173` or starts `npm run dev` in `../frontend`. With `CI=1` it builds the frontend and serves the production build, which is what CI does.

`DATABASE_URL` is needed because the suite reads and writes a few things no API exposes: it mints email-verification tokens and login codes, and moves an outing's start time to set up a started or finished outing.

## Layout

```
src/
  api/        typed clients, one per resource; they throw ApiError on a non-OK response
  data/       input builders, the database helper, and the app's fixed copy
  fixtures/   the test object: actors, sessions, page objects
  pages/      page objects; pages/components for parts shared by pages
  utils/
specs/
  api/        API specs
  ui/         browser specs, one file per page or flow; smoke.spec.ts holds the journeys
```

Imports use aliases: `@api`, `@data`, `@fixtures`, `@pages`, `@utils`.

## How a test is built

```ts
test("The sender sees it as waiting", async ({ createActor, loginAs, inbox }) => {
    const [host, hiker] = await Promise.all([createActor(), createActor()])
    const outing = await host.outings.create()
    await hiker.outings.joinRequest(outing.id)
    await host.conversations.startDM(hiker.hiker.id)

    await loginAs(host)
    await inbox.goto()
    const row = inbox.row(inbox.dmList, hiker.hiker.name)
    await expect(row.status).toHaveText(INBOX_STATUS.waiting)
    await expect(inbox.requestsSection).toBeHidden()
})
```

- `createActor()` signs up a new hiker through the API, verifies the email, logs in, and returns an actor with its own request context and one client per resource (`actor.auth`, `actor.outings`, `actor.comments`, `actor.conversations`, `actor.notifications`, `actor.hikers`). Contexts are disposed after the test.
- `loginAs(actor)` copies that actor's cookies into the browser.
- Page objects (`inbox`, `detailsPage`, `conversations`, and so on) are fixtures bound to the test's page.
- `openAs(actor)` opens a second browser context signed in as another actor and returns its page. It is closed after the test.
- `db` is a worker-scoped database client.

## Conventions

Setup and scope

- Set up through the API, then open the page. Only the behaviour under test goes through the browser.
- One behaviour per test. The title states the expectation, so a red test names what broke.
- Every test creates its own actors and data. Nothing is shared and nothing is cleaned up.
- Independent API calls run in `Promise.all`; calls whose order matters are awaited one by one.

Assertions

- Prove the state before an action when asserting a change. For a move, check both sides: arrived in the new place and gone from the old one.
- After an action, ask of each assertion whether it was already true before the click.
- A "hidden" or "absent" assertion comes after something that proves the page has its data.
- No conditionals in tests. Cases that differ only by data are generated as separate tests.
- Fixed app strings live in `src/data/copy.ts`. Strings built from a test's own input stay as literals.

Page objects

- Locators are read-only fields; methods are user actions.
- An action method waits for the page to settle (a form closing, an input clearing) and does not assert the outcome. Failure-path tests use the locators directly.
- A row or card is its own small class that takes one locator (`OutingCard`, `InBoxRow`, `ChatMessage`).

Locating

- Role and accessible name first, then label, then `data-testid`. Never CSS-module classes or positions.
- The app supports this: sections are named regions, form errors are `role="alert"`, notices are `role="status"`, repeated buttons name their subject (`Remove {name}`), and test ids are fixed kebab-case names, never user data.
- Copy a test id from the component file; do not retype it.

Waiting and live updates

- No fixed sleeps and no bare `page.reload()`.
- To wait for a response, start `page.waitForResponse` before the action and await it after.
- A test of a live update opens the page first, makes the change through the API or a second browser, and asserts with no reload. A wait for the event stream starts before `goto`.
- Read `page.url()` only after `toHaveURL` has waited for the navigation.
- To find a card on the browse page use `browsePage.showCard(title)`, which clicks "Load more" as needed.

Trusting a test

- See a new test fail once before trusting it.
- Run new or changed tests with `--repeat-each=10` on the three browser projects.
- A rare failure gets a trace before a fix (`--trace retain-on-failure`). If the cause is in the app, fix the app; a retry in the test would hide it from users too.

## Smoke journeys

`specs/ui/smoke.spec.ts` is written the other way round from the feature specs: everything goes through the browser, each stage is a `test.step` with one checkpoint, and two people use two browsers.

1. A hiker joins an outing: the host creates it, the hiker finds it on browse and asks to join, the host accepts, the hiker sees it live and under My outings.
2. Two members start messaging: a message from the roster, the bell notification, accept, a reply that arrives live.
3. A new user signs up, verifies the email, logs in and asks to join.
4. The host cancels an outing: the member sees it live and is notified.

## CI

`.github/workflows/ci.yml` runs on every pull request to `main`. After the Go checks it starts a PostgreSQL container, migrates it, boots the backend, then lints, type-checks and runs this suite against a production build of the frontend. Tests retry twice in CI and never locally.The HTML report and traces are uploaded as the `playwright-report` artifact on every run.
