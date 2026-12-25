# ◈ SKILL ISSUE

**The Ego Wars.** A scoreboard for colleagues who are all always right.
Friendship is temporary. Evidence is permanent.

[![GitHubActionsBuilds](https://github.com/Sparkleypie/SkillIssue/actions/workflows/githubactionsbuilds.yml/badge.svg)](https://github.com/Sparkleypie/SkillIssue/actions/workflows/githubactionsbuilds.yml)

## How it works

- **Claim a point** and your opponent has to approve it, reject it or dispute it.
- **A rejection is not the end**: you can fight it or let it go.
- **Admit defeat** and your opponent gets the point immediately. The button does not make this easy.
- **Disputes** go back and forth: both sides take turns answering until one gives in.
- **Second opinion**: either side of a dispute can call in the other players. The accused can do so
  once the claimant has answered. One verdict decides it, or with three or more others the first
  side that gets two.
- **Silence is not a defense**: every turn lasts three days, with a reminder after one. After that
  the other players decide. If there are none, whoever stayed silent loses. Not fighting a
  rejection means it stands. Once the others have had three days, being ahead is enough.
- Lose three times in a row and you enter **Salty Mode** as an *Unreliable Source*.
- **Everything is on the record**: every player can read every claim, argument and verdict.
- There are also statistics, who beats whom, monthly champions, achievements, a Hall of Shame and seasons.

Scores update live on every device, and the site can be installed as an app on your phone.
Turn on notifications in Settings to hear about every claim, confession and dispute right away.

Everyone with an account plays, and anyone can take on anyone.
Only an admin can create accounts and start a new season. Whoever gets a
password from an admin has to replace it at the first sign-in.

## Run it with Docker

```sh
docker run -d --name skillissue -p 3000:3000 -v skillissue-data:/data --restart unless-stopped ghcr.io/sparkleypie/skillissue:latest
```

Or use the included [docker-compose.yml](docker-compose.yml) with `docker compose up -d`.

Open <http://localhost:3000>. On the first boot you create the admin account. Whoever gets there
first becomes the admin, so do this before you share the link.

Everything is stored in one SQLite database in the `/data` volume. If you mount a folder instead
of a volume, it has to be writable for user id 1000.

An admin can download a backup of the whole game in the admin panel. It contains every account,
so keep it private. To put one back, stop the container, remove `skillissue.db`,
`skillissue.db-wal` and `skillissue.db-shm` from the data folder, and put the backup there as
`skillissue.db`.

| Variable      | Default                             | Purpose                                                      |
|---------------|-------------------------------------|--------------------------------------------------------------|
| `PORT`        | `3000`                              | Port inside the container                                    |
| `DATA_DIR`    | `/data`                             | Folder for the database                                      |
| `TZ`          | `UTC`                               | Time zone that decides when a month starts                   |
| `TRUST_PROXY` | `loopback, linklocal, uniquelocal`  | Reverse proxies that may report the visitor's address and HTTPS |
| `PUSH_CONTACT` | `https://example.com`               | A `mailto:` or `https:` address where push services can reach you |

Put it behind a reverse proxy with HTTPS if it is reachable from the internet. Phones also need
HTTPS to install it as an app and to get notifications. On an iPhone, notifications only work after
adding the app to the Home Screen.

Notifications travel, encrypted, through the push service of the browser: Google, Apple, Mozilla
or Microsoft. The container needs outgoing HTTPS for that.

## Run it locally

Needs Node.js 24 or newer.

```sh
npm install
npm run dev
```

Open <http://localhost:5173>. A local admin is created for you: `Blackstar` with password
`superanus123`. That account comes from [dev.env](dev.env), which is only used by `npm run dev`
and only listens on your own computer. The container does not have it.

The local database is `data/skillissue.db`. Delete the `data` folder to start over.

Notifications do not work in `npm run dev`. To try them, use `npm run build` and `npm start`.

| Command         | Purpose                                                    |
|-----------------|------------------------------------------------------------|
| `npm test`      | Run the tests                                              |
| `npm run build` | Build the web app into `dist`                              |
| `npm start`     | Run the built app like the container does, with first boot setup |

## Tech

Vue 3 and Vite, Express, and the SQLite that is built into Node.js. The rules of the game live in
[server/game.js](server/game.js).

Every push builds a container for amd64 and arm64 and publishes it to
[ghcr.io](https://github.com/Sparkleypie/SkillIssue/pkgs/container/skillissue): `latest` and
`1.0.x` from `main`, `beta_<branch>` and `1.0.x-beta` from other branches.
