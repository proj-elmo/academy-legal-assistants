# Email flows

Automated marketing sequences, one folder per flow and one Markdown file per step. Steps are written and agreed
in conversation with Claude Code, committed and deployed. They appear in Admin → Email marketing → Flows, where
the admin can edit any step (wording and day), switch steps off, add steps, preview, send tests and switch the
flow on or off. Admin edits are stored in the `flow_steps` table and take precedence over these files: changing
a file does not change a step the admin has edited until they use "Reset to original". Check the Flows page
(steps tagged Edited or Added) before changing a file. Engine: `src/lib/server/flows.ts`.

| Folder | Who receives it | Stops when |
|---|---|---|
| `registered/` | Account holders who agreed to marketing email, verified their address and have not enrolled | they enrol or unsubscribe, or the last step has been sent |

Rules the engine enforces: marketing consent only; each step on its `day` after registration; only the latest
due step is sent if a run is missed (no backlog); each step at most once; at most one promotional email per
person per day across all flows; sent through Resend from the Briefing address (marketing is not sent through
Cloudflare Email Service).

```
---
day: 3
subject: Subject line (placeholders allowed)
preheader: Preview text
---
Hi [First name],

Body in the campaign editor's Markdown. A link on a line of its own becomes a button; use one per email.
Links may be relative (/pricing). Prices, counts and thresholds come from settings and content:
{{certification}} {{complete}} {{instalments}} {{instalment}} {{months}} {{monthly}} {{annual}} {{cpdUnits}}
{{modulePass}} {{moduleQuestions}} {{examPass}} {{examQuestions}} {{examMinutes}} {{modules}} {{stages}}
{{lessons}} {{simulations}} {{hours}} {{lessonTitle}} {{lessonMinutes}}
```

File names start with a two-digit number so they sort in order. Never type a £ amount. Follow BRAND_VOICE.md and
run `npm run lint:copy -- content/email/flows`.
