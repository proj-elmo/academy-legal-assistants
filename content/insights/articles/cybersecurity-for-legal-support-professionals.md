---
{
  "slug": "cybersecurity-for-legal-support-professionals",
  "title": "What should law firm staff know about cybersecurity?",
  "dek": "Law firms hold confidential information and move client money, and support staff handling the inbox and the phones are often the first people a fraudster contacts. This guide to cybersecurity for law firm staff covers the common attacks, the warning signs and what to do when a message looks wrong.",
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
    "Treat any email that changes bank details, discourages a phone call or sets a short deadline as suspect, even if it quotes the correct matter reference.",
    "Verify any change of bank details by phoning the person on a number already on the file, never one given in the message.",
    "If you click a link or enter your password on a suspect page, report it at once with full details, because a stolen login can be used within minutes.",
    "Use a different password for every account, turn on multi-factor authentication and never approve a sign-in prompt you did not start."
  ],
  "seoTitle": "What should law firm staff know about cybersecurity?",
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
      "title": "Which lines show a warning sign?",
      "spec": {
        "kind": "doc-review",
        "prompt": "This email has just arrived in the shared inbox you manage. Select every line that shows a warning sign from this guide.",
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
          "f1": "This is not the address on file. Display names are easy to fake, so always check the actual address.",
          "f4": "A change of bank details, or a request for the firm's account details, by email is the classic opening of payment diversion fraud.",
          "f5": "Asking you not to call is designed to stop you checking. A call to a number you already hold is the right response.",
          "f6": "Artificial urgency is intended to make you skip the checks."
        },
        "explanation": "The subject line and opening look genuine because fraudsters are often reading the real correspondence, so a correct matter reference proves nothing. The warning signs are the different sender address, the bank detail request, the discouragement from calling and the deadline. Do not reply or click: report it under the firm's procedure and alert the fee earner, who will contact the client on a number already on the file."
      }
    },
    {
      "id": "cyber-clicked-link",
      "title": "What should you do after clicking a phishing link?",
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
          "b": "Correct. Speed matters most. An honest report lets the firm reset access, look for misuse and decide on any notifications. A firm with a sound security culture treats a prompt report as the right behaviour.",
          "c": "Deleting it destroys evidence IT may need, and does nothing about the password you have entered.",
          "d": "Replying engages the attacker and confirms your address is live."
        },
        "explanation": "Phishing is designed to catch careful people. The serious mistake is failing to report it. Report at once, with the details, and follow instructions."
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
## Why does cybersecurity matter for law firm staff?

Law firms hold confidential information about people and businesses, and they move large sums of client money, often on dates that appear in the correspondence. That makes them an attractive target for fraud, and it is why cybersecurity for law firm staff is part of everyone's job rather than a matter for the IT department alone. When the SRA reviewed cybercrime affecting firms, email modification fraud was the attack reported most often, followed by phishing and phone scams.

Support staff usually manage the shared inbox, answer the phones, chase documents and prepare payment requests, so they are often the first people an attacker contacts. The same position makes them one of the firm's most effective defences.

This guide covers recognising threats and responding properly. It forms part of our wider [guide to the systems legal assistants use every day](/insights/essential-software-for-legal-assistants). Home working (screens, routers and shared spaces) is covered in our guide to [keeping client material safe when you work remotely](/insights/managing-confidential-information-remotely).

> [!NOTE] Your firm's procedure takes precedence
> Every firm has its own security policy and reporting route. This guide sets out the principles. Your firm's procedure tells you who to contact, what to use and in what order.

## Which attacks target law firm staff?

| Threat | What arrives | What the attacker wants |
|---|---|---|
| Phishing | An email asking you to click a link, open an attachment or enter your password | Your login, or a way to install malicious software |
| Spear phishing | Phishing tailored to you or your firm, with real names and details | The same, with a far more convincing disguise |
| Payment diversion fraud (email modification fraud) | A message that appears to come from the client, your firm or the other side, giving new bank details | To redirect a payment into the criminal's account |
| Business email compromise | Someone gains access to a genuine mailbox and sends messages from it | Fraud using a trusted sender |
| CEO fraud, or "whaling" | A message from a "partner" or senior manager demanding an urgent payment or confidential information | Fraud relying on seniority and pressure |
| Vishing and smishing | Calls or texts claiming to be from IT, a bank, a client or a court | Information, passwords or money |
| Malicious attachments | An "invoice", "scanned document" or "court papers" carrying malware | Access to the firm's systems, or ransomware |

Fraudulent emails were once easy to spot from their poor English. Criminals now use AI tools to write fluent messages and, in some cases, to imitate voices, so good writing tells you nothing about who sent a message. Our article on [where AI fits in the legal assistant's work](/insights/ai-and-the-legal-assistant-role) covers the wider subject.

## How to spot a phishing email

The NCSC acknowledges that catching every phishing email is difficult, which is why organisations use several layers of defence. You are one of those layers, and your role is to notice and report. The most reliable warning signs are in what the message asks you to do:

- **New payment or bank details**, or a request for the firm's own account details, sent by email or message.
- **A deadline:** "within the hour", "or the deal will fall through", "the partner needs this now".
- **Secrecy, or a way round the usual process:** "don't call me", "keep this between us", "no need to involve accounts".
- **A sender address that differs from the one on file**, even though the display name looks right.
- **Unexpected links or attachments**, especially ones that ask you to log in.
- **Familiar people behaving unusually:** a partner who suddenly asks you to buy gift vouchers, or a client whose writing style has changed.
- **Real details used to build trust:** a correct matter number or completion date proves nothing, because fraudsters are often reading the real correspondence.

{{exercise:cyber-spot-red-flags}}

## How does payment diversion fraud work?

Payment diversion fraud causes the largest losses, and the money is often hard to recover. In illustrative terms, it usually follows this pattern:

```timeline
Weeks before | Access | Someone gains access to an email account belonging to the client, the firm or another party (usually through phishing) and reads the correspondence.
Days before | Preparation | They learn the timetable, who is involved and how each person writes.
Critical moment | Interception | Shortly before money moves, a convincing email arrives from the real account or a lookalike with "updated" bank details.
Payment | Diversion | The funds reach the criminal's account and are moved on quickly.
After | Discovery | The genuine recipient asks where the money is. Recovering it may be difficult.
```

The defence is a fixed rule: **no change of bank details, and no payment, is ever made on the strength of an email.** Fraudsters know completion days well, and their emails tend to arrive in the hour when everyone is busiest and least inclined to pick up the phone. Any change is checked by phoning the person on a number already on the file (never one supplied in the suspect message), following your firm's procedure. Many firms also tell clients at the outset that the firm will never change its bank details by email. If a client calls to say they have received such an email, treat it as urgent and tell the fee earner and the firm's designated contact immediately.

> [!WARNING] If money may already have been sent
> Tell the fee earner and the firm's designated contact (often finance or the compliance officer) at once. Banks can sometimes intervene, but only if they are told quickly.

## What to do when a message looks suspicious

```process
Stop | Do not click, open, reply, forward it to colleagues or make a payment.
Verify independently | If you need to know whether a request is genuine, contact the person using details you already hold, never those in the message.
Report | Use the firm's route straight away: the report button, the IT helpdesk or the named contact.
Preserve | Leave the message where it is unless told otherwise. IT may need it.
Record | Write down what happened and when, especially if you clicked or entered anything.
```

Outside work, or where your firm's procedure says so, suspicious emails can also be sent to the NCSC's Suspicious Email Reporting Service at report@phishing.gov.uk, and suspicious texts can be forwarded to 7726.

## What should you do if you clicked a phishing link?

Phishing is designed to catch careful people, so being caught does not reflect on your competence. What matters is what you do in the next few minutes. If you clicked a link, opened an attachment, entered your password or sent something to the wrong person, **report it straight away and give full details**. Attackers can use a stolen login within minutes, and the firm needs to reset access, establish what happened and decide on next steps.

There may also be a legal deadline. Where a personal data breach is likely to result in a risk to people's rights and freedoms, the organisation must notify the Information Commissioner's Office without undue delay and, where feasible, within 72 hours of becoming aware of it. Firms may also have reporting obligations to their regulator. Whether to report, and what to report, is the firm's decision. Your responsibility is to make sure the firm knows in time to make it.

{{exercise:cyber-clicked-link}}

## Everyday security habits

Many attacks fail at the first step if the basics are in place. The NCSC's guidance for small organisations is a sensible baseline.

| Habit | Why it helps |
|---|---|
| A strong, different password for every account, or the firm's password manager if there is one | A password stolen from one service will not open another |
| Multi-factor authentication wherever the firm enables it | A stolen password alone is not enough to log in |
| Never approve a sign-in prompt you did not start | Attackers send repeated prompts hoping someone will approve one |
| Lock the screen every time you leave the desk | Prevents casual access and shoulder surfing |
| Install updates when prompted | Closes vulnerabilities that are already publicly known |
| Use only firm-approved systems and devices | Keeps client data within the firm's protections |
| Check the recipient line before sending | Misdirected email is a common cause of breaches |
| Think before posting about work online | Attackers use social media to find details that make a message convincing |

## Phone calls and visitors

Not every attack arrives by email. Be wary of a caller from "IT" who asks for your password or a code (genuine IT staff should never need your password), a "client" who cannot confirm basic details, and an unexpected courier or visitor who has come to collect documents. A real IT team can reset your password without ever knowing it, which makes a request for it a reliable warning sign. Check identity under your firm's procedure. If in doubt, take a message and call back on a number you already know.

## How cybersecurity relates to your wider duties

Security habits are how wider legal obligations are met in daily work. Solicitors must keep their clients' affairs confidential, and firms must keep personal data secure under UK data protection law. For the professional duty in full, read [our guide to client confidentiality](/insights/client-confidentiality-in-legal-practice). For letters and emails that refer to payments, see [writing professional legal correspondence](/insights/legal-correspondence-and-professional-communication).

The Academy's [course curriculum](/curriculum) includes a full module on data protection and information security, covering phishing, payment diversion fraud and breach escalation. It is assessed as part of the [ALA Certified Legal Assistant qualification](/qualification).

{{cta:certification}}
