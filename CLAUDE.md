# Puzzle gap finder

A phone-first web page: one photo of the unfinished puzzle (whole border visible, loose pieces may lie on it) and any number of photos of loose pieces. The person zooms in and searches the view, or marks an area; numbers appear where found pieces fit, and the same numbers on the pieces in all photos. "It fits" draws the piece into the puzzle photo and counts it as finished; "Doesn't fit" crosses it out for that place. No build step, no upload: everything runs in the browser.

Live: https://hirogen.github.io/multipicturepuzzlesolver/ (GitHub Pages serves the root of `main`; a push to `main` publishes it).

## Run
- `npm install`, then `npm test` (needs Google Chrome; set `CHROME` to its path if it isn't found)
- `npm start`, then open http://localhost:5173

## Structure
- `index.html` markup and styles
- `engine.js` all measuring. One function, `engine()`, turned into Web Workers by `app.js`; tests call it directly. Entry points: `detect` (outlines in a small copy of a photo, split over several workers; a second round gets what the first found and cuts touching pieces apart), `photo` (one photo, puzzle or pieces), `search` (one area), `fix`/`unfix` (a piece was put in, or taken out again), `follow` (the same pieces in a new photo), `moved` (places on the puzzle in a new photo)
- `app.js` photos, canvas, area, results, and keeping photos in IndexedDB (phones reload the tab while the camera is open). `window.__t` holds test hooks
- `sample.js` draws a puzzle with known answers and photographs it with a virtual, tilted phone. Used by the example button and the tests
- `test/all.mjs` runs in three groups: `engine.mjs` (accuracy on drawn puzzles, `-v` for details), `synthetic.mjs` (everything in one photo), `twodays.mjs` (the most honest one: gaps in the new photo, the same real pieces as an older photo shows them), `lifted.mjs` (the same with one photo only, so too easy), `follow.mjs` (recognising pieces in a new photo), `app.mjs` (the page used like on a phone; `drawn`, `real`, or `filling`, which fills all gaps one after the other; `BROWSER=webkit` for Safari's engine, `SITE=https://...` for the published page), `real.mjs` (real photos, `--pics=folder` draws the finds), `sharp.mjs` (photos straight from the camera: mirrored pieces must never be good, nor anything else once the good piece is taken away; `--pics=folder`)
- `test/look.mjs` no test: draws every suggestion on the real photos, for judging by eye
- `testpictures/` the owner's real photos, newest set in the folder, the one before in `old/`, originals in `highres/` (HEIC, with JPEG copies in `highres/jpg/`; keep the colour profile when converting); `test/photos.mjs` picks them. They show a private home: ignored by git, never commit or upload them

## How it works
1. "Warmth" N: how brown a pixel is for its brightness, evened out so bare board or cardboard is about 180 everywhere. Works on brown board and beige box, in sun and shade.
2. Pieces: many thresholds on eight signals (warmth, warmth plus thin dark seams, brightness, ...). `shade` and `tone` are for dark pieces: a lamp makes them grey, only their shadow is black, so what is much darker than the pieces nearby is shadow. `cuts` walks along the edge of a blob of touching pieces and jumps across narrow places. An outline counts only if it has 4 corners and one knob or notch per side (`shape`). This separates touching pieces and finds pieces lying on finished puzzle.
3. Edges are then placed half way between inside and outside colour, along the normal (`refine`), to a fraction of a pixel, in the large copy of the photo. Dark pieces use brightness instead, with the shadow taken out (`refineDark`). That is for small photos.
   From 60 pixels per piece on (`SHARP`) another way is used, for loose pieces and for the finished part (`shoreline`) alike: `onto` moves the whole line onto the edge of the top face, so side walls no longer matter. Light surfaces: `stepLight`, where the piece's own colour ends. Dark ones under a lamp: `stepFace`, grey face against black shadow. Dark ones in soft light: `stepDark` finds bare board, then the width of shadow and wall is taken off, which `lampOf` learns from the photo by direction and place. Dark or light is decided point by point (`darkAlong`), a piece can be half rock, half sky.
4. Puzzle photo: border = 4 lines by voting; with the focal length this gives the camera position. `layout` sorts pixels into bare, finished, loose. `anchors` are open knobs and notches of the finished part.
5. Unit: LEN = typical piece size (area between the 4 corners). Photos are never warped; outlines are mapped to the board plane.
6. Every piece is tried at every anchor in the area (`place`), refined by least squares. Then the evidence: outline fit (counts most), side length (`ends`: where the neighbour ends the piece must end), seams between finished neighbours that continue the piece's sides (`seams`), colours that continue (`colour`), direction of the brush streaks (`streaks`), and in sharp photos contours (`contours`): how yellow-blue runs along the seam on both sides.
   - Neighbours of an open gap have play and lie up to 1.5% of a piece off. In `place` every side gets a small shift of its own (`P[6]` and up), so the shape of the teeth can be judged strictly.
   - Sharp photos have their own score (`search`) and limits (`grade`). Tone is judged per side (`sameTone`), an average hides a wrong side behind a right one.
   - Hard rules, no points: a leg only goes into an opening (`locks`, against finished neighbours; `agree`, between two suggestions side by side), and a clearly different tone is out (`off`).
   - Light: only brightness is evened out, using bare board nearby (in a box only the floor between the pieces, the walls are darker). It is shifted, never multiplied: phones keep the differences between the colour channels in shade, so multiplying washed light blue out to white. Never divide by the board's colour channel by channel either: brown has almost no blue.
   - White is matched between photos by the average of many bright pieces, never by one piece. A box with only dark pieces has no white: matching it anyway turned black pieces white. Pieces that fitted then show how the photos really differ (`learned`). In sharp photos `balance` does this by itself: pieces that are beyond doubt by shape and contours alone correct the tone before it counts. Without it a box of bluish pieces makes light blue look like dark blue. A piece that is put in gets the same correction, or it misleads the search next to it.
   - `TONE` and `PATTERN` say how much colours may differ. They were measured along 160 finished seams of the real photo.
7. `grade` turns scores into good match, possible or hidden. "Doesn't fit" crosses a piece out for one place for good (`misfits`), "It fits" uses it up.
8. New photo of the same thing: `follow` recognises pieces by outline and colours, only if clearly ahead of every other piece; `moved` finds the places through the border. So crossed-out pieces and the area survive.
9. Control: every piece is also tried mirrored, which can never fit. "Good match" needs a clear lead over the second piece and over the mirrored ones; the score itself says little. Dark pieces are never more than "possible".

## What we learned from real photos
- Original photos (iPhone, 5712 pixels wide, 121 per piece on the board) change everything for light pieces: right ones are off by 0.3 to 0.6% of a piece, the next best by 0.8 to 1.2%. Reduced to 3200 (67 per piece) the same pieces win, so the page doesn't need more memory.
- The app marked 6 pieces good on these photos before and after the rewrite, but only 1 is the same. The owner had found that some of the old ones didn't fit. The two checks in `sharp.mjs` did not notice: they are necessary, not sufficient.
- Along 61 real seams of the light part the yellow-blue value differs by less than 3.6 of 255 in 95%, while pieces differ by about 11 among each other. Contours tell 8 of 10 pieces of the same tone apart, per side. Fine cracks and brightness say little, the lamp on the rounded edges drowns them.
- Draw the measured line on the enlarged photo before changing any weight. Every big mistake was visible at once: teeth cut off, shadows taken for pieces, lines jumping to a painted edge.
- Sent through WhatsApp a puzzle photo has about 36 pixels per piece. Outline alone is then no better than chance with 2 finished sides: real and mirrored pieces score alike.
- Known answers (`twodays.mjs`, about 550 pieces to choose from, 49 gaps): right piece first in 22, in the top 3 in 26, 8 good matches and all right. Before 26 December: 16, 22 and 1. The gaps are from the bright part. `lifted.mjs`: 19 of 22 first. Mirrored pieces have the same colours, so that comparison says nothing about the colour check.
- Dark pieces at 34 pixels: real ones fit their gaps no better than mirrored ones, with any way of finding the edge we tried. Needs sharper photos.
- An outline that repeats well between two photos is not yet one that fits its gap: judge edge methods by `twodays.mjs`, not by comparing outlines.
- Streak direction is the same within 5° in two photos (chance: 45°). Neighbours with clear streaks agree within 15° in 7 of 10 cases; faint streaks say nothing.
- Seams say little: 7 in 10 are where they should be for the right piece, 5 in 10 for a wrong one. The colours along the edge say much more.
- Side lengths differ by typically 6%, up to 15%, and are measured to 2%. Knob height differs by 2 to 3%, measured to 1%. The average size is stable, which makes the scale between photos reliable.
- A closed gap has the shape of a piece. It must be told apart by its colour.
- Judging fits by eye, or by colour and knob count alone, gave wrong answers repeatedly.

## Known limits
- No find has been confirmed by hand yet. But 4 pieces the owner put in between 23 and 26 December are known and part of `twodays.mjs`: 1 is first, none is called good.
- A piece half in shadow gets one brightness. A new photo recognises about 8 in 10 pieces; the others lose their crossed-out places.
- Dark rock pieces: outlines are clean now in sharp photos, but the best real piece is still hardly better than mirrored ones (about 1.2% off). Board and box have different light, so the edge of the top face is not measured at quite the same spot. Never called good.
- Dozens of loose pieces lying on the finished part are not found (their seams run into the ones below). If the right piece is among them, the place stays empty or shows a wrong "possible".
- Overlapping pieces can't be measured. Places with only 1 finished neighbour are skipped.
- Surfaces must be brown or beige. Parts of the picture with that colour read as board.

## Ideas, most useful first
1. Confirm finds by hand and record them as a real test set.
2. Learn more from "It fits" and "Doesn't fit": scale, thickness, weights (the colour shift is learned already).
3. Find loose pieces that lie on the finished part: they have a shadow on one side and are tilted.
4. Dark pieces: photograph them on the board's brown, in the same light as the puzzle, and see whether that alone is enough.
5. A photo of the box lid as a map: which colours belong where.
6. Installable offline app (PWA).
