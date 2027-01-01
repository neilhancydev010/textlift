# TextLift

TextLift turns photos and scans of pages into text, and keeps the page's layout: indents, bullets, numbering, columns and paragraph gaps. Save the result as a PDF with real text in it, or as a .txt file. It reads Nepali, Hindi and eight other languages.

Everything happens in your browser. Your images are never uploaded.

**Live site:** <https://neilhancydev010.github.io/textlift/>

![TextLift on a desktop: the list of images, the page with an area selected, and its text](docs/desktop-light.png)

| Dark theme | On a phone |
| --- | --- |
| ![A Nepali page in the dark theme](docs/desktop-dark.png) | <img src="docs/phone-light.png" width="260" alt="TextLift on a phone, with its panels stacked"> |

## Features

- **Many images at once.** Drop in PNG, JPG or WEBP files, sort them by name (`2.png` before `10.png`), or reorder them by dragging or with the arrow keys.
- **Keeps the layout.** Nested lists stay nested, tables stay lined up, and two-column pages are read one column at a time.
- **Read just one part.** Drag over an area of the image, read it, and copy the text.
- **Cleans up photos.** Evens out shadows, straightens tilted pages and enlarges small text. Each step can be switched off, with a preview.
- **Your edits are safe.** If a new reading would replace text you changed, TextLift asks first, and you can switch back.
- **Real PDFs.** Text you can select and search, including correctly joined Nepali and Hindi. A4 or Letter.
- **Scanned pages PDF.** Or skip OCR and put each image on its own page, as a picture.
- **Works offline** after the first visit, with any language you have already used.
- **Works with a keyboard and screen reader,** in light and dark themes.

Languages: English, Nepali, Hindi, Marathi, Spanish, French, German, Portuguese, Russian and Indonesian. You can combine them.

## Privacy

- Images are opened, read and turned into PDFs on your device. There is no server, account or analytics.
- The page's [content security policy](https://developer.mozilla.org/docs/Web/HTTP/CSP) tells the browser to block requests to any other site. This covers the OCR and PDF code too, and the tests check it.
- The only downloads are TextLift's own files: the app, the OCR engine and the languages you pick.
- Images and text are kept in memory and are gone when you close the tab. Only your settings and the downloaded files are stored.
- GitHub Pages hosts the site, so GitHub can see that someone visited it, as with any website.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.18 or later.

```sh
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run check` | Checks types, runs the unit tests and builds |
| `npm run build` | Builds the site into `dist/` |
| `npm run preview` | Serves the built site |
| `npm run test:e2e` | Tests the built app in real browsers. Run `npx playwright install` once first. |

## Put it online

1. Push the code to the `main` branch of a GitHub repository.
2. Open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab. If the first run failed because Pages was off, run it again.

Every push to `main` then tests, builds and publishes the site. Links inside it are relative, so it works under any repository name.

## Browser support

Made for current versions of Chrome, Edge, Firefox and Safari. The full browser tests pass in Chromium and Firefox. Safari's engine, WebKit, has not been confirmed yet: the *Browser tests* workflow runs it on GitHub.

## Known limitations

- **Printed text only.** Handwriting comes out badly.
- **OCR makes mistakes,** above all with blurry photos, unusual fonts and small accents. Check the result. Picking languages that aren't on the page makes it worse.
- **Layout is rebuilt with spaces,** in one font. Bold, colours, pictures and font sizes are not kept. Dashes used as bullets become `•` unless you turn that off.
- **Straightening works up to about 8 degrees.** Turn sideways pages before adding them, unless the camera has recorded which way is up.
- **Images over 16 megapixels are shrunk** before reading, and in the scanned pages PDF.
- **Some characters can't go in a PDF,** such as Chinese and emoji. TextLift tells you which ones.
- **PDF, HEIC and TIFF files can't be opened.**
- **A scanned pages PDF holds pictures only,** so its text can't be searched. Images are saved again as high-quality JPEG, which also removes hidden details such as the photo's location.
- Nothing is saved when you close the tab, so export first.

## Roadmap

- Open PDF files
- Export to Word
- Keep work between visits, if you choose to
- More scripts in PDFs, starting with Bengali and Tamil
- Adjust the corners of a page photographed at an angle

## Design decisions

**Layout comes from word positions.** Tesseract says where each word is, and its own plain text loses most of the indents. `src/layout` levels the page, finds columns, groups words into lines, repairs bullets that were misread (a `•` often comes back as `e` or `«`), then places the words on a character grid. It is separate from OCR, so changing a layout setting is instant.

**PDFs are shaped with HarfBuzz.** Devanagari letters join and change order, and the usual way to add fonts to pdf-lib (its fontkit plugin) got this wrong in our tests. With the whole font embedded the letters were visibly out of place. With a cut-down font they looked nearly right, but `विद्यार्थी` copied out as `िवद्याथीर्`. TextLift shapes text with HarfBuzz, the engine browsers use, and writes the font and its text map itself. Text then came out exactly right in the three PDF readers tested (Poppler, pdf.js and PDFium). To see the difference, run `node tools/prove-pdf.mjs plain.pdf` and `node tools/prove-pdf-shaped.mjs shaped.pdf`.

**Workers start from `blob:` addresses.** GitHub Pages can't send security headers, so the policy is in the page itself. Workers loaded by address would not be covered by it. Workers started from a blob are.

**Languages are downloaded when first used,** then kept for offline use. All ten together are about 16 MB.

**No framework.** The app is TypeScript and plain DOM code. All heavy work runs in workers, so the page stays responsive.

## Licence

[MIT](LICENSE). [NOTICE](NOTICE) lists the libraries and fonts TextLift uses, with their licences. To help out, see [CONTRIBUTING.md](CONTRIBUTING.md).
