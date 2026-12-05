# Bolf Glitz

A browser-based arcade golf race: four golfers play the same hole at once, use
power-ups, and race to the match's podium-point target. Play against bots,
practice a course, or host an online room for friends.

## Run locally

The game is a static website. Serve the repository with any local web server:

```sh
python3 -m http.server 8000
```

Open `http://localhost:8000`. There is no build step or package installation.

For multiplayer on one computer, open `http://localhost:8000/?bus=1` in two
browser tabs, create a room in one tab, and join its four-letter code in the
other. This uses the browser's BroadcastChannel and does not contact Supabase.
Add `&lag=200` to simulate roughly 200 ms of incoming network latency.

## Online configuration

`config.js` contains the website's Supabase project URL, publishable key, admin
settings hash, and shared game tuning. The website uses the Supabase JavaScript
SDK for Realtime broadcast and presence. A publishable key is intended for
browser use; never put a service-role or other server secret in this file.

To deploy your own copy, configure a Supabase project with Realtime broadcast
and presence, use its project URL and publishable key, and host the static files
over HTTPS. Keep every player on the same game version; incompatible builds
show a refresh message. The host browser runs the authoritative simulation and
must stay connected for the match to continue.

The settings password prevents casual changes in the UI. It is a local lock,
not server-enforced authorisation. The current room protocol is intended for
trusted friends; it does not authenticate players or provide competitive
anti-cheat guarantees. Public competitive play requires backend-authorised
identities and results.

## Saves

On the standalone website, progress is stored in this browser's local storage.
It does not automatically transfer between devices or survive clearing browser
data. When hosted inside a Claude environment that supplies the `db` and `user`
capabilities, the game also uses that environment's account save.

Match and hole reward receipts are stored with progress so reconnecting or
receiving duplicate result packets does not award the same result twice.

## Regression checks

With Node.js 20 or newer:

```sh
npm test
```

The suite uses Node's built-in test runner and has no third-party dependencies.
It executes the JavaScript shipped in `index.html` with the real `config.js`.
Tests cover wall-collision gravity, deterministic snapshot recovery, final-drag
aiming, trajectory power limits, online result recovery, connection readiness,
and rematch profile updates. Multiplayer integration tests run two clients
through the real local-room implementation with controlled message delivery.

Canvas, DOM rendering, and browser network APIs are stubbed in these checks.
They complement a browser or phone play-through; they do not replace it.
GitHub Actions runs the same suite on pushes and pull requests.

## Code layout

The inline scripts in `index.html` contain the room transports, deterministic
simulation, bot planning, character appearance, and browser client. `config.js`
is the deployment configuration. The test helpers load these existing script
boundaries directly, so the website remains usable without a bundler.
