# Sprint Tokens

CSS custom properties for Sprint's app surfaces. The rules for using them live in
[`docs/design/DESIGN.md`](../../docs/design/DESIGN.md).

| File | Consumer | What it is |
| --- | --- | --- |
| `desktop.css` | Desktop app (`app/desktop`) | The look the desktop wears on every OS: the web app's neutrals under the desktop's token names, Figtree (bundled by `app/desktop`), 6px controls, 10px cards. Light and dark. |
| `web.css` | Web app (`web/`) | Web CI tokens — the source of truth for web values. Each token's role is in `docs/design/DESIGN.md` ("Web token roles"). |

Import one of them as a stylesheet (`@import '@sprint/tokens/desktop.css'`). `desktop.css` copies its
neutrals from `web.css`, so a brand change lands in both. A missing token goes into the file for both
themes.

The wheel dash (`packages/dashboard`) is hardware output and keeps its own palette; it does not
use these tokens.
