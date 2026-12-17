---
{
  "slug": "cybersecurity-for-legal-support-professionals",
  "title": "Cybersecurity for legal support professionals: recognising and stopping the threats",
  "dek": "Law firms hold confidential information and client money, which makes their staff prime targets. How phishing, payment diversion fraud, impersonation and account takeover work, the warning signs, and exactly what to do when something looks wrong.",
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
    "Criminals target law firm staff because firms hold confidential data and move client money; legal support staff are often the first point of contact.",
    "Pressure, secrecy and changes to payment details are the strongest warning signs, whoever the message appears to come from.",
    "Never change bank details or make a payment on the strength of an email; verify by calling a number you already hold.",
    "Report suspicious messages and mistakes immediately using your firm's procedure; speed limits the damage, and the firm may have legal reporting deadlines.",
    "Strong unique passwords, multi-factor authentication and locked screens stop many attacks before they start."
  ],
  "seoTitle": "Cybersecurity for legal support staff: phishing and fraud",
  "seoDescription": "How legal support staff can recognise phishing, payment diversion fraud and impersonation, respond correctly and protect client data and money in a UK law firm.",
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
        "prompt": "This email has arrived in the shared inbox you manage. Select every line that contains a warning sign described in this guide.",
        "document": {
          "title": "Incoming email (illustrative)",
          "meta": "The client, Mr Ben Carter, is buying a house; completion is on Friday. His email address on file is ben.carter@example.com.",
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
          "f1": "The sender address differs from the one on file. Display names are easy to fake; check the actual address.",
          "f4": "Any change of bank details or request for the firm's account details by email is the classic sign of payment diversion fraud.",
          "f5": "Discouraging a call is designed to stop you verifying. Verification by phone on a known number is exactly what you should do.",
          "f6": "Artificial urgency pressures you into skipping checks."
        },
        "explanation": "The subject line and opening look genuine because fraudsters often have access to real correspondence, so a correct matter reference proves nothing. The warning signs are a different sender address, a payment or bank detail request, discouraging verification, and urgency. Do not reply or click anything: report it under firm procedure and alert the fee earner, who will contact the client on a number already held on file."
      }
    },
    {
      "id": "cyber-clicked-link",
      "title": "You clicked the link",
      "spec": {
        "kind": "choice",
        "prompt": "What should you do first?",
        "context": "You clicked a link in an email that seemed to come from the firm's IT team and entered your password on the page that opened. A minute later you notice the web address was not your firm's.",
        "options": [
          {
            "id": "a",
            "text": "Change your password later today and say nothing, since you caught it quickly."
          },
          {
            "id": "b",
            "text": "Report it immediately to IT or the person named in your firm's procedure, explaining exactly what you clicked and entered, and follow their instructions."
          },
          {
            "id": "c",
            "text": "Delete the email so nobody else clicks it, then carry on."
          },
          {
            "id": "d",
            "text": "Reply to the email asking whether it is genuine."
          }
        ],
        "answer": "b",
        "feedback": {
          "a": "Attackers can use stolen credentials within minutes. Staying silent also prevents the firm assessing whether data has been accessed, which it may have a legal duty to report quickly.",
          "b": "Correct. Speed matters most. Reporting honestly lets the firm reset access, check for misuse and decide on any notifications. Firms with a good security culture treat prompt reporting as the right behaviour.",
          "c": "Deleting the email destroys evidence IT may need and does nothing about your exposed password.",
          "d": "Replying engages the attacker and confirms your address is active."
        },
        "explanation": "Mistakes happen to careful people; phishing is designed to fool them. The serious error is delay. Report immediately, with the details, and follow instructions."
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
## Why legal support staff are targets

Law firms hold exactly what criminals want: confidential information about individuals and businesses, and large sums of client money moving to and from bank accounts, often on predictable dates. The SRA's thematic review of cybercrime affecting firms found that email modification fraud was the most frequently reported attack, with phishing and telephone-based scams also common.

Legal support staff are often the first point of contact: managing shared inboxes, answering calls, handling documents and preparing payments. Attackers know this. The good news is that the same position makes you one of the firm's strongest defences.

This guide focuses on recognising and responding to threats. It is part of our [guide to the software legal assistants use](/insights/essential-software-for-legal-assistants). If you work from home, our guide to [managing confidential information remotely](/insights/managing-confidential-information-remotely) covers the controls for remote working.

> [!NOTE] Follow your firm's procedure
> Every firm has its own security policies and reporting routes. This article explains the principles; your firm's procedure tells you exactly whom to contact and how.

## The main threats

| Threat | What it looks like | Typical aim |
|---|---|---|
| Phishing | An email designed to make you click a link, open an attachment or enter your password | Stealing credentials or installing malicious software |
| Spear phishing | A phishing email tailored to you or your firm, using real names and details | The same, but more convincing |
| Payment diversion fraud (email modification fraud) | A message, apparently from a client, the firm or another firm, changing bank details | Diverting a payment to the criminal's account |
| Business email compromise | A criminal gains access to a real email account and sends messages from it | Fraud using a trusted identity |
| CEO fraud or "whaling" | A message apparently from a partner or senior manager demanding an urgent payment or confidential information | Fraud through authority and pressure |
| Vishing and smishing | Telephone calls or text messages impersonating IT, a bank, a client or a court | Obtaining information, passwords or payments |
| Malicious attachments | Invoices, "scanned documents" or court papers carrying malware | Access to systems, ransomware |

Criminals increasingly use AI tools to write convincing messages and, in some cases, imitate voices. Polished writing is no longer a sign that a message is genuine. See [AI and the legal assistant role](/insights/ai-and-the-legal-assistant-role).

## The warning signs

The NCSC notes that spotting every phishing email is hard, which is why firms use several layers of defence. Your layer is noticing and reporting. The strongest warning signs are about the request, not the spelling:

- **A change to payment or bank details**, or a request for the firm's account details, by email or message.
- **Urgency or pressure:** "within the hour", "or the deal will fail", "the partner needs this now".
- **Secrecy or bypassing process:** "don't call", "keep this between us", "no need to go through accounts".
- **A sender address that does not match** the one on file, even if the display name is right.
- **Unexpected links or attachments**, especially asking you to log in.
- **Unusual requests from familiar people:** a partner asking you to buy gift vouchers, or a client suddenly writing in a different style.
- **Correct details used to build trust:** a real matter reference or completion date does not prove a message is genuine, because criminals often have access to real correspondence.

{{exercise:cyber-spot-red-flags}}

## Payment diversion fraud: the threat that costs most

Payment diversion fraud deserves special attention because the losses can be devastating and hard to recover. A typical pattern, here described in illustrative terms:

```timeline
Weeks before | Access | A criminal gains access to an email account belonging to the client, the firm or another party, often through phishing, and reads the correspondence quietly.
Days before | Preparation | The criminal learns the transaction timetable, the people involved and how they write.
Critical moment | Interception | Just before a payment, the criminal sends a convincing email (from the real account or a lookalike) giving "new" bank details.
Payment | Diversion | Money is sent to the criminal's account and moved on quickly.
After | Discovery | The real recipient asks where the money is; recovery may be difficult.
```

The defence is a firm rule, applied every time: **bank details are never changed, and payments are never made, on the strength of an email.** Changes are verified by calling the person on a number already held on file (never a number in the suspicious message), following your firm's procedure. Many firms also tell clients at the start of a matter that the firm will never change its bank details by email. If a client tells you they have received such an email, treat it as urgent and tell the fee earner and the firm's designated contact at once.

> [!WARNING] If a payment may have been diverted
> Speed is everything. Tell the fee earner and your firm's designated contact (often the finance team or compliance officer) immediately. Banks may be able to act if they are told quickly.

## What to do when something looks wrong

```process
Stop | Do not click, open, reply, forward to colleagues or pay.
Verify independently | If you need to check whether a request is real, contact the person using details you already hold, not those in the message.
Report | Use your firm's reporting route straight away: a report button, the IT helpdesk or the named contact.
Preserve | Do not delete the message unless told to; IT may need it.
Record | Note what happened and when, especially if you clicked or entered anything.
```

Outside work, or if your firm's procedure tells you to, suspicious emails can also be forwarded to the NCSC's Suspicious Email Reporting Service at report@phishing.gov.uk, and suspicious text messages to 7726.

## If you made a mistake

Phishing is designed to fool careful people. If you clicked a link, opened an attachment, entered your password or sent something to the wrong place, the most important thing is to **report it immediately and honestly**. Attackers can act within minutes, and the firm needs to reset access, check what happened and decide on next steps.

There may also be legal deadlines. Where a personal data breach is likely to result in a risk to people's rights and freedoms, organisations must notify the Information Commissioner's Office without undue delay and, where feasible, within 72 hours of becoming aware of it. Firms may also have reporting obligations to their regulator. Deciding whether and what to report is for the firm, not you; your job is to make sure the firm knows in time to decide.

{{exercise:cyber-clicked-link}}

## Everyday habits that stop attacks

Many attacks fail at the first hurdle if basic habits are in place. The NCSC's guidance for small organisations sets out a sensible baseline.

| Habit | Why it works |
|---|---|
| Use a strong, unique password for each account, or a password manager if your firm provides one | A password stolen from one service cannot open another |
| Use multi-factor authentication wherever the firm enables it | A stolen password alone is not enough |
| Never approve a sign-in prompt you did not start | Attackers sometimes trigger repeated prompts hoping you will approve one |
| Lock your screen whenever you step away | Prevents casual access and shoulder surfing |
| Install updates when prompted | Closes known security weaknesses |
| Use only firm-approved systems and devices | Keeps client data inside the firm's protections |
| Check recipients before sending | Misdirected email is a common cause of breaches |
| Be careful what you share publicly about your work | Attackers research staff on social media to build convincing messages |

## Telephone and in-person tactics

Not every attack arrives by email. Be wary of callers claiming to be from IT asking for your password or a code (genuine IT staff should never need your password), callers claiming to be a client but unable to confirm details, and unexpected "couriers" or visitors asking for documents. Verify identity under firm procedure, and if in doubt, take a message and call back on a known number.

## Confidentiality and the bigger picture

Cybersecurity is one part of a wider duty. Solicitors must keep clients' affairs confidential, and firms must keep personal data secure under UK data protection law. Your security habits are how those duties are met day to day. For the professional duty itself, see [client confidentiality in legal practice](/insights/client-confidentiality-in-legal-practice); for safe handling of payment-related correspondence, see [legal correspondence and professional communication](/insights/legal-correspondence-and-professional-communication).

The Academy's [curriculum](/curriculum) includes a full module on data protection and information security, covering phishing, payment diversion fraud and breach escalation, assessed within the [ALA Certified Legal Assistant qualification](/qualification).

{{cta:certification}}
