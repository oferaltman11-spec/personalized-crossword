# Crossword Gifts — personalized crossword puzzle maker

Static site (no build step). Creators type 6–30 answer/clue pairs about someone, the browser builds a
real interlocking crossword, and they pay $4.99 per puzzle for (1) a playable phone link and (2) a
print/PDF layout with an answer key. Paywall model B (pay per creation) from `../SPEC.md`.

Live target: https://oferaltman11-spec.github.io/personalized-crossword/ (GitHub Pages project subfolder)

## Files
- `index.html` — maker: themes, title/dedication/from, word rows (+ paste list), live watermarked preview,
  checkout, return-from-Stripe handling, share + print panel, SEO content and FAQ.
- `view/index.html` — recipient player: cover card, tap-to-type grid, check/reveal word or puzzle, timer,
  saved progress, celebration (confetti + optional chime, sound off by default), print (paid only).
- `assets/cw.js` — shared engine: layout generator (seeded, hundreds of random attempts in ~0.3 s, keeps the
  layout that places the most words with the most crossings in the most compact square box), numbering,
  SVG grid, print HTML, themes + example puzzles.
- `assets/print.css` — @media print layout (puzzle page + answer-key page, A4/Letter, watermark when unpaid).
- `pricing/`, `privacy/`, `terms/`, `404.html`, `robots.txt`, `sitemap.xml`, icons, `og.png`.

## Config (top of the main `<script>` in `index.html` AND `view/index.html`)
```js
const SITE = 'crossword';
const API = 'https://wheel-access.riggewheel.workers.dev';
const LINKS = { gift: 'TODO_STRIPE_GIFT' };   // $4.99 one-time Stripe Payment Link
```
While `LINKS.gift` starts with `TODO`, checkout shows a "Checkout opens soon" toast.

Stripe Payment Link settings: one-time $4.99 USD, after payment redirect to
`https://oferaltman11-spec.github.io/personalized-crossword/?session_id={CHECKOUT_SESSION_ID}`.
The site appends `?client_reference_id=<h>` (h = first 16 hex of SHA-256 of the `g` string).
The Worker's `POST /gift {session_id, h, site}` must check the session is paid and its
`client_reference_id === h`.

## Data format
Link: `view/#g=<g>&s=<session_id>`; `g` = base64url(deflate-raw(JSON)). JSON:
`{v:1, t:title, m:dedication, f:from, th:theme, w:[[answer, clue, x, y, d], ...]}` — the full layout
(positions, d 0=across 1=down) is stored, so the recipient sees exactly the creator's grid.
30 words with long clues ≈ 2 KB.

localStorage keys: `crossword_state` (autosaved editor), `crossword_draft` (saved before checkout),
`crossword_paid` ({h: {s, g, state}}), `crossword_lastpaid`, `crossword_progress_<h>` (recipient).

## Testing
`?mockpay=1` skips the API and treats everything as paid (checkout jumps straight to the return URL).
Serve the parent folder: `cd /home/claude/sites && python3 -m http.server 8000`, open
`http://localhost:8000/crossword/?mockpay=1`.

## Deploy
Push the folder contents to the repo root and enable GitHub Pages. `_qa/` is git-ignored. If a custom
domain is added later, search-replace `https://oferaltman11-spec.github.io/personalized-crossword`
(canonical, og, JSON-LD, sitemap, robots) and add a CNAME. All other links are relative.
