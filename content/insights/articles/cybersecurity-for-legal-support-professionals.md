---
{
  "slug": "cybersecurity-for-legal-support-professionals",
  "title": "Cybersecurity for law firm staff: phishing, payment fraud and how not to be the way in",
  "dek": "Law firms hold secrets and move client money, and the people on the inbox and the phones are the first thing a fraudster meets. A practical guide to cybersecurity for law firm staff: how the cons work, the warning signs, and exactly what to do when an email smells wrong.",
  "format": "technology-guide",
  "category": "legal-technology",
  "tags": [
    "legal-technology",
    "cybersecurity",
    "data-protection",
    "confidentiality"
  ],
  "series": null,
  "status": "fact-check",
  "cluster": "legal-technology",
  "isCornerstone": false,
  "cornerstone": "essential-software-for-legal-assistants",
  "primaryIntent": "informational",
  "primaryQuery": "cybersecurity for law firm staff",
  "relatedQueries": [
    "phishing law firm",
    "payment diversion fraud law firm",
    "cyber security legal assistants",
    "how to spot a phishing email",
    "email modification fraud conveyancing"
  ],
  "audience": "Legal assistants, legal secretaries, paralegals and legal cashiers in England and Wales.",
  "entities": [
    "phishing",
    "spear phishing",
    "business email compromise",
    "payment diversion fraud",
    "email modification fraud",
    "vishing",
    "multi-factor authentication",
    "National Cyber Security Centre",
    "Solicitors Regulation Authority",
    "Information Commissioner's Office",
    "personal data breach"
  ],
  "products": [
    "certification",
    "free-lesson"
  ],
  "modules": [
    "m18",
    "m17",
    "m19"
  ],
  "competencies": [
    "infosec",
    "technology",
    "judgement"
  ],
  "jurisdictions": [
    "England and Wales",
    "United Kingdom"
  ],
  "takeaways": [
    "Fraudsters target law firms because they hold confidential data and move client money, and support staff are usually the first people an attacker reaches.",
    "Pressure, secrecy and new bank details are the giveaways, whoever the message claims to be from.",
    "Bank details never change and payments never go out because an email said so: ring a number you already hold.",
    "If you clicked, say so at once and in full. Speed limits the damage, and the firm may be up against a legal reporting deadline.",
    "Unique passwords, multi-factor authentication and a locked screen stop a lot of attacks before they begin."
  ],
  "seoTitle": "Cybersecurity for law firm staff: phishing and fraud",
  "seoDescription": "How law firm support staff spot phishing, payment diversion fraud and impersonation, what to do if you clicked, and the habits that keep client money safe.",
  "sources": [
    {
      "id": "s1",
      "title": "Phishing attacks: defending your organisation",
      "publisher": "National Cyber Security Centre",
      "url": "https://www.ncsc.gov.uk/guidance/phishing",
      "accessed": "2026-12-17",
      "note": "NCSC's layered approach to phishing defence, including helping users identify and report suspicious messages and noting that spotting every phishing email is hard."
    },
    {
      "id": "s2",
      "title": "Report a scam email",
      "publisher": "National Cyber Security Centre",
      "url": "https://www.ncsc.gov.uk/collection/phishing-scams/report-scam-email",
      "accessed": "2026-12-17",
      "note": "The Suspicious Email Reporting Service: suspicious emails can be forwarded to report@phishing.gov.uk."
    },
    {
      "id": "s3",
      "title": "Cyber Security: A thematic review",
      "publisher": "Solicitors Regulation Authority",
      "url": "https://www.sra.org.uk/sra/research-publications/cyber-security/",
      "accessed": "2026-12-17",
      "note": "SRA review of cybercrime affecting firms; email modification fraud was the most frequent attack reported, with phishing and vishing also common."
    },
    {
      "id": "s4",
      "title": "How to reduce the risk of being affected by cybercrime",
      "publisher": "Solicitors Regulation Authority",
      "url": "https://www.sra.org.uk/solicitors/resources/cybercrime/cybersecurity-advice/",
      "accessed": "2026-12-17",
      "note": "SRA advice to firms on reducing cybercrime risk."
    },
    {
      "id": "s5",
      "title": "Report a personal data breach / 72 hours: how to respond to a personal data breach",
      "publisher": "Information Commissioner's Office",
      "url": "https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/",
      "accessed": "2026-12-17",
      "note": "Where a breach is likely to result in a risk to people's rights and freedoms, organisations must notify the ICO without undue delay and, where feasible, within 72 hours of becoming aware."
    },
    {
      "id": "s6",
      "title": "Small Business Guide: Cyber Security",
      "publisher": "National Cyber Security Centre",
      "url": "https://www.ncsc.gov.uk/collection/small-business-guide",
      "accessed": "2026-12-17",
      "note": "Baseline advice on passwords, devices, backups and phishing."
    }
  ],
  "exercises": [
    {
      "id": "cyber-spot-red-flags",
      "title": "Spot the warning signs",
      "spec": {
        "kind": "doc-review",
        "prompt": "This has just landed in the shared inbox you look after. Select every line that shows a warning sign from this guide.",
        "document": {
          "title": "Incoming email (illustrative)",
          "meta": "The client, Mr Ben Carter, is buying a house and completion is on Friday. The email address on file for him is ben.carter@example.com.",
          "lines": [
            {
              "id": "f1",
              "text": "From: Ben Carter <ben.carter.home@example.net>"
            },
            {
              "id": "f2",
              "text": "Subject: RE: 004781 Purchase of 22 Orchard Way"
            },
            {
              "id": "f3",
              "text": "Hi, thanks for your email yesterday about the completion statement."
            },
            {
              "id": "f4",
              "text": "Please note my bank has changed and the balance of my deposit will now come from my new account. Please send your client account details to this address so I can set up the transfer."
            },
            {
              "id": "f5",
              "text": "I'm in meetings all day so please don't call, just reply here."
            },
            {
              "id": "f6",
              "text": "This needs to be done in the next hour or we'll miss completion."
            },
            {
              "id": "f7",
              "text": "Thanks, Ben"
            }
          ]
        },
        "issues": [
          "f1",
          "f4",
          "f5",
          "f6"
        ],
        "notes": {
          "f1": "Not the address on file. Display names cost nothing to fake, so always look at the actual address.",
          "f4": "A change of bank details, or a request for the firm's account details, by email is the textbook opening of payment diversion fraud.",
          "f5": "Asking you not to ring is designed to stop you checking. A call to a number you already hold is precisely the right move.",
          "f6": "Manufactured urgency is there to hurry you past the checks."
        },
        "explanation": "The subject line and opening look genuine because fraudsters are often reading the real correspondence, so a correct matter reference proves nothing. The giveaways are the different sender address, the bank detail request, the discouragement from calling and the deadline. Don't reply and don't click: report it under firm procedure and alert the fee earner, who will contact the client on a number already on the file."
      }
    },
    {
      "id": "cyber-clicked-link",
      "title": "You clicked the link",
      "spec": {
        "kind": "choice",
        "prompt": "What do you do first?",
        "context": "An email that looked like it came from the firm's IT team had a link in it. You clicked, and typed your password into the page that opened. A minute later you notice the web address wasn't your firm's.",
        "options": [
          {
            "id": "a",
            "text": "Change your password later today and keep quiet, since you spotted it quickly."
          },
          {
            "id": "b",
            "text": "Report it straight away to IT or whoever your firm's procedure names, saying exactly what you clicked and typed, and do what they tell you."
          },
          {
            "id": "c",
            "text": "Delete the email so nobody else falls for it, and get on with your day."
          },
          {
            "id": "d",
            "text": "Reply to the email and ask if it's genuine."
          }
        ],
        "answer": "b",
        "feedback": {
          "a": "Stolen logins can be used within minutes. Keeping quiet also stops the firm working out whether data has been accessed, which it may have a legal duty to report quickly.",
          "b": "Correct. Speed is everything. An honest report lets the firm reset access, look for misuse and decide on any notifications. A firm with a healthy security culture treats a prompt report as exactly the right behaviour.",
          "c": "Deleting it throws away evidence IT may need, and does nothing about the password you have just handed over.",
          "d": "Replying engages the attacker and confirms your address is live."
        },
        "explanation": "Careful people get phished; that is the whole design. The real mistake is sitting on it. Report at once, with the details, and follow instructions."
      }
    }
  ],
  "related": [
    "essential-software-for-legal-assistants",
    "managing-confidential-information-remotely",
    "client-confidentiality-in-legal-practice",
    "legal-correspondence-and-professional-communication",
    "ai-and-the-legal-assistant-role"
  ],
  "brief": {
    "title": "Cybersecurity for legal support professionals: recognising and stopping the threats",
    "slug": "cybersecurity-for-legal-support-professionals",
    "primaryIntent": "informational",
    "primaryTopic": "Cyber threats facing legal support staff and how to respond",
    "primaryQuery": "cybersecurity for law firm staff",
    "relatedQueries": [
      "phishing law firm",
      "payment diversion fraud law firm",
      "cyber security legal assistants",
      "how to spot a phishing email",
      "email modification fraud conveyancing"
    ],
    "supportingQuestions": [
      "Why are law firms targeted?",
      "What does phishing look like?",
      "How does payment diversion fraud work?",
      "What should I do if I clicked a link?",
      "What everyday habits reduce risk?",
      "Who must be told about a breach?"
    ],
    "entities": [
      "phishing",
      "payment diversion fraud",
      "business email compromise",
      "vishing",
      "multi-factor authentication",
      "NCSC",
      "SRA",
      "ICO"
    ],
    "terminology": [
      "phishing",
      "spear phishing",
      "whaling",
      "vishing",
      "smishing",
      "business email compromise",
      "MFA",
      "personal data breach"
    ],
    "audience": "All legal support staff",
    "knowledgeLevel": "Beginner",
    "angle": "Threat-focused and action-focused, with a red-flag doc-review and an incident-response choice.",
    "coverage": [
      "Why firms are targeted",
      "Threat types",
      "Warning signs",
      "Payment diversion fraud",
      "What to do",
      "Daily habits",
      "Breach reporting context"
    ],
    "exclusions": [
      "Home-working controls (managing-confidential-information-remotely)",
      "The confidentiality duty in depth (client-confidentiality-in-legal-practice)",
      "Technical controls for IT teams"
    ],
    "cornerstone": "/insights/essential-software-for-legal-assistants",
    "supportingArticles": [
      "digital-collaboration-in-legal-practice",
      "ai-and-the-legal-assistant-role"
    ],
    "commercialPages": [
      "/curriculum",
      "/qualification"
    ],
    "modules": [
      "m18",
      "m17",
      "m19"
    ],
    "outboundLinks": [
      {
        "url": "/insights/essential-software-for-legal-assistants",
        "anchor": "legal technology guide",
        "why": "Cornerstone"
      },
      {
        "url": "/insights/managing-confidential-information-remotely",
        "anchor": "working remotely",
        "why": "Remote cluster"
      },
      {
        "url": "/insights/client-confidentiality-in-legal-practice",
        "anchor": "duty of confidentiality",
        "why": "Professional standards"
      },
      {
        "url": "/insights/ai-and-the-legal-assistant-role",
        "anchor": "AI",
        "why": "Sibling"
      }
    ],
    "inboundOpportunities": [
      {
        "url": "/insights/legal-correspondence-and-professional-communication",
        "anchor": "cybersecurity for legal support professionals",
        "why": "Payment instruction warning"
      },
      {
        "url": "/insights/managing-confidential-information-remotely",
        "anchor": "phishing and payment fraud",
        "why": "Remote guide"
      }
    ],
    "overlapNotes": "Threat recognition and response only; remote controls and confidentiality duty owned elsewhere."
  },
  "factCheck": [
    "SRA thematic review: 'email modification fraud was the most frequent attack' and phishing/vishing common, from search snippets of the SRA page; no figures quoted. Confirm.",
    "ICO 72-hour notification: confirmed from ICO pages via search ('as soon as possible and where feasible within 72 hours' where a risk is likely). Confirm exact wording; note DUAA 2025 guidance review.",
    "report@phishing.gov.uk confirmed by multiple official sources in search results; 7726 for texts. Confirm NCSC page.",
    "Search used instead of fetch: ncsc.gov.uk, sra.org.uk and ico.org.uk were unreachable from this environment."
  ]
}
---
## Cybersecurity for law firm staff: why the support desk is the front line

Ask a fraudster where the secrets and the money are kept and you will be pointed at a law firm. Firms sit on confidential information about people and businesses, and they move large sums of client money in and out of bank accounts, frequently on dates that are written into the correspondence for anyone to read. That is why cybersecurity for law firm staff is not an IT department hobby. When the SRA reviewed cybercrime affecting firms, email modification fraud was the attack reported most often, with phishing and phone scams close behind.

Now think about who sits on the shared inbox, answers the phones, chases the documents and sets up the payment requests. Support staff are usually the first human any attacker meets. The cheering corollary is that the same seat makes you one of the best defences the firm has.

This piece is about spotting threats and reacting properly. It sits within our wider [guide to the systems legal assistants use every day](/insights/essential-software-for-legal-assistants). The home-working side of things (screens, routers, the kitchen table) lives in our guide to [keeping client material safe when you work remotely](/insights/managing-confidential-information-remotely).

> [!NOTE] Your firm's procedure wins
> Every firm has its own security policy and its own reporting route. What follows is the principle. Your firm's procedure tells you who to ring, what button to press and in what order.

## The cons you will meet

| Threat | What turns up | What they are after |
|---|---|---|
| Phishing | An email that wants you to click a link, open an attachment or type in your password | Your login, or a foothold for malicious software |
| Spear phishing | Phishing built around you or your firm, with real names and real details | The same prize, with a much better disguise |
| Payment diversion fraud (email modification fraud) | A message that looks like it comes from the client, your firm or the other side, announcing new bank details | Redirecting a payment into the criminal's account |
| Business email compromise | Someone gets into a genuine mailbox and writes from it | Fraud wearing a trusted face |
| CEO fraud, or "whaling" | A "partner" or senior manager who needs an urgent payment or confidential information, now | Fraud by rank and pressure |
| Vishing and smishing | Calls or texts pretending to be IT, a bank, a client or a court | Information, passwords or money |
| Malicious attachments | An "invoice", a "scanned document", some "court papers", all carrying malware | A way into the systems, ransomware |

The scammer's emails used to give themselves away with clumsy English. Not any more. Criminals now use AI tools to write fluent messages and, in some cases, to mimic voices, so a well-written email tells you nothing about who wrote it. Our piece on [where AI fits in the legal assistant's work](/insights/ai-and-the-legal-assistant-role) picks up the wider story.

## How to spot a phishing email: watch the request, not the spelling

The NCSC is candid that catching every phishing email is hard, which is why organisations build several layers of defence. You are one of those layers, and your job is to notice and report. The tells worth watching are in what the message asks you to do:

- **New payment or bank details**, or a request for the firm's own account details, arriving by email or message.
- **A clock ticking:** "within the hour", "or the deal falls over", "the partner needs this now".
- **Secrecy, or a shortcut round the process:** "don't ring me", "keep this between us", "no need to involve accounts".
- **A sender address that is not the one on file**, even though the display name looks right.
- **Links or attachments nobody was expecting**, especially ones that want you to log in.
- **Familiar people behaving oddly:** the partner who suddenly wants gift vouchers bought, the client who writes like a different person.
- **Real details used as bait:** a correct matter number or completion date proves nothing, because fraudsters are often reading the real correspondence.

{{exercise:cyber-spot-red-flags}}

## Payment diversion fraud: the one that empties the account

Of everything here, this is the con with the biggest losses and the worst recovery prospects. In illustrative terms, it usually runs like this:

```timeline
Weeks before | Access | Someone gets into an email account belonging to the client, the firm or another party (phishing is the usual route) and reads along quietly.
Days before | Preparation | They learn the timetable, who is involved and how each person writes.
Critical moment | Interception | Just before money moves, a convincing email arrives from the real account or a lookalike with "updated" bank details.
Payment | Diversion | The funds land in the criminal's account and are moved on fast.
After | Discovery | The genuine recipient asks where their money is. Getting it back may be hard.
```

The defence is a rule that never bends: **no change of bank details, and no payment, ever happens because an email said so.** Any change is checked by phoning the person on a number already on the file (never one supplied in the suspect message), following your firm's procedure. Plenty of firms also warn clients at the outset that the firm will never change its bank details by email. If a client rings to say they have had exactly that email, treat it as urgent and tell the fee earner and the firm's designated contact immediately.

> [!WARNING] If money may already have gone
> Minutes count. Tell the fee earner and the firm's designated contact (often finance or the compliance officer) at once. Banks can sometimes act, but only if they hear quickly.

## What to do when something smells wrong

```process
Stop | Don't click, open, reply, forward it round the office or pay.
Verify independently | If you need to know whether a request is genuine, contact the person on details you already hold, never the ones in the message.
Report | Use the firm's route straight away: the report button, the IT helpdesk or the named contact.
Preserve | Leave the message where it is unless told otherwise. IT may need it.
Record | Write down what happened and when, especially if you clicked or typed anything.
```

Outside work, or where your firm's procedure says so, suspicious emails can also go to the NCSC's Suspicious Email Reporting Service at report@phishing.gov.uk, and dodgy texts can be forwarded to 7726.

## You clicked. Now what?

Phishing is built to catch careful people, so being caught is not a character flaw. What matters is what happens in the next few minutes. If you clicked a link, opened an attachment, typed in your password or sent something to the wrong person, **report it straight away and tell the whole truth**. Attackers can use a stolen login within minutes, and the firm has to reset access, work out what happened and decide what comes next.

The clock may be a legal one too. Where a personal data breach is likely to result in a risk to people's rights and freedoms, the organisation must notify the Information Commissioner's Office without undue delay and, where feasible, within 72 hours of becoming aware of it. Firms may also owe reports to their regulator. Whether to report, and what, is the firm's decision. Yours is making sure the firm finds out in time to make it.

{{exercise:cyber-clicked-link}}

## Small habits, big returns

A surprising number of attacks fall over at the first step if the basics are in place. The NCSC's guidance for small organisations is a sensible baseline.

| Habit | Why it pays |
|---|---|
| A strong, different password for every account, or the firm's password manager if there is one | A password stolen from one service won't open the next |
| Multi-factor authentication wherever the firm switches it on | A stolen password on its own gets nobody in |
| Never approve a sign-in prompt you didn't trigger | Attackers fire off repeated prompts hoping a tired thumb taps "yes" |
| Lock the screen every time you stand up | Stops casual snooping and shoulder surfing |
| Install updates when asked | Closes holes that are already publicly known |
| Stick to firm-approved systems and devices | Keeps client data inside the firm's protections |
| Read the recipient line before you hit send | Misdirected email is a common cause of breaches |
| Think before posting about work online | Attackers mine social media for the details that make a message convincing |

## The phone call and the stranger at reception

Not every attack comes by email. Be wary of the caller from "IT" who needs your password or a code (genuine IT staff should never need your password), the "client" who can't confirm basic details, and the unexpected courier or visitor who has come to collect some documents. Check identity under your firm's procedure. If in any doubt, take a message and ring back on a number you already know.

## Where this sits in your wider duties

Security is how bigger obligations get honoured on an ordinary Tuesday. Solicitors must keep their clients' affairs confidential, and firms must keep personal data secure under UK data protection law. Your habits at the keyboard are where those duties are actually met. For the professional duty in full, read [our guide to client confidentiality](/insights/client-confidentiality-in-legal-practice); for handling letters and emails that mention payments, see [writing professional legal correspondence](/insights/legal-correspondence-and-professional-communication).

The Academy's [course curriculum](/curriculum) includes a full module on data protection and information security, covering phishing, payment diversion fraud and breach escalation. It is assessed as part of the [ALA Certified Legal Assistant qualification](/qualification).

{{cta:certification}}
