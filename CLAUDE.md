# Puzzle gap finder

A phone-first web page: one photo of the unfinished puzzle (whole border visible, loose pieces may lie on it) and any number of photos of loose pieces. The person drags a frame around an area; numbers appear where found pieces fit, and the same numbers on the pieces in all photos. No build step, no upload: everything runs in the browser.

Live: https://hirogen.github.io/multipicturepuzzlesolver/ (GitHub Pages serves the root of `main`; a push to `main` publishes it).

## Run
- `npm install`, then `npm test` (needs Google Chrome; set `CHROME` to its path if it isn't found)
- `npm start`, then open http://localhost:5173

## Structure
- `index.html` markup and styles
- `engine.js` all measuring. One function, `engine()`, turned into Web Workers by `app.js`; tests call it directly. Entry points: `detect` (outlines in a small copy of a photo, split over several workers), `photo` (one photo, puzzle or pieces), `search` (one area)
- `app.js` photos, canvas, area, results, and keeping photos in IndexedDB (phones reload the tab while the camera is open). `window.__t` holds test hooks
- `sample.js` draws a puzzle with known answers and photographs it with a virtual, tilted phone. Used by the example button and the tests
- `test/all.mjs` runs side by side: `engine.mjs` (accuracy on drawn puzzles, `-v` for details), `synthetic.mjs` (everything in one photo), `app.mjs` (the page used like on a phone; `BROWSER=webkit` for Safari's engine, `SITE=https://...` for the published page), `real.mjs` (real photos, `--pics=folder` draws the finds)
- `testpictures/` the owner's real photos. They show a private home: ignored by git, never commit or upload them

## How it works
1. "Warmth" N: how brown a pixel is for its brightness, evened out so bare board or cardboard is about 180 everywhere. Works on brown board and beige box, in sun and shade.
2. Pieces: many thresholds on six signals (warmth, warmth plus thin dark seams, brightness, ...). An outline counts only if it has 4 corners and one knob or notch per side (`shape`). This separates touching pieces and finds pieces lying on finished puzzle.
3. Edges are then placed half way between inside and outside colour, along the normal (`refine`), to a fraction of a pixel, in the large copy of the photo.
4. Puzzle photo: border = 4 lines by voting; with the focal length this gives the camera position. `layout` sorts pixels into bare, finished, loose. `anchors` are open knobs and notches of the finished part.
5. Unit: LEN = typical piece size (area between the 4 corners). Photos are never warped; outlines are mapped to the board plane.
6. Every piece is tried at every anchor in the area (`place`), refined by least squares. Then three kinds of evidence: outline fit, seams between finished neighbours that continue the piece's sides (`seams`), colours that continue (`colour`).
   - Hard rules, no points: a leg only goes into an opening (`locks`, against finished neighbours; `agree`, between two suggestions side by side), and a clearly different tone is out (`off`).
   - Light: only brightness is evened out, using bare board nearby. Never divide by the board's colour channel by channel: brown has almost no blue, and whole areas turned blue or yellow. White is matched between photos by their brightest pieces.
7. `grade` turns scores into good match, possible or hidden. "Doesn't fit" crosses a piece out for one place for good (`misfits`), "It fits" uses it up.
8. Control: every piece is also tried mirrored, which can never fit. "Good match" needs clear evidence and more than the mirrored pieces reach at the same place.

## What we learned from real photos
- Sent through WhatsApp a puzzle photo has about 36 pixels per piece. Outline alone is then no better than chance with 2 finished sides: real and mirrored pieces score alike. With seams and colour, strong finds are still about as common as among mirrored pieces, so the app calls them "best guess" there. Drawn puzzles suggest original photos (75+ pixels) are far better.
- Pieces of this cut are very alike; sizes vary only by about 5%, which makes the scale between photos reliable.
- A closed gap has the shape of a piece. It must be told apart by its colour.
- Judging fits by eye, or by colour and knob count alone, gave wrong answers repeatedly.

## Known limits
- No find on a real photo has been confirmed by hand yet.
- The dark rock pieces are found poorly: dark shadows and bright side walls at small size.
- Overlapping pieces can't be measured. Places with only 1 finished neighbour are skipped.
- Surfaces must be brown or beige. Parts of the picture with that colour read as board.

## Ideas, most useful first
1. Confirm finds by hand and record them as a real test set.
2. Learn from "It fits" and "Doesn't fit": scale, colour shift, thickness, weights.
3. Better dark pieces: model the shadow side and the lit side wall.
4. A photo of the box lid as a map: which colours belong where.
5. Installable offline app (PWA).
