<div align="center">

<img src="assets/logo.png" width="120" alt="TrackerPotz logo">

# TrackerPotz

**Live match stats for Valorant, on iPhone and as a portable Windows app.**

[![iPhone](https://github.com/TwoPotz/TrackerPotz/actions/workflows/publish.yml/badge.svg)](https://github.com/TwoPotz/TrackerPotz/actions/workflows/publish.yml)
[![Windows](https://github.com/TwoPotz/TrackerPotz/actions/workflows/desktop.yml/badge.svg)](https://github.com/TwoPotz/TrackerPotz/actions/workflows/desktop.yml)

TypeScript · React Native · Expo · Rust · Tauri 2 · GitHub Actions

<a href="https://github.com/TwoPotz/TrackerPotz/releases/latest/download/TrackerPotz.exe"><img src="docs/download.svg" width="290" alt="Download TrackerPotz.exe for Windows"></a>

[Install on iPhone](#iphone)

</div>

TrackerPotz shows both teams of your current match on one screen: agent, rank, RR, account level, K/D, headshot % and win rate for all ten players. It also turns your own match history into trends, rankings and full scoreboards.

One TypeScript codebase drives both apps. The iPhone version needs nothing running on the PC. The Windows version is a single 3.7 MB `.exe`.

| Agent select | Live game | Career | Match detail |
|:---:|:---:|:---:|:---:|
| <img src="docs/screenshots/select.png" width="200" alt="Your team while picking agents, with countdown and roles"> | <img src="docs/screenshots/live.png" width="200" alt="Both teams with rank, K/D, headshot and win rate"> | <img src="docs/screenshots/career.png" width="200" alt="Rank card, averages and insights"> | <img src="docs/screenshots/match.png" width="200" alt="Scoreboard and round history of one match"> |

<sub>Screenshots use the built-in demo data.</sub>

## Features

- **Agent select.** Who has locked, the time left, missing roles, which of your agents could cover them, and each ally's recent record on their pick.
- **Live game.** Finds your match, shows which server hosts it and loads both teams, even if you open the app mid-game. Enemies appear once the match starts, never during agent select.
- **Parties.** Players who queue together share a group icon with the same number and color. In past matches this comes from Riot's data; in a live match Riot only tells your own party, so the rest are inferred from the last 20 games of each player. A group's first game together can't be detected until it ends.
- **Career.** Current and peak rank, averages, streak, last session, rank progress, RR over 7 days, top agents and maps, and ACS per game over your last 20 matches, filtered by mode. During a match, tap any player who shows their name to see theirs.
- **Match detail.** Round-by-round result and a ten-player scoreboard with K/D/A, ACS, ADR and headshot %. Tap a player for KAST, first kills, clutches and more.
- **Privacy by design.** Players who hide their name appear as "Hidden" with their stats, and the app never requests their name or links them to a named player's party. The only exception is your own party, whose members you already know. It leaves out what could identify them, such as their exact RR from Immortal up, and it doesn't show the level of anyone who hides it.
- **Demo mode.** Explore the interface without a Riot account.

## Architecture

```mermaid
flowchart TD
    UI["Shared UI and stats logic<br/>React Native + TypeScript"]
    UI --> T{"Transport"}
    T -->|iPhone| F["fetch"]
    T -->|Windows| R["Rust command<br/>host and method allowlist"]
    F --> API["Riot game servers"]
    R --> API
    W["Riot sign-in page<br/>WebView"] -->|session, iPhone| UI
    L["Riot Client<br/>local API"] -->|session, Windows| UI
```

The two platforms differ only in how they get a session and send requests. Metro picks the right file by extension (`transport.ts` or `transport.web.ts`), so the screens and the stats code are shared.

| Path | Contents |
|---|---|
| `src/riot/` | Authentication, API client, live match, stats, career |
| `src/ui/` | Screens and components |
| `App.tsx`, `App.web.tsx` | iPhone and Windows entry points |
| `desktop/src-tauri/` | Rust side of the Windows app |
| `test/`, `desktop/test/` | Unit tests, Riot Client simulator and Windows smoke test |

## Engineering decisions

**Rate limits.** Loading ten players means up to 50 match downloads. A shared queue sends three requests at a time: every rank first, then everyone's latest match, then older ones, so useful numbers appear early. A match is fetched once even when several players share it, and only the fields the app uses stay in memory. When Riot answers 429, all requests to that server wait as long as it asks.

**Sessions that outlive their token.** Tokens last an hour. The app renews them in the background behind a stable API object, so the match on screen and its stats survive the change.

**A portable app with low idle cost.** Tauri uses the WebView2 already in Windows instead of bundling Chromium. WebView2 doesn't report when its window is minimized, so Rust sends that event and polling stops. The app and most of its WebView2 processes run below normal priority, so the game gets the processor first.

**Tests against the real binary.** CI builds the `.exe`, runs it on Windows against a simulated Riot Client, and fails if it crashes, keeps polling while minimized or doesn't resume. Only a build that passes is released.

| Windows app, idle on its waiting screen | Measured in CI |
|---|---|
| Executable size | 3.7 MB |
| Private memory, WebView2 included | 101 MB |
| Physical memory, open / minimized | 322 / 75 MB |
| CPU | 0.06 % |
| Requests to the Riot Client while minimized (35 s) | 0 |

## Security

- **Passwords.** You sign in on Riot's own page or in the Riot Client. The app doesn't read or store your password.
- **Tokens.** The app never writes them to storage and sends them only to Riot. On iPhone, the WebView stores Riot's session cookie.
- **Least privilege on Windows.** The interface can't make network requests itself. Rust accepts only HTTPS to Riot's game servers and the public asset catalog, blocks redirects, allows only `GET` plus the one `PUT` that Riot uses to look up names, and never sends tokens to the catalog.
- **Self-signed certificate.** The Riot Client's local API uses one, so validation is off only in a separate client that talks to `127.0.0.1`.
- **Read-only.** No call changes the account or the match. The app doesn't read game memory or draw an overlay.

## Install

### Windows

<img src="docs/screenshots/desktop.png" width="300" alt="The Windows app showing both teams">

1. Download `TrackerPotz.exe` with the button below. There is no installer.
2. Run it. SmartScreen may warn you because the file isn't signed.
3. Open Valorant. The app follows whichever account is signed in to the Riot Client.
4. The pin in the bottom corner keeps the window above the others. The app remembers that choice, its size and its position.

<a href="https://github.com/TwoPotz/TrackerPotz/releases/latest/download/TrackerPotz.exe"><img src="docs/download.svg" width="290" alt="Download TrackerPotz.exe for Windows"></a>

It needs WebView2, included in Windows 11 and up-to-date Windows 10, which keeps its cache in `%LOCALAPPDATA%\dev.twopotz.trackerpotz`.

### iPhone

The app runs in Expo Go and is published from your own fork, with no Mac or PC.

1. Create an account at [expo.dev](https://expo.dev), install **Expo Go** and sign in.
2. Fork this repository and enable Actions in your fork.
3. Create an Expo access token and save it in your fork as the Actions secret `EXPO_TOKEN`.
4. Run the **iPhone app** workflow, then open TrackerPotz from your projects in Expo Go.

## Development

Requires Node 22. The Windows build also needs Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```sh
npm ci
npm start               # iPhone, through Expo Go
npm test                # unit tests
npm run typecheck
npm run desktop:build   # portable .exe, on Windows
```

## Status and limits

- Sign-in, Career and live game work with a real account and match. The agent select screen, progressive loading and background renewal are newer and have only been tested with simulated Riot responses.
- The Windows app has been tested against a simulated Riot Client, not yet with Valorant running.
- Live stats cover each player's last five competitive matches, a small sample.

> [!WARNING]
> TrackerPotz uses Riot's internal API, which has no official support, with your real session. Riot could penalize your account.

TrackerPotz isn't endorsed by Riot Games. Valorant and its assets belong to Riot Games. Agent, map and rank images come from [valorant-api.com](https://valorant-api.com).
