# Prepared email drafts

Emails agreed in conversation with Claude Code are saved here, one Markdown file per email, and deployed.
Each file appears in Admin → Email marketing → Campaigns under **Prepared drafts**; "Create draft" makes it a
draft campaign, which is then edited, tested and sent in the admin as usual. Nothing here is ever sent
automatically, and a file can be created as a draft only once (the campaign records the file's key).

```
---
subject: The subject line (required, up to 150 characters)
preheader: Optional preview text shown after the subject in the inbox
topics: optional, comma-separated subscriber topics; empty means everyone
audience: optional; not_registered sends only to subscribers without an Academy account
note: optional note for the admin list, not sent
---
Hi [First name],

Body in the campaign editor's Markdown: blank line between paragraphs, ## subheadings, * bullets,
**bold**, [links](https://…), and a link on a line of its own becomes a button.
```

The file name (without .md) is the key, for example `2027-01-first-edition`. Use lower case, digits and hyphens.
Copy rules: follow BRAND_VOICE.md and run `npm run lint:copy -- content/email/<file>.md`.
