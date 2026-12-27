<div align="center">
  <img src="public/icons/icon128.png" width="84" height="84" alt="Pinword icon" />
  <h1>Pinword</h1>
  <p><strong>Learn real-world vocabulary right where you see it.</strong></p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT" /></a>
    <img src="https://img.shields.io/badge/Chrome-Extension-4285F4.svg" alt="Chrome Extension" />
    <img src="https://img.shields.io/badge/privacy-local--first-22c55e.svg" alt="Local-First" />
  </p>
</div>

Pinword turns any photo, news image, screenshot, local picture, or paused video frame into an interactive vocabulary scene. No accounts, no subscriptions, and no cloud backend—just bring your own Gemini or OpenAI-compatible API key.

## Showcase

![Pinword English to Spanish café vocabulary showcase](docs/assets/showcase.png)

*Built-in café sample scene (`B1`, English → Spanish) — hover any pin or label to preview, click to save/remove, or hover a rail label to hear pronunciation.*

---

## Highlights

- **Learn from anything on screen:** Pin words on web images, YouTube and HTML5 videos, selected screen regions, or local images from your computer.
- **Tailored to your level:** Choose from 10 languages and calibrate vocabulary, examples, and scene summaries from `A1` through `C2`, with adjustable word counts (`3`–`12`).
- **Stay in flow:** A quiet corner pill notifies you when your words are ready, while YouTube playback pauses on capture and resumes only if Pinword paused it.
- **Effortless study controls:** Hover any pin or label to preview its definition, click to save or remove it, hover a label to hear pronunciation, or switch to Quiz Mode to test yourself.
- **Private & portable:** Your history, saved words, and API keys stay on your device, with one-click JSON backup/restore and Anki TSV export.
- **Try it with no API key:** A sample café scene is included in **History** on first run so you can explore right away.

## Install in Chrome

### From a Release
1. Download and unzip the latest release package from GitHub Releases.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder.

### From Source
1. Install dependencies and build:
   ```bash
   npm install && npm run build
   ```
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the `dist/` folder.

## Quick Setup

1. Click the **Pinword** toolbar icon and open **Settings**.
2. Paste your API key (Gemini or any OpenAI-compatible endpoint).
3. Pick your **Target Language**, **Native Language**, **Default Level** (`A1`–`C2`), and preferred **Appearance** (`System`, `Dark`, or `Light`). Changes save automatically.

## Everyday Usage & Shortcuts

| Action | How |
| :--- | :--- |
| Pin a web image | Right-click any image → **Pin vocabulary from this image** |
| Pin a YouTube frame | Click the Pinword emblem in the player bar, press `Alt+Shift+V` (`⌥⇧V` on macOS), or double right-click the video |
| Select any area | Click **Select Area** in the popup or press `Alt+Shift+L` (`⌥⇧L` on macOS) |
| Upload a local image | Click **Upload Image** in the popup header and pick an image file |

While a scene is open:

| Control | Behavior |
| :--- | :--- |
| Hover pin / label | Preview word, translation, and example sentence |
| Click pin / label | Save or remove word *(first click reveals in Quiz Mode)* |
| Hover rail label | Reveal the quick Listen button |
| `←` / `→` | Step between pinned words |
| `Space` | Pronounce the active word |
| `S` | Save or remove the active word |
| `Q` | Toggle Quiz Mode |
| `Esc` | Close scene |

## Documentation & Contributing

Technical architecture, UX specifications, and contributor guidelines live in [ARCHITECTURE.md](ARCHITECTURE.md), [DESIGN.md](DESIGN.md), and [AGENTS.md](AGENTS.md).

## License

Released under the [MIT License](LICENSE).
