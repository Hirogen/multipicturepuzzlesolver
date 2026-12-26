# Handoff, 26 December 2026, evening

Read this first, then `CLAUDE.md` (how it works, what we learned). Delete this file once it is worked through.

## What the owner reported, with original photos from the phone
"Some green suggestions fit, some don't. Contours are not seen, or the colour doesn't fit: a light blue is suggested for a dark blue."

| Report | Cause | Now |
| --- | --- | --- |
| Green ones that don't fit | neighbours of a gap have play, which counted against the right piece; edges measured at side wall and shadow | every side may shift a little, the edge of the top face is measured, the bar for green is higher |
| Contours not seen | only average colours and streak direction were compared | the yellow-blue course along each seam counts |
| Light blue for dark blue | white balance taken from the average piece; tone averaged over all sides | certain pieces correct the balance first; every side counts for itself |

On these photos: 6 good matches (f1:120, f0:167, 23, 191, 155, 104 in `test/sharp.mjs -v`), only 1 of them also among the 6 of the version before.

## Open
- **Ask whether those pieces really fit.** Nothing but trying them proves it.
- Dark pieces are still never more than "possible", and mostly not shown at all.
- Loose pieces lying on the finished part are mostly not found.
- Speed on the PC with the original photos: board 16 s, two boxes 19 s, search 14 s (before 15, 15, 11). Phone unknown.
- Weights and limits for sharp photos were set on the same three photos they are tested on. Check with the next ones.

## Where to turn the screws
| What | Where in `engine.js` |
| --- | --- |
| Score, small photos / sharp photos | `search`: `r.sc`, first and second formula; tone is added in `balance` |
| Good match, possible, hidden | `grade()`, sharp photos first |
| Play of the neighbours, usual gap between pieces | `place`: `SG`, `KERF` |
| Tone per side | `NEAR` (same photo), `OTHER` (other photo), `ANY` (any two pieces) |
| Contours | `contours()` |
| Edges in sharp photos | `stepLight`, `stepFace`, `stepDark`, `lampOf`, `onto` |
| Edges in small photos | `refine`, `refineDark` |
| Cutting touching pieces apart | `cuts()`, second round in `app.js`: `AGAIN` |
| Leg and opening rules | `locks()` (finished neighbours), `agree()` (two suggestions) |

## Judging by eye
`node test/sharp.mjs --pics=<folder>` or `node test/look.mjs <folder>`. Use a folder outside the project: the pictures show a private home.
