# Aloha Social | Novix Development

A white-theme live-streaming website with a private broadcaster login and public viewer page.

## Important architecture limits

This repository contains the site, login endpoint, WebSocket signalling endpoint, and browser WebRTC code. It does **not** contain a media relay.

The prototype sends one WebRTC connection from the broadcaster's browser to each viewer. That is peer-to-peer fan-out, not an SFU. It can use substantial upload bandwidth and CPU on the broadcaster's computer. The configured viewer ceiling is 50, but 50 simultaneous viewers are **not guaranteed**.

Vercel WebSocket connections are pinned to a function instance, but different connections are not guaranteed to land on the same instance. This prototype keeps room state in memory, so viewers and broadcaster can be separated across instances. A shared realtime store or media relay is required for dependable public broadcasts at this size.

The app uses a public STUN server for connection discovery. Some networks require TURN relay support; this project does not include a TURN service.

## 1. Put the files in GitHub

Upload the complete contents of this folder to the root of a new GitHub repository.

## 2. Deploy to Vercel

Import the repository into Vercel. Use the default Node.js settings.

Add these environment variables in Vercel → Project → Settings → Environment Variables:

- `STREAM_ACCESS_CODE` = `NovixDevStream`
- `STREAM_SECRET` = a long random secret, at least 32 characters

Redeploy after adding the variables.

**Security:** the access code is checked on the server. Do not put it in `app.js`, `index.html`, or any other public file. The browser receives a short-lived signed broadcaster token after successful login.

## 3. Local development

Install Node.js, then run:

```bash
npm install
npx vercel dev
```

Open the local URL printed by Vercel.

## How to use

- Everyone visits the public website and can watch without a code.
- The broadcaster selects **Broadcaster sign in** and enters the access code.
- Select **Start screen share** and choose a screen or application window in the browser picker.
- If the browser offers an audio-sharing checkbox, enable it to share supported system/tab audio.
- Choose Starting Soon, LIVE, Be Right Back, or Stream Ended from the scene menu.
- Select End stream to stop.

## Audio and privacy

This app never calls `getUserMedia`, so it does not request a microphone or camera. Audio can only come from the screen-sharing picker. Spotify window audio may not be available in every browser/operating-system combination. Only broadcast audio you have permission to share.

## Browser notes

Use a current desktop version of Chrome or Edge over HTTPS. Screen sharing requires a user gesture and browser permission. Mobile browsers may not support selecting a specific application window.
