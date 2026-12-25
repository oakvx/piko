# Piko, the brand

![Piko under the desk lamp, one hand up](social/banner.jpg)

## The idea

It is night, there is a desk, and there is one lamp. Piko is a small robot made of honey jelly with a red
button on its head. It sees only what the lamp lights up, and the lamp is in your hand. Before it touches
anything it raises a hand and asks.

Everything else follows from that picture:

| In the product | In the brand |
| --- | --- |
| Piko reads only the window you picked | It sees only where you shine the light |
| Every plan waits for approval | It raises a hand |
| Emergency stop | The red button on its head |
| Nothing hidden, nothing in the cloud | You can see through it, and it never leaves the desk |

## Words

The motto is **Asks before it touches.** In Italian, **Chiede prima di toccare.**

The headline is **It only sees where you shine the light.** In Italian, **Vede solo dove fai luce.**

Lines that belong to Piko:

- Show me. I'll do it. After you say yes. / Fammi vedere. Lo faccio io. Dopo che dici sì.
- Five steps. One is yours. / Cinque passaggi. Uno è tuo.
- Built to be stopped. / Costruito per essere fermato.

How it talks:

- First person, short sentences, everyday words. "I am waiting for your yes. No hurry."
- It says what it did and what it did not do. "Fine. I touched nothing."
- When something fails it says what happened first, then what to do. It does not apologise or make jokes about
  an error.
- A button says exactly what happens when you press it: "Approve", "Reject", "Emergency stop".
- Sentence case everywhere. No labels in capitals.
- Never promise more than the code does. Piko is an alpha, and we say so. The code is public; do not call it
  "open source" until the repository has a licence.

## Colour

| Name | Hex | Where |
| --- | --- | --- |
| Night | `#0d0a07` | The background. Always warm, never blue and never pure black. |
| Paper | `#f3e6cf` | Text on night, and the sheets you are asked to sign |
| Dim | `#c0ad8b` | Secondary text on night |
| Honey | `#f2a31f` | Piko, and the one thing to press |
| Light honey | `#ffcf5c` | The light itself, focus outlines, small highlights |
| Ink | `#1a0a03` | Text on paper and on honey |
| Red | `#e0261c` | The button that stops everything. Nothing else. |
| Dark red | `#8f0f0a` | Errors written on paper |

![The palette: night, paper, dim, honey, light honey, ink, red, dark red](palette.svg)

Three rules keep it together:

1. **Red means stop.** It is never decoration, never a badge, never a "new" label.
2. **Paper means sign here.** Only what needs your approval sits on paper. The rest is written straight on the
   night.
3. **No green.** When something is done and checked, a tick in ink or light honey says so.

Contrast, measured with the WCAG formula:

| Pair | Ratio |
| --- | --- |
| Paper on night | 16.0 |
| Light honey on night | 13.5 |
| Honey on night | 9.4 |
| Dim on night | 9.0 |
| Ink on paper | 15.6 |
| Ink on honey | 9.2 |
| Dark red on paper | 7.6 |
| Red on night | 4.2, too low for text: shapes only |

The values live in [`tools/mark.mjs`](tools/mark.mjs). [`tokens.css`](tokens.css) is written from there.

## Type

One family does everything: [Recursive](https://www.recursive.design/), a variable font by Arrow Type.

| Use | Weight | Casual | Mono |
| --- | --- | --- | --- |
| Headlines | 900, tight | 1 | 0 |
| Text | 420 | 0.3 | 0 |
| Messages taken from the code | 420 | 0 | 1 |

The mono setting is not decoration. It means "this is a literal message, or a name the program uses".

## Mark

| | |
| --- | --- |
| [`logo/wordmark-on-dark.svg`](logo/wordmark-on-dark.svg) | The one to use. The dot on the i is the button: the i is Piko. |
| [`logo/wordmark-on-light.svg`](logo/wordmark-on-light.svg) | On paper or white |
| [`logo/wordmark-paper.svg`](logo/wordmark-paper.svg), [`wordmark-black.svg`](logo/wordmark-black.svg) | One colour, for print and engraving |
| [`logo/piko.svg`](logo/piko.svg), [`piko-black.svg`](logo/piko-black.svg), [`piko-paper.svg`](logo/piko-paper.svg) | Piko alone |
| [`icon/`](icon) | The app icon, standing in its pool of light |

Leave space around the wordmark equal to the width of the o. Do not go below 72 px of width: under that, use the
icon. At 16 and 24 px the icon switches to a simpler drawing by itself.

Do not recolour the honey, tilt the word, put the mark on a photo without a dark area behind it, or draw the i
without its button.

## Piko

Piko is "it". It is about ten centimetres tall, soft, and lets the light through. It has a face, two arms and no
legs. The red button is always there and always visible: never crop it, never cover it.

What it does says what the program is doing:

| Gesture | State |
| --- | --- |
| Hands down, looking at you | Ready |
| Looking to the side | Reading the window, or writing the plan |
| One hand up | Waiting for your approval |
| Looking down, one hand forward | Acting on what you approved |
| Smiling with its eyes | Done and checked |
| Both hands up | Something is wrong and it has stopped |
| Asleep in the dark | No light: not connected, or no permission |

It never winks, never points at the viewer, never acts before raising a hand, and never glows by itself. The
light always comes from the lamp.

## Files and how to rebuild them

```bash
cd apps/site && npm ci
npm run brand      # logos, icons and tokens, here, in the site and in the desktop app
npm run photos     # the official pictures, taken from the live scene (needs Playwright with Chromium)
```

- [`tools/mark.mjs`](tools/mark.mjs) draws the mark. [`tools/letters.py`](tools/letters.py) takes the letters p, k
  and o from the font.
- [`mascot/sculpt.py`](mascot/sculpt.py) and [`mascot/glb.mjs`](mascot/glb.mjs) sculpt the 3D Piko.
- [`social/`](social) holds the banner, the picture for the README and the GitHub preview image.

## Credits

- Recursive: SIL Open Font License 1.1. The licence text travels with the font files.
- The desk, the lamp and the objects on it: [Poly Haven](https://polyhaven.com), CC0. The authors are listed in
  [`apps/site/src/credits.js`](../apps/site/src/credits.js) and at the bottom of the site.
- Piko's name, mark and body belong to the author of this repository.
