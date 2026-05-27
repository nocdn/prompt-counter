# ChatGPT Prompt Counter

Chrome Manifest V3 extension that counts completed ChatGPT prompt sends in a fixed three-hour window. The first counted prompt starts the window; after three hours the display returns to `0/160` until the next prompt starts a new window.

## Build

```sh
npm install
npm run build
```

Load the `extension` directory in `chrome://extensions` with Developer mode enabled.

## How It Counts

The service worker observes, but does not block or modify, `POST https://chatgpt.com/backend-api/f/conversation` requests. It counts a request only after Chrome reports the request completed with a 2xx status and the JSON body looks like a user prompt send.

The inline counter is inserted immediately before ChatGPT's temporary chat button in the header.

## Optional Sync

The popup accepts a `DATABASE_URL` and stores it locally in the extension. Direct browser extensions cannot open generic TCP Postgres connections, so the built-in sync path supports Neon Postgres connection strings, whose serverless driver uses HTTPS.

On Test or first sync, the extension creates this table:

```sql
CREATE TABLE IF NOT EXISTS chatgpt_prompt_counter_windows (
  id text PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  window_started_at timestamptz,
  count integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
```

If no database URL is saved, counting remains local to the browser profile.
