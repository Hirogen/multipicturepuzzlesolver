// The owner's real photos in testpictures/ (never uploaded). Newest set in the folder itself, the one before in testpictures/old.
// The puzzle is the photo taken sideways; if all are, it is the one with the longer name. -> [puzzle, others...] as full paths
import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const wide = f => { const b = fs.readFileSync(f); for (let i = 2; i < b.length - 9;) { if (b[i] !== 255) return false; const m = b[i + 1]; if (m >= 0xC0 && m <= 0xC3) return b.readUInt16BE(i + 7) > b.readUInt16BE(i + 5); i += 2 + b.readUInt16BE(i + 2); } return false; };
export const photos = (set = '') => { const dir = fileURLToPath(new URL('../testpictures/' + set, import.meta.url)); if (!fs.existsSync(dir)) return []; const all = fs.readdirSync(dir).filter(f => /\.jpe?g$/i.test(f)).sort((a, b) => b.length - a.length || (a < b ? -1 : 1)).map(f => dir + (set ? '/' : '') + f), p = all.find(wide); return p ? [p, ...all.filter(f => f !== p)] : all; };
export const base64 = f => fs.readFileSync(f).toString('base64');
