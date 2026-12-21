# Contributing to Tellio

Thanks for helping. Tellio is maintained in spare time, so a reply can take a
while; a small, focused pull request is the fastest to get merged.

## Before you start

- **Never paste a real list link, username or password** anywhere: issues,
  pull requests, screenshots, logs or tests. Use the demo panel.
- Requests for lists, providers or channels are closed without reply. Tellio is
  a player; it has no content and will not link to any.
- For a big change, open an issue first so we can agree on the approach.

## Run it

```bash
npm ci
npm run demo        # a demo Xtream panel with legal content
npm run dev:web     # the app in your browser, http://localhost:5173
```

Paste the link the demo prints. In a desktop browser every screen works, but
video plays only in the Android app (`npx cap sync android`, then
`./gradlew assembleDebug` in `android/`). The demo works on a TV or phone on
the same Wi-Fi too.

## Before you open a pull request

`npm run build:web` must pass: it runs the i18n and platform checks, the type
check, lint, the unit tests and the build. CI runs the same, plus a secret scan
and a debug APK build.

- Add or update a unit test for the behaviour you change (`*.test.ts`, next to
  the code, run with `npm run test:unit`).
- New user-facing text goes in `src/lib/i18n.ts`, in all eight languages.
  A rough translation is fine; native speakers can fix it later.
- One app runs on a TV with a remote, on a phone with touch, and in a desktop
  browser. Read [CLAUDE.md](CLAUDE.md) before touching navigation or input:
  every "is this a TV?" decision goes through `src/webShell/deviceClass.ts`.

## Language

Part of the code and comments is in Portuguese (the provider layer in
`src/lib/provedor/` and the phone remote in `src/lib/controle/`). Pull requests
and issues in English or Portuguese are both welcome.

## License

By contributing, you agree that your contribution is licensed under
[GPL-3.0-or-later](LICENSE), like the rest of the project.
