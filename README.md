# Project MURMUR

**A swarm of agents does a wealth firm’s busywork. People get the final say.**

One question at a time, on your screen or your phone. This is a proof of concept with fake data, real guardrails and 1,000 birds.

A murmuration is a flock of starlings that moves as one. A murmur is a quiet voice. This project has both: a swarm, and a way to talk to it.

![The advisor’s screen. It asks one question: Send Alder the agenda?](docs/screen.png)

**Everything here is fake.** The firm, the clients, the money and the outside tools are all made up. Nothing connects to a real system. This is not financial, tax or legal advice.

## See it on the phone

The advisor does not have to open a page. Each question buzzes their phone. They tap, or they type.

<img src="docs/phone.gif" width="390" alt="A phone buzzes: Send Alder the agenda? The advisor taps Send. The next question is an address change. The advisor types “Sign it”, reads the answer, and types “Confirm”.">

The phone is fake too: it is a page on your computer. It sends no real texts or alerts.

## Try it

You need Node 22.18 or newer. The demo needs no API key and makes no paid calls.

```sh
npm install
npm start        # review screen at http://localhost:4173
npm run demo     # the whole day in the terminal
npm test
```

The screen opens at 8 AM on a fake day. The agents already worked overnight.

1. You are the advisor. Read the first card, then click **Send**.
2. Next to the Alder meeting, click **Play**. The agents read the notes and draft the follow-up.
3. Switch to **Paraplanner** at the top right. The first card is a trap.
4. Click the phone at the top right. The two screens stay in step: sign on one, and the other one moves on.
5. Click the microphone, or type: “Sign it.” Then: “Confirm.”

## Who uses it

- **The paraplanner** checks each draft first.
- **The advisor** gives the final yes.

Nobody has to tell the agents to start. They draft what they can, then bring each person one short question at a time. The details stay one click away.

## What the agents do

| Workflow | What happens |
| --- | --- |
| Meeting prep | Four agents read the CRM, the accounts, the plan and the tax projection at the same time. A writer drafts the agenda. |
| After the meeting | Agents read the notes, try the plan changes in the planning tool, and draft a client report, an email, tasks and new requests. |
| Client service | Each open request gets its own clerk, all at once: address, beneficiaries, required withdrawals, gifts and money moves. |
| New clients | An agent gathers the paperwork and fills each account form. |
| Proactive | A watcher writes the morning brief. It spots deadlines, big deposits, missing forms and birthdays. Then the agents start each draft without being asked. |
| Voice | Ask, start, edit and sign by voice. Signing needs a read-back and the word “confirm”. |

```mermaid
flowchart LR
  W[Watcher] -->|suggests| P1
  L[Lead agent] --> R[Helper agents<br/>at the same time]
  R --> D[Writers]
  D --> C[Tester, reviewer,<br/>compliance]
  C -->|problem| D
  C -->|clean| P1[Paraplanner signs]
  C -->|cannot fix| H[Stops for a person]
  P1 --> P2[Advisor signs]
  P2 --> G{{Gate}}
  G --> T[Custodian, plan, vault,<br/>note taker, email]
```

## What keeps it safe

- **The tools hold the lock, not the agents.** Each tool that changes something outside asks the gate for two sign-offs. An agent that skips the gate gets a refusal.
- **A sign-off fits one exact version.** Change one word, and both people must sign again.
- **No number without a source.** Each number carries the record it came from. The tester reads that record again and redoes the math, before review and again before release.
- **The writer cannot leak a private note without a check.** The writers are not told which findings are private. The reviewer knows, and blocks them.
- **Each agent has a short tool list.** It is in the agent’s file in [`agents/`](agents). The runtime enforces it. Only leads can change anything.
- **Money to an unknown bank stops.** It waits until a person says they called the client.
- **Each step is logged.** Entries are chained by hash, so a changed entry shows. Someone who can rewrite the whole file could still rebuild the chain.

## What is real and what is not

| Real | Not real |
| --- | --- |
| The workflow, checks, sign-off gate, tool limits and log | The firm, clients, accounts and meeting notes |
| Agents that run at the same time, each with its own tools | An AI model. **The agents run on plain rules today**, so each run is free and gives the same answer |
| 2026 federal tax brackets and the required withdrawal table ([sources](data/tax-rules-2026.json)) | The planning model. It is a toy simulation with made-up returns |
| Voice, through your browser | Logins. You choose your role with a button |

The writers and the note reader are the first places where a model would help. The gate and the checks do not care who wrote the draft, so they would stay the same.

Some browsers send microphone audio to their maker to turn it into text. Use the text box if you do not want that.

## Where things are

```
agents/      one file per agent: its job and its tool list
workflows/   meeting prep, follow-up, service requests, onboarding, watcher
src/         agent runner, gate, checks, release and log
mocks/       CRM, custodian, planning, tax, note taker, vault and email
voice/       turns a sentence into one step
web/         the computer screen and the phone
data/        the fake firm
audit/       action logs (not in git)
tests/
```

The planning and tax mocks copy the general style of tools that advisors use, such as eMoney, RightCapital and Holistiplan. This project has no link to those companies.

The fonts are Newsreader and Hanken Grotesk. Both use the SIL Open Font License. Copies are in [`web/fonts/`](web/fonts).

## License

[MIT](LICENSE). The fonts keep their own license.
