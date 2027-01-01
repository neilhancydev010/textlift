# Contributing

Bug reports are very welcome, especially pages whose layout came out wrong. Issues are public, so please don't attach an image with private information in it.

## Setting up

You need Node 22.18 or later.

```sh
npm install
npm run dev
```

## Before you open a pull request

```sh
npm run check                                  # types, unit tests, build
npx playwright install chromium firefox webkit # once
npm run test:e2e                               # the real app in three browsers
```

`npm run test:e2e` tests what is in `dist/`, so build first.

## Where things are

| Folder | What it does |
| --- | --- |
| `src/layout` | Turns word boxes into text with indents, bullets and columns. Pure functions, no browser needed. |
| `src/image` | Opening and cleaning up images, in a worker |
| `src/ocr` | Running Tesseract |
| `src/pdf` | Shaping text and writing the PDF, in a worker |
| `src/state` | The app's state and everything a user can do |
| `src/ui` | Drawing the state to the page |

## Rules worth knowing

- **Nothing may send image data or text anywhere.** No analytics, CDNs or remote fonts. The content security policy blocks other origins, and tests check it.
- **Start workers with `startWorker`.** It uses a `blob:` URL so the worker is under the page's security policy. A worker loaded by URL would not be.
- **Layout fixes need a test** in `tests/unit/layout.test.ts`. A fix for one page often breaks another.
- Dependencies use exact versions.

## Adding a language

1. `npm install -DE @tesseract.js-data/xxx`
2. Add a line to `src/ocr/languages.ts`. The build copies the file from there.
3. If it isn't written in Latin, Cyrillic, Greek or Devanagari, the PDF also needs a font for it in `src/pdf/fonts.ts`.

To remake the test images and the recorded OCR results, run `node tests/fixtures/make-images.mjs` and `node tests/fixtures/make-ocr.mjs`. `node tools/screenshots.mjs` retakes the README's screenshots.
