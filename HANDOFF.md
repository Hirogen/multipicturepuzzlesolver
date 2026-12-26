# Handoff, 26 December 2026

Read this first, then `CLAUDE.md` (how it works, what we learned). Delete this file once it is worked through.

## Where it stands
- Everything up to 26 December is committed and published. A push to `main` publishes.
- All tests pass in Chrome, the page test on the drawn puzzle also in WebKit (Safari's engine). Not tried on a real phone.

## What the owner reported on 26 December, with new photos
| Report | Cause | Now |
| --- | --- | --- |
| Black pieces not identified | touching pieces ran together; their shadow counted as piece; a box with only black pieces was matched as if its pieces were white | 68 instead of 53 found in the box, about 40 instead of 15 on the board; colours are right. **Which one fits is still a guess** |
| Teeth and side lengths don't match | outline counted too little; a side that was too long or too short cost nothing | outline counts most, side ends are checked |
| Light pieces have contours and streaks | only average colours were compared | direction of the streaks counts where it is clear |

`test/twodays.mjs`, 49 gaps with known answers: right piece first 16 -> 22, good matches 1 -> 8, none wrong.

## Open
- **Dark pieces:** real ones fit no better than mirrored ones at WhatsApp size (34 pixels per piece). Ask for the original photo, or one of only the dark part from close up. If that is no better either, another idea is needed.
- **Speed on a real phone is unknown.** On the PC the puzzle photo takes about 10 s (before: 7).
- The weights in `search` were fitted on 32 of these gaps, the limits in `grade()` on the same set. With the next photos, move the present set to `testpictures/old` and check again. The hand-placed pieces in `twodays.mjs` then need new coordinates.
- A box photo added as the puzzle can be accepted, because the carton's edge looks like a border.
- Undo takes back only the last answer.

## Where to turn the screws
| What | Where in `engine.js` |
| --- | --- |
| Weight of outline, length, streaks, seams, colour | `search`: `r.sc` |
| Good match, possible, hidden | `grade()` |
| Side ends, streaks | `ends()`, `streaks()` |
| Edge of dark pieces | `darker()`, `refineDark()` |
| Cutting touching pieces apart | `cuts()`, second round in `app.js`: `AGAIN` |
| How different a tone may be | `TONE` (same photo), `TONE2` (other photo), `TONE3` (rough white), `PATTERN` |
| Leg and opening rules | `locks()` (finished neighbours), `agree()` (two suggestions) |

## Judging by eye
`node test/look.mjs <folder>` draws every suggestion into its gap for five areas. Use a folder outside the project: the pictures show a private home. It showed the black-as-white mistake that no test had caught.
