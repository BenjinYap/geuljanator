# geuljanator

Write Korean one geulja at a time and build up a sentence. Each geulja is typed, romanized and spelled out letter by letter, and the sentence is translated to English.

- `public/`: the page. The letter breakdown and romanization are calculated here, with no API.
- `api/read.js`: sends the drawing to Gemini and returns the likely characters with meanings.
- `api/translate.js`: translates the sentence with Gemini.
- `lib/gemini.js`: the passcode check and the Gemini call both functions share.

## Run locally

Copy `.env.example` to `.env.local`, fill it in, then run `npm run dev`. `npm test` runs the tests.

## Deploy

Import the repo in Vercel and set `GEMINI_API_KEY` and `PASSCODE`. Every push to the production branch then deploys.
