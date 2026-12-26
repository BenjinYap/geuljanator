# geuljanator

Draw a Korean geulja, see it typed, spelled out letter by letter, and translated to English.

- `public/`: the page. The letter breakdown is calculated here, with no API.
- `api/read.js`: sends the drawing to Gemini and returns the likely characters with meanings.

## Run locally

Copy `.env.example` to `.env.local`, fill it in, then run `npm run dev`. `npm test` runs the tests.

## Deploy

Import the repo in Vercel and set `GEMINI_API_KEY` and `PASSCODE`. Every push to the production branch then deploys.
