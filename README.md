# WhatsApp Bot — web pairing, one Railway service

One Node service serves the pairing page **and** runs the bot (Baileys).
No Firebase, no login, no payments.

## How it works
1. Open your Railway URL.
2. Enter the WhatsApp number (with country code) → you get an 8-character code.
3. WhatsApp → Settings → Linked devices → Link a device → *Link with phone number instead* → enter the code.
4. Bot connects. Send `.menu`. `.owner` shows the owner (Team313, +923494807155).

## Deploy on Railway
1. Push this folder to a GitHub repo → Railway → New Project → Deploy from repo.
2. **Add a Volume**: service → Settings → Volumes → mount path `/data`.
3. Variables: `DATA_DIR=/data` and (recommended) `ACCESS_KEY=<a secret word>`.
4. Settings → Networking → Generate domain. Open it and pair.

Sessions are saved in `/data/sessions/<number>/` and restored automatically after every redeploy.

## Notes
- Keep the service at **1 replica** (two copies of the same session fight each other).
- To disconnect a number: WhatsApp → Linked devices → remove the device.
