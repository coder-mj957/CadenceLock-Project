# CadenceLock — Keystroke Rhythm Authenticator

A keystroke-dynamics demo built for **SCRIPT WARS 2026 · Task 01 (CadenceLock Lite)** using only HTML, CSS and vanilla JavaScript.

## Features

- Enroll a custom passphrase over three repetitions.
- Capture character timestamps with `performance.now()` and calculate inter-key intervals.
- Average the three samples and persist the rhythm profile in `localStorage`.
- Verify both the passphrase and its timing pattern.
- Adjust the minimum match score using a tolerance slider.
- Compare expected and actual intervals with live cadence bars.
- Block clipboard paste and dropped text, ignore `event.repeat`, and keep Backspace corrections in sync with timestamps.
- Keep the five most recent verification attempts in local browser storage.
- Responsive layout and keyboard-operable controls.

## Run locally

No build step or dependencies are required.

1. Download or clone this repository.
2. Open `index.html` in a browser, or use VS Code Live Server.
3. Enroll a phrase by typing it and pressing **Enter** three times. Use exactly the same phrase for all three samples.
4. Open **Verify identity**, type the phrase again, and press **Enter**.

> The profile is saved in the current browser's `localStorage`. Clearing browser site data or changing browsers/devices removes or will not carry over the profile.

## How the similarity algorithm works

Enrollment captures one timestamp per accepted character. For timestamps `t[0] ... t[n-1]`, each inter-key interval is:

```js
interval[i] = timestamps[i + 1] - timestamps[i];
```

The three enrollment interval arrays are averaged position-by-position to make the baseline. For every expected interval `e` and actual interval `a`, the gap score is:

```js
gapScore = Math.max(0, 1 - Math.abs(a - e) / Math.max(e, 1)) * 100;
```

The final similarity score is the arithmetic mean of all gap scores, rounded to one decimal place. A score of 100 means every gap exactly matches the enrolled average. Larger timing deviations reduce the score; a gap cannot score below zero.

The tolerance slider is the **minimum score required to unlock** (default: 65%). A higher threshold is stricter; a lower threshold is more forgiving. The slider does not change the calculated similarity score.

### README question 01

**If I type 5 letters, hit Backspace twice, and then hold Shift for a capital letter, how does your keydown handler keep the timestamps synced with the actual text?**

The `attachTimingInput()` function in `script.js` maintains one timestamp for each accepted character. When a printable character is typed, it appends the character to the input and pushes `performance.now()` into the matching timestamp array. When Backspace is pressed, it removes the final character and calls `timestamps.pop()` to remove that character's timestamp. Repeated keydown events are ignored through the `event.repeat` check. Shift is a modifier key, not a printable one-character key, so it is not recorded; the resulting capital letter is recorded once when its keydown event arrives. For example, five typed characters become three after two Backspaces, and the shifted capital adds one character and one timestamp, leaving four of each.

### README question 02

**If the saved gap is 200 ms and I type it in 300 ms, what exact score does your code give me, and what changes when I drag the tolerance slider?**

`calculateSimilarity()` computes the relative error: `abs(300 - 200) / 200 = 0.5`. The gap score is `100 × (1 - 0.5) = 50%`. If this is the only gap, the overall similarity score is **50%**. The tolerance slider changes the minimum score required to unlock. At a 75% threshold the attempt is denied; at a 50% threshold it passes. The calculated score remains 50% in both cases.

## Screenshots / screen recording

The repository includes a browser screenshot of the running interface. Add another screenshot or a short recording after testing it on your own device if you want to show your actual enrollment and verification run.

![CadenceLock enrollment progress](screenshots/enrollment-progress.png)

![CadenceLock successful verification](screenshots/verification.png)

## Deploy
link of website : https://cadencelock-project.vercel.app/

This is a static site. You can deploy the repository directly to Vercel:

1. Push the project folder to a GitHub repository.
2. In Vercel, create a new project and import that repository.
3. Keep the framework preset as **Other**.
4. Leave the build command and output directory empty/default; the site files are in the repository root.
5. Deploy and add the live URL to this README.

## Project structure

```text
cadencelock-lite/
├── index.html
├── styles.css
├── script.js
└── README.md
```

## Technical note

This project demonstrates keystroke timing and a simple deterministic similarity score. It is a learning/demo authenticator, **not production-grade biometric security**. A browser-local profile can be inspected or modified by the device owner, and typing rhythm can vary naturally between attempts.
