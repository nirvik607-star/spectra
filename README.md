# Spectra

Spectra is a standalone React 19 and WebGL2 audio visualizer. It includes three
shader modes plus a creator lab that provides a prompt contract and a sandbox
for testing compatible visualizer modules.

The built-in demo audio is synthesized in the browser with Web Audio. No music,
album art, or other third-party media is bundled. You can also upload a local
audio file or, where the browser supports it, share computer audio.

## Run locally

```sh
npm install
npm run dev
```

Open the URL printed by Vite. The main visualizer is at `/`; the creator lab is
at `/lab`.

## Scripts

- `npm run dev` — start Vite in development mode
- `npm run build` — type-check and create a production build
- `npm run lint` — lint source files
- `npm run preview` — preview the production build

## Browser notes

- WebGL2 is required for the visualizers.
- Audio starts only after a user presses play, as required by browser autoplay
  policies.
- Computer-audio capture depends on browser and operating-system support.
- The creator lab runs uploaded JavaScript in a sandboxed iframe with a strict
  content security policy. Review untrusted code before uploading it.

## License

MIT © 2026 Nirvik Patel
