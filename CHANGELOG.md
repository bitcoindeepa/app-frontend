# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

Releasing: bump `version` in `package.json` and add a matching `## [x.y.z] - YYYY-MM-DD` section below in the release
PR to `main`. When it merges, the Release workflow tags `vx.y.z` and publishes a GitHub release with that section as
its notes. Keep unreleased work under `## [Unreleased]

## [3.0.0] - 2026-12-30

Members' accounts move to CeyPass (the shared Ceylon Cash account). A major version because the web's Log In with
Telegram is gone. **Needs app-backend v3.0.0: deploy the backend first, and see Upgrading.**

### Added

- **Sign in with CeyPass on the web**, and connect it from the Mini App (in Telegram or in the phone's browser, where
  passkeys work). Shown only while the backend has CeyPass on (#155, #159, #161, #180, #182).
- **CeyPass is required in the Mini App** when the backend says so: a full-screen step to connect it. Balance and
  cancelling a plan or an unpaid sale stay available there. Separate screens for a CeyPass used by another account, one
  that has to be connected again and an account on hold (#163, #165, #170, #171, #172, #184, #185, #187).
- **Details, identity verification and payout banks come from CeyPass** for connected members, with a payout account
  picker in Settings (#162, #166, #167).
- **Several wallets on the web**: a wallet switcher, "Set up your wallet" for members without one, and offers to add
  the wallets of Telegram accounts linked in CeyPass (#175, #178, #179, #186, #190).
- **Link Telegram from the web**, as a Get started step and any time in Settings (#164, #168, #181).
- **Pay a Lightning invoice** from the wallet, with a passkey approval for each payment on the web (#189).
- **Push notifications (web / installed app)**: Settings › Notifications turns them on for this device, with switches
  for buys and sales and for account updates, and a test. On iPhone they work in the Home Screen app (iOS 16.4+).
  Hidden inside Telegram and when the backend has push off (#177).
- **Analytics consent banner**, with Google Analytics 4, PostHog and the Meta Pixel. Each is off while its variable is
  unset (#176).
- Settings › Account shows the member's email, read from CeyPass (#192).
- One-time buys show in Activity as "Confirming" until PayHere confirms them. Already live as a hotfix (#156).
- `NEXT_PUBLIC_DISABLE_SELL` pauses selling with a toast. Already live as a hotfix (#173).

### Changed

- **Reward portfolio performance chart, redesigned.** One rupee axis with Value and Invested; the Bitcoin price line
  and its second axis are gone. Values and gain/loss read out above the chart (today, or the day under your finger)
  instead of a tooltip over the lines. Each day is valued at that day's buy price and the line ends today at the
  current price. Invested is a step line. The range switch shows only once there's more than 3 months of history
  (#160).
- A buy's status opens as a sheet with a three-step timeline, sized to its content. Already live as hotfixes (#157,
  #158).
- The member count comes from the backend instead of MongoDB (#169).
- "Log out of all devices" asks first, and the web's on-hold screen can show a support email (#188).
- Next.js 16.5.1. Already live as a hotfix (#174).

### Removed

- **Log In with Telegram on the web.** The browser signs in with CeyPass or a passkey. The Mini App's own sign-in is
  unchanged (#163).
- `NEXT_PUBLIC_GA_ID`, replaced by `NEXT_PUBLIC_GA_MEASUREMENT_ID` (#176).

### Fixed

- The portfolio chart showed real amounts in its axis and tooltip while balances were hidden. They now show `****`
  and the axis labels are hidden (#160).
- The Mini App signs in again right after "Log out of all devices" (#183).

### Security

- The passkey lock fixes of 2.3.0 (#147) now also cover the CeyPass sign-in: the lock is skipped after it only when the
  backend had confirmed the browser was signed out.

### Upgrading

- Deploy app-backend v3.0.0 first, with CeyPass set up. Without it the web has only passkey sign-in.
- `NEXT_PUBLIC_*` variables are read at build time: set them before the production build. `NEXT_PUBLIC_GA_ID` is no
  longer read, so Google Analytics stops until `NEXT_PUBLIC_GA_MEASUREMENT_ID` is set.
- Optional: `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST`, `NEXT_PUBLIC_META_PIXEL_ID`,
  `NEXT_PUBLIC_SUPPORT_EMAIL`. Push notifications need the backend's VAPID keys.

## [2.3.0] - 2026-11-28

Needs app-backend v2.2.0 (plan switch, and the LKR value of P2P sends). Deploy the backend first.

### Added

- Bank statement PDFs with a password are unlocked on the device: the Add bank account sheet asks for the password,
  removes it with qpdf (WebAssembly, loaded only for locked PDFs) and uploads only the unlocked copy. The password
  never leaves the device, and a locked PDF is never uploaded (#151).
- `NEXT_PUBLIC_TELEGRAM_MINI_APP_DEEP_LINK` and `NEXT_PUBLIC_TELEGRAM_MINI_APP_URL` override the Mini App links
  ("Prefer Telegram?" and the error page). Unset keeps the named Mini App (#144).
- Tests: Vitest with MSW and Testing Library, covering `src/lib`, the platform layer, the session, app lock, passkey,
  send and sell hooks, and the main screens. CI runs them on every PR (#145, #146, #148, #149, #150).

### Changed

- **Change plan without cancelling first.** "Change plan" now opens the plan picker. The member picks a new plan and
  pays for it in one checkout (`switch: true`); the old plan keeps running until that first payment goes through, so
  an abandoned checkout no longer leaves them without a plan. A cancelled checkout says nothing changed (#153).
- LKR preset chips in the Calculator and Buy sheets show whole rupees (`රු. 25,000`), not `.00` (#143).

### Fixed

- The Sent screen showed Value ≈ රු. 0.00 for every send. It now shows the value at the rate the Review screen quoted
  (`value_lkr` from the backend), and hides the row when there is none (#152).
- "1 sat", not "1 sats", wherever an amount is shown (#152).

### Security

- A cancelled or failed "Log In with Telegram" no longer opens the app without the passkey lock. The lock is skipped
  after a login only when the backend had confirmed the browser was signed out (#147).
- The passkey lock covers every signed-in page, including `/verification` (KYC details), `/plans` and `/payment`,
  not only the dashboard. Pages opened with Back/Forward and sheets or dialogs that appear while it's locked can't be
  used behind it (#147).
- Turning off "Ask when opening the app" always asks for the passkey, even when the session is already unlocked
  (#147).
- Signing out, an expired session or signing in as another account in the same tab (passkey sign-in) clears all
  cached account data first, so one account's details never show to the next (#147).

## [2.2.0] - 2026-11-26

### Added

- BTC / LKR / USD calculator, opened from a button on the Total value card as a bottom sheet. Type in LKR, USD, BTC
  or sats and the others follow, using our buy price before fees (#131, #139).
- Settings › App lock has an "Ask when opening the app" switch. Sends and sale payments still ask for a passkey every
  time. Needs app-backend v2.1.0; against an older backend the app always asks on open (#140).
- Hand-drawn animated logo, a glow and loading bar on the start screen, and a theme switch that spreads from the tap
  (#129).
- GitBook-ready user guide in `docs/user-guide/` (#105).
- OpenSSF Scorecard workflow (#130).

### Changed

- New app icon: white දීප on Satoshi Orange with a slight gradient, for the home screen, PWA install and the
  Apple touch icon. The browser favicon is now just the දීප on a transparent background. The full icon kit (iOS,
  Android, macOS, Windows, web, source SVGs) is in `design/app-icon/` (#138).
- Logging in with Telegram on the web returns to the app unlocked, without the passkey lock screen. The backend
  session stays locked, so sends, sale payments, bank account and passkey changes still ask (#141).
- The Send confirm button is a plain button instead of press-and-hold. Sell still uses press-and-hold (#141).
- Rupee amounts always show two decimals, for example `රු. 45,700.00` (#141).
- White text on the Total value card has a soft shadow so it reads on the photo (#141).

### Fixed

- On the landing screen of the installed PWA, the status bar, bottom bar and `theme-color` now match the card, and
  the page no longer scrolls to show a dark band at the bottom (#129).
- "Prefer Telegram?" and the error page's "Open this in Telegram" open the Mini App instead of the bot chat (#129).

## [2.1.0] - 2026-11-25

### Added

- Sign in with a passkey on the web (#137).
- Optional passkey app lock for the web/PWA, managed in Settings › App lock. Every send and sale payment on the web
  now needs a passkey approval (#136).
- Wallet balances split spendable sats from savings-pot funds, with pot balances in sats and LKR (#132).
- Balance hints open a breakdown sheet of spendable funds, savings pots and amounts tied up in payments; sell and
  send say "movable sats" (#134).

### Changed

- Send and sell limits and presets use the spendable balance, and validation explains the breakdown when
  savings-pot funds affect a limit (#132, #134).
- Sheet animations, sell label, plan icon preload, chart ranges and a CeyFi-style tab bar (#126).
- Refreshed news, buy/sell/send, sheets, plans, wallet and result screens (#123).
- Updated README and added a markdownlint config (#124).

### Fixed

- The wallet summary refetches after 10 s instead of 5 min, and selling refreshes related balances (#133).
- Haptics, activity drawer, buy amount and result screen fixes (#125).
- Plans say PayHere takes bank payments only, not cards (#127).

## [2.0.1] - 2026-11-20

### Added

- Sales show and deduct the bank charge (#121).

## [2.0.0] - 2026-11-20

A ground-up revamp of the app.

### Added

- Web and installable PWA support alongside the Telegram Mini App (#97).
- Backend sessions: cookie login on the web, token exchange in the Mini App (#116).
- Send sats to other users and by `@username`, with claimable Bitcoin Deepa usernames (#107, #113).
- Sell sats to a bank account, with the fee in LKR and sales in the activity history (#101, #102, #110, #111).
- One-time buy screen and payment return status (#103).
- Profile page, DiceBear profile pictures and a News tab (#101, #112, #119).
- Pull-to-refresh, payment confetti and an offline banner.

### Changed

- v3 UI revamp on our own Base UI components, replacing `telegram-ui` (#108).
- React 19, Tailwind 4 and a faster Mini App launch.
- The browser calls the backend directly; Next.js proxy routes removed (#94, #96).
- Plan picker shown in the Plans tab (#114).

### Fixed

- Activity shows each purchase once and no longer lists chargebacks as rewards (#104, #106).
- Swipe down dismisses sheets without scrolling the sheet behind (#115).

## [1.0.0] - 2025-06-30

First release. See the [v1.0.0 release notes](https://github.com/bitcoindeepa/app-frontend/releases/tag/v1.0.0).

[Unreleased]: https://github.com/bitcoindeepa/app-frontend/compare/v2.2.0...HEAD
[2.2.0]: https://github.com/bitcoindeepa/app-frontend/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/bitcoindeepa/app-frontend/compare/v1.0.0...v2.1.0
[1.0.0]: https://github.com/bitcoindeepa/app-frontend/releases/tag/v1.0.0
