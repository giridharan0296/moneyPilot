# worth-management

Personal-finance app built with Expo SDK 57 and React Native.

## Run locally

Install packages once, or again after `package.json` changes:

```
npm install
```

### 1. Start Metro

```
npm run metro
```

This stops any Metro that is still running (an old one blocks port 8081), then starts a new one ([scripts/metro.mjs](scripts/metro.mjs)).

| Command | What it does |
|---|---|
| `npm run metro` | Stop old Metro, start a new one |
| `npm run metro -- --clear` | Same, with an empty Metro cache |
| `npm run metro -- --stop` | Only stop Metro |

Use `--clear` after files were added, deleted or renamed. Otherwise an old cache can show stale code or a "module not found" error.

### 2. Open the app on your phone

- **Development build already installed:** open it and it connects to Metro. The phone must be on the same Wi-Fi as the PC, or connected by USB.
- **Not installed yet, or a native module was added:** connect the phone by USB and run:

  ```
  npm run android
  ```

  This builds and installs the development build. The first build takes a few minutes.

The **preview** build from EAS is a standalone app. It does not connect to Metro, so it only has the code from when it was built.

## Tests

```
npm test
```

## Preview build (EAS)

```
npx --yes eas-cli@latest build --platform android --profile preview --non-interactive --no-wait
```

The command prints a link where you can follow the build and download the app.
