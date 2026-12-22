# Project MURMUR

Fake-data demo of agent teams at a wealth management firm. Read README.md first.

## Rules
- Fake data only. Names are trees. Emails end in `@example.com`. Name no real firm or client.
- No paid calls without the owner's yes.
- This repo is meant to be public. Never commit a real name, key, email, or path from your computer.
- Before each commit, run `npm run typecheck && npm test && npm run scrub`. Keep private words in `.scrub-terms`, which git ignores.
- Commit with a GitHub noreply email.

## Decisions to keep
- Tools check the gate themselves. Do not move that check into an agent.
- Tools that change something take the whole signed `Work`, never loose arguments, so an agent cannot change the details.
- Sign-offs cover a hash of everything a person reads. A new field on `Work` that a person reads must go in `workHash`.
- Every amount in a claim needs a `Figure` with a source. The tester fails any other amount.
- Writers do not get the `internal` flag. The reviewer does.
- Email shows no dollar amounts. The vault report can.
- Voice signing always takes two turns.
- No runtime dependencies. Node runs the TypeScript as it is, so use only syntax that Node can strip.
- `data/firm.json` fixes today as 2026-11-17.
- The home screen shows one card at a time: one question, three facts at most, one main button. Put anything else behind "See details".
- Agents may draft without being asked. They may never release without both sign-offs.
- Look: warm paper colors, one accent color, Newsreader for headlines, big type. Questions have six words at most.
