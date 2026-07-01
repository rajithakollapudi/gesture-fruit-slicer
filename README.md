# Gesture Catcher

A browser-based gesture-controlled game using your webcam and MediaPipe hand tracking.

---

## How to Run

### Option A — VS Code Live Server (recommended)

1. Open the project folder in **VS Code**.
2. Install the **Live Server** extension (Ritwick Dey) if you haven't already.
3. Right-click `index.html` → **Open with Live Server**.
4. Your browser opens at `http://127.0.0.1:5500` (or similar).
5. Allow camera access when prompted.
6. Press **Start Game** and hold your hand in front of the camera.

### Option B — Any local HTTP server

```bash
# Python 3
python -m http.server 8080
# then open http://localhost:8080
```

> **Do not** open `index.html` directly as a `file://` URL — the browser will block the webcam and MediaPipe CDN scripts due to CORS restrictions.

---

## Browser Permissions

- **Camera access is required.** The game uses your webcam for hand tracking.
- When the browser asks *"Allow camera access?"* click **Allow**.
- If you accidentally denied it, click the camera icon in the address bar and reset the permission, then refresh the page.
- Works best in **Google Chrome** or **Microsoft Edge** (Chromium-based).

---

## Game Rules

| Rule | Detail |
|------|--------|
| Lives | Start with **3 lives** |
| Catch | Move your index finger onto a falling orb to catch it |
| Miss | If an orb reaches the bottom you lose 1 life |
| Score | +1 per orb caught |
| Difficulty | Objects fall faster as your score increases |
| Game Over | Reaching 0 lives ends the game |

---

## Gesture Controls

| Gesture | Action |
|---------|--------|
| ☝️ Move index finger | Controls the glowing player circle |
| 🤏 Pinch (thumb + index close together) | Activates **Power Mode** for 3 seconds |

**Power Mode** enlarges the player circle and makes catching objects much easier.  
There is a brief cooldown after each pinch so it doesn't trigger repeatedly.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Camera not starting | Make sure you opened the page via a local server (not `file://`) |
| "No Hand Detected" always showing | Improve lighting; keep your hand within camera view |
| Laggy tracking | Close other tabs; use Chrome/Edge; ensure good lighting |
| Hand landmarks look mirrored on camera but movement feels wrong | The canvas mirrors the X axis automatically for natural control |
| MediaPipe scripts fail to load | Check your internet connection (CDN scripts are loaded online) |
| Pinch keeps triggering | Hold the pinch for a moment and then release; a 90-frame cooldown prevents rapid re-trigger |

---

## File Structure

```
FingerGame/
├── index.html   – Page layout, MediaPipe CDN imports
├── style.css    – Dark glassmorphism UI
├── script.js    – Hand tracking, game loop, collision, power mode
└── README.md    – This file
```

---

## Tech Stack

- **HTML / CSS / JavaScript** — no frameworks
- **MediaPipe Hands** — real-time hand landmark detection
- **Canvas API** — game rendering at 800×600 internal resolution
- **MediaPipe Camera Utils** — webcam access wrapper
