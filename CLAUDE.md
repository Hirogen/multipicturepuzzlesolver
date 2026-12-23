# Puzzle gap finder

A phone-first web page that measures photos of a jigsaw and says which loose piece fits a marked gap: one photo of the puzzle with its whole border, any number of photos of loose pieces. No build step, no upload: everything runs in the browser.

Live: https://hirogen.github.io/multipicturepuzzlesolver/ (GitHub Pages serves the root of `main`; a push to `main` publishes it).

## Run
- `npm install`, then `npm test` (needs Google Chrome; set `CHROME` to its path if it isn't found)
- `npm start`, then open http://localhost:5173

## Structure
- `index.html` markup and styles
- `engine.js` all measuring. One function, `engine()`, turned into a Web Worker by `app.js`; tests call it directly. Entry points: `puzzle`, `pieces`, `edge`, `search`
- `app.js` photos, canvas, gaps, results, and keeping photos in IndexedDB (phones reload the tab while the camera is open). `window.__t` holds test hooks
- `sample.js` draws a puzzle with known answers and photographs it with a virtual, tilted phone. Used by the example button and the tests
- `test/engine.mjs` accuracy in 8 situations (`-v` for every gap, `--pics=folder` for pictures of bad fits), `test/synthetic.mjs` everything in one photo, `test/app.mjs` the page used like on a phone (`BROWSER=webkit` for Safari's engine), `test/all.mjs` runs them side by side

## How the match works
1. Unit: everything is measured in piece widths, so photos from different distances compare. Puzzle photo: area inside the border / piece count. Piece photos: typical area between a piece's 4 corners (knobs make the full area vary too much).
2. Straighten. Puzzle: the border is found as 4 straight lines (or 4 tapped corners); with the focal length from EXIF this also gives the camera position. Piece photos: pieces that look smaller towards one side mean a tilted phone; or 4 tapped corners of an A4 sheet.
3. Segment by HSV saturation: brown board and its shadows are saturated, pieces are not. Much darker areas and other hues also count as piece.
4. Side walls: a 2 mm thick piece away from the point below the camera looks up to 10% longer, and gaps look smaller. `shave()` and `edge()` take that off, using the camera position.
5. Gap edge = finished-puzzle pixels reached by flooding bare board from the tap. In open gaps only the part facing the piece's 4 sides is compared.
6. Each piece is a signed distance field. Positions are scanned in the 4 possible turns, then refined by least squares. Scale, offset and thickness may drift a little, at a cost.
7. Score = RMS distance as % of piece width, plus overlap with finished puzzle, plus a penalty when the colours along the seam differ clearly (balanced by the board's colour).
   Under 1.35 is a match, under 1.9 is a maybe, above that is no match.

## What we learned from real photos
- Perspective matters most. In one real photo pair, the same piece measured about 1% off once the camera angle was corrected.
- Wrong pieces scored about 1.6 to 2.7% on real gaps. Two of those looked plausible by eye and did not fit.
- Gaps open on 2 or more sides are ambiguous: several wrong pieces score under 1%.
- Judging fits by eye, or by colour and knob count alone, gave wrong answers repeatedly.

## Known limits
- Tested only on generated puzzles. No confirmed correct match on a real photo yet.
- Thickness is assumed to be 9% of the piece width (`TAU`). Dark pieces, side walls and shadows are only tested as drawn ones.
- Parts of the picture with the board's colour (brown, saturated) read as board.
- Pieces lying on finished puzzle are not detected. Lens distortion is not corrected.
- Photos with fewer than about 10 pieces give a less certain scale and tilt.

## Ideas, most useful first
1. Real test set: photos in `test/photos/` (ignored by git) plus a JSON of gaps and the pieces that really fit.
2. Learn scale and thickness per photo from pieces confirmed with "It fits".
3. Find the A4 sheet automatically.
4. Find all gaps automatically instead of tapping them, surest matches first.
5. Fit joined chunks as well as single pieces.
6. Installable offline app (PWA).
