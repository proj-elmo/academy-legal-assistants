---
{
  "slug": "managing-confidential-information-remotely",
  "title": "How to keep client information confidential when working from home",
  "dek": "At home there is no secure entry, confidential waste bin or colleague to notice an open file. For law firm staff, confidentiality when working from home depends on habits that replace the office's protections, and on reporting quickly when something goes wrong.",
  "format": "practical-guide",
  "category": "remote-working",
  "tags": [
    "remote-working",
    "confidentiality",
    "data-protection",
    "cybersecurity"
  ],
  "series": "working-remotely-in-legal-support",
  "status": "fact-check",
  "cluster": "remote-legal-support",
  "isCornerstone": false,
  "cornerstone": "how-to-become-a-legal-virtual-assistant",
  "primaryIntent": "informational",
  "primaryQuery": "confidentiality working from home law firm",
  "primaryTopic": "Practical confidentiality controls for remote legal support work",
  "relatedQueries": [
    "managing confidential information remotely",
    "remote working confidentiality legal assistant",
    "client confidentiality working from home",
    "data breach working from home what to do",
    "video calls confidentiality legal"
  ],
  "audience": "Legal assistants, legal secretaries and legal virtual assistants who work from home, hybrid or while travelling for firms in England and Wales.",
  "entities": [
    "confidentiality",
    "legal professional privilege",
    "UK GDPR",
    "personal data breach",
    "Information Commissioner's Office",
    "Solicitors Regulation Authority",
    "National Cyber Security Centre"
  ],
  "products": [
    "certification",
    "free-lesson"
  ],
  "modules": [
    "m18",
    "m04",
    "m19"
  ],
  "competencies": [
    "infosec",
    "conduct",
    "judgement"
  ],
  "jurisdictions": [
    "England and Wales",
    "United Kingdom"
  ],
  "takeaways": [
    "Before every call or screen share, check who can hear you, what is behind you and which documents are open.",
    "If an approved tool is not working, tell IT and your supervisor rather than using personal email, storage or messaging apps.",
    "Agree with your household that nobody else uses your work device and that work papers stay in your workspace.",
    "Save the name and out-of-hours contact details of the person who handles breaches in your firm, so you can report without delay."
  ],
  "seoTitle": "How to keep client information confidential at home",
  "seoDescription": "How legal assistants keep client information safe at home: workspace, devices, calls, approved channels, paper, and what to do when a breach happens.",
  "sources": [
    {
      "id": "s1",
      "title": "Confidentiality of client information (guidance)",
      "publisher": "Solicitors Regulation Authority",
      "url": "https://www.sra.org.uk/solicitors/guidance/confidentiality-client-information/",
      "accessed": "2026-12-17",
      "note": "The duty to keep clients' affairs confidential and how firms should protect client information."
    },
    {
      "id": "s2",
      "title": "Working from home (data protection and security)",
      "publisher": "Information Commissioner's Office",
      "url": "https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/security/working-from-home/",
      "accessed": "2026-12-17",
      "note": "ICO guidance and checklists on security when working from home."
    },
    {
      "id": "s3",
      "title": "Personal data breaches: a guide",
      "publisher": "Information Commissioner's Office",
      "url": "https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/personal-data-breaches-a-guide/",
      "accessed": "2026-12-17",
      "note": "What counts as a personal data breach; reportable breaches must be notified to the ICO within 72 hours of the organisation becoming aware."
    },
    {
      "id": "s4",
      "title": "Home working: preparing your organisation and staff",
      "publisher": "National Cyber Security Centre",
      "url": "https://www.ncsc.gov.uk/guidance/home-working",
      "accessed": "2026-12-17",
      "note": "Device, account and removable media guidance for home working."
    },
    {
      "id": "s5",
      "title": "Legal professional privilege (practice note)",
      "publisher": "The Law Society",
      "url": "https://www.lawsociety.org.uk/topics/client-care/legal-professional-privilege",
      "accessed": "2026-12-17",
      "note": "Background on privilege and why privileged material needs protection."
    },
    {
      "id": "s6",
      "title": "SRA Code of Conduct for Solicitors, RELs and RFLs",
      "publisher": "Solicitors Regulation Authority",
      "url": "https://www.sra.org.uk/solicitors/standards-regulations/code-conduct-solicitors/",
      "accessed": "2026-12-17",
      "note": "Paragraph 6.3: keeping the affairs of current and former clients confidential."
    }
  ],
  "exercises": [
    {
      "id": "remote-misdirected-email",
      "title": "The email went to the wrong person",
      "spec": {
        "kind": "choice",
        "prompt": "It is 5.40pm and you are working from home. You realise that a draft witness statement you emailed ten minutes ago went to a client with a similar name on another matter, not the client it was meant for. What do you do first?",
        "options": [
          {
            "id": "recall",
            "text": "Try to recall the message and, if that seems to work, carry on without mentioning it"
          },
          {
            "id": "email-recipient",
            "text": "Email the wrong recipient asking them to delete it, then tell your supervisor in the morning"
          },
          {
            "id": "report",
            "text": "Report it straight away to the person named in the firm's breach procedure and to your supervising solicitor, with the details, and do as they say"
          },
          {
            "id": "wait",
            "text": "Wait and see whether the recipient replies before deciding whether it is serious"
          }
        ],
        "answer": "report",
        "feedback": {
          "recall": "Recall is unreliable at best, and keeping quiet takes the decision away from the people whose job it is to make it.",
          "email-recipient": "Contacting the recipient may well be part of the response, but the firm should decide how. Waiting until the morning burns time the firm may need.",
          "report": "Right. The firm has to assess the incident quickly, including whether it must be reported to the ICO within 72 hours of becoming aware and what to tell the clients.",
          "wait": "Waiting holds up the firm's assessment. Whether a breach is serious is for the firm to judge, and fast."
        },
        "explanation": "Report first, accurately and at once. A misdirected email containing client information is a likely personal data breach and a breach of confidentiality. Containment, notification and what to say to both clients are the firm's decisions."
      }
    },
    {
      "id": "remote-end-of-day-review",
      "title": "Spot the problems in an end-of-day note",
      "spec": {
        "kind": "doc-review",
        "prompt": "A remote legal assistant wrote this note about their day. Select the lines that describe a confidentiality problem.",
        "document": {
          "title": "End-of-day note (illustrative)",
          "meta": "Remote legal assistant, family team",
          "lines": [
            {
              "id": "l1",
              "text": "Logged in through the firm's remote desktop with multi-factor authentication."
            },
            {
              "id": "l2",
              "text": "Took the 2pm client call in the garden so my partner could watch TV inside."
            },
            {
              "id": "l3",
              "text": "Saved a copy of the financial disclosure to my personal cloud drive to read on my tablet."
            },
            {
              "id": "l4",
              "text": "Filed all emails to the correct matters in the document management system."
            },
            {
              "id": "l5",
              "text": "Printed the draft consent order and put the old copy in the household recycling."
            },
            {
              "id": "l6",
              "text": "Locked my screen whenever I left the desk."
            },
            {
              "id": "l7",
              "text": "Sent the solicitor a quick summary of the case on my personal messaging app as Teams was slow."
            },
            {
              "id": "l8",
              "text": "Logged out and shut the laptop away in the lockable drawer."
            }
          ]
        },
        "issues": [
          "l2",
          "l3",
          "l5",
          "l7"
        ],
        "notes": {
          "l2": "A client call in the garden can be heard by neighbours and anyone walking past. Take it somewhere private.",
          "l3": "Personal cloud storage puts client data outside the firm's control.",
          "l5": "Confidential paper has to be disposed of securely, as the firm's policy requires. The household recycling does not qualify.",
          "l7": "Consumer messaging apps sit outside the firm's systems and records. Use the approved channels."
        },
        "explanation": "Every problem here is an ordinary choice made for convenience. The good habits in the note (firm systems, filing, locking the screen, secure storage) are the ones to keep."
      }
    }
  ],
  "related": [
    "how-to-become-a-legal-virtual-assistant",
    "building-a-remote-legal-workspace",
    "supporting-uk-law-firms-from-overseas",
    "client-confidentiality-in-legal-practice",
    "cybersecurity-for-legal-support-professionals"
  ],
  "brief": {
    "title": "Managing confidential information when you work remotely",
    "slug": "managing-confidential-information-remotely",
    "primaryIntent": "informational",
    "primaryTopic": "Practical confidentiality controls for remote legal support work",
    "primaryQuery": "confidentiality working from home law firm",
    "relatedQueries": [
      "managing confidential information remotely",
      "client confidentiality working from home",
      "data breach working from home what to do"
    ],
    "supportingQuestions": [
      "What are the main confidentiality risks when working from home?",
      "Can I use my own devices or apps?",
      "How do I handle calls and video meetings safely?",
      "How should I print and dispose of documents at home?",
      "What do I do if I make a mistake?"
    ],
    "entities": [
      "confidentiality",
      "privilege",
      "UK GDPR",
      "personal data breach",
      "ICO",
      "SRA",
      "NCSC"
    ],
    "terminology": [
      "personal data breach",
      "approved systems",
      "secure disposal",
      "privilege"
    ],
    "audience": "Remote and hybrid legal support staff in England and Wales.",
    "knowledgeLevel": "Beginner to intermediate",
    "angle": "Behaviour-first: the everyday habits and the first-minutes response that keep client information safe outside the office.",
    "coverage": [
      "workspace privacy",
      "devices and accounts",
      "approved channels",
      "calls and video meetings",
      "printing and disposal",
      "household and visitors",
      "incident response"
    ],
    "exclusions": [
      "the legal basis of confidentiality in depth (client-confidentiality-in-legal-practice)",
      "cyber threats such as phishing in depth (cybersecurity-for-legal-support-professionals)",
      "furniture and equipment (building-a-remote-legal-workspace)",
      "international transfers (supporting-uk-law-firms-from-overseas)"
    ],
    "cornerstone": "/insights/how-to-become-a-legal-virtual-assistant",
    "supportingArticles": [
      "client-confidentiality-in-legal-practice",
      "cybersecurity-for-legal-support-professionals",
      "building-a-remote-legal-workspace"
    ],
    "commercialPages": [
      "/qualification",
      "/first-day"
    ],
    "modules": [
      "m18",
      "m04",
      "m19"
    ],
    "outboundLinks": [
      {
        "url": "/insights/how-to-become-a-legal-virtual-assistant",
        "why": "Cluster cornerstone"
      },
      {
        "url": "/insights/client-confidentiality-in-legal-practice",
        "why": "The underlying duty"
      },
      {
        "url": "/insights/cybersecurity-for-legal-support-professionals",
        "why": "Cyber threats"
      },
      {
        "url": "/insights/building-a-remote-legal-workspace",
        "why": "Physical set-up"
      }
    ],
    "inboundOpportunities": [
      {
        "url": "/insights/client-confidentiality-in-legal-practice",
        "anchor": "confidentiality when working remotely",
        "why": "Remote application of the duty"
      },
      {
        "url": "/insights/digital-collaboration-in-legal-practice",
        "anchor": "keeping client information confidential at home",
        "why": "Collaboration tools context"
      }
    ],
    "overlapNotes": "The confidentiality article owns the duty itself; the cybersecurity article owns threats. This article owns remote behaviour and the incident response from a home setting."
  },
  "factCheck": [
    "Confirm that the SRA Code of Conduct for Solicitors paragraph 6.3 is the confidentiality provision referred to.",
    "Confirm the ICO's statement that reportable personal data breaches must be notified within 72 hours of the controller becoming aware (https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/personal-data-breaches-a-guide/), and that wording reflects any changes made by the Data (Use and Access) Act 2025.",
    "Confirm the current NCSC home working guidance URL and content."
  ]
}
---
## How does confidentiality change when working from home for a law firm?

The duty does not change. Confidentiality when working from home for a law firm is exactly as strict as it is in the office. Paragraph 6.3 of the SRA Code of Conduct for Solicitors requires solicitors to keep the affairs of current and former clients confidential, and firms extend that duty to everyone who works for them. Much client material is also covered by legal professional privilege, and nearly all of it contains personal data protected by the UK GDPR. For the duties themselves, read our guide to [the duty of confidentiality in legal practice](/insights/client-confidentiality-in-legal-practice).

What changes is the environment. An office protects client information in ways people rarely notice: secure entry, a locked confidential waste bin, managed printers, an IT team on site, and colleagues who will tell you that you have left a file open in a meeting room. At home, you provide those protections yourself. This guide covers the most important habits and what to do first when something goes wrong. It is part of our series on remote legal work, which begins with [the route into legal virtual assistance](/insights/how-to-become-a-legal-virtual-assistant).

## Which risks do you control at home?

| Area | The risk | The habit |
|---|---|---|
| Where you work | Being overheard or overlooked by the household, visitors, neighbours or the public | Somewhere private for calls; the screen turned away from windows and doors; no client work in cafés or on trains unless the firm allows it and you can keep it private |
| Devices and accounts | Client data on shared or unmanaged kit; weak passwords; no multi-factor authentication | A firm-managed device or a dedicated, secured account; multi-factor authentication; screen lock; updates installed; nobody else touches it |
| Sharing and storing | Client information escaping through personal email, personal cloud storage, USB sticks or messaging apps | The firm's approved systems only; nothing forwarded to personal accounts; no local copies unless the firm's policy permits |
| Paper and disposal | Printouts lost, read by someone else, or put out with the recycling | Print only when you must; store it securely; dispose of it as the firm says, for example cross-cut shredding or taking it back to the office |

The ICO's guidance on [working from home](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/security/working-from-home/) includes checklists covering many of these points, and the National Cyber Security Centre's [advice on home working](https://www.ncsc.gov.uk/guidance/home-working) deals with devices, accounts and removable media. For the physical set-up, see our guide to [setting up a remote legal workspace](/insights/building-a-remote-legal-workspace).

## How do you keep calls and video meetings confidential?

Calls and video meetings are the most common source of remote confidentiality breaches, because the person speaking rarely notices the disclosure.

### Before the call

- Check who else is at home and whether they can hear you, and close the door. Headphones stop the other party being overheard, but your side of the conversation can still be heard.
- Use a plain or blurred background. Wall planners, whiteboards and papers on a shelf can be readable on a video call.
- Close any documents and messages you do not intend to share, and switch off notifications before you share your screen.
- Make sure you have the right meeting link and know who is expected to attend.

### During the call

- If someone joins unexpectedly, confirm who they are before the matter is discussed.
- Do not record unless the firm's policy allows it and everyone has been told.
- If someone comes into the room, stop talking.

### Smart speakers and voice assistants

Many homes have a device that listens for its wake word. Follow your firm's policy. If the policy does not address it, the cautious course is to keep those devices out of the room where you take client calls.

> [!TIP] Check before every call
> Before every call or screen share, look at what is behind you and what is on your screen. This brief check prevents the most common video-call disclosures.

## Why should you use only approved channels?

Firms choose their systems so that client information is secure, recorded on the matter file and recoverable. Working anywhere else loses all three protections. The most common examples are:

- forwarding an attachment to your personal email so you can print it or read it on another device;
- saving a document to a personal cloud drive temporarily;
- sending a quick update to a fee earner on a consumer messaging app because the firm's tool is slow;
- photographing a document on your own phone.

Each of these takes information out of the firm's control and off the audit trail. If the approved tools are not working, tell the firm's IT contact and your supervisor, then wait or use another approved route. The broader principles of working together securely are in our guide to [digital collaboration in legal practice](/insights/digital-collaboration-in-legal-practice), and threats such as phishing are covered in [our cybersecurity guide for support staff](/insights/cybersecurity-for-legal-support-professionals).

## How do you manage family, visitors and shared spaces?

You do not need to treat your household as a security risk, but you do need boundaries that everyone at home understands.

- Nobody else uses your work device, even briefly.
- Work papers stay in your workspace and are locked away when you finish work.
- Everyone at home knows that you cannot discuss your work or let them see your screen.
- If you live with someone who works for another firm, or who might have a connection to one of your matters, take particular care and raise any concern with your supervisor.

In a co-working space the same principles apply, with more people around: use a privacy screen, take no calls in open areas and leave nothing on the desk.

{{exercise:remote-end-of-day-review}}

## What should you do when something goes wrong?

Mistakes happen in every firm. A mistake usually becomes a serious incident because of delay or concealment.

A personal data breach is broader than many people assume. The ICO's guide to [personal data breaches](https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/personal-data-breaches-a-guide/) explains that it covers accidental as well as deliberate incidents, including sending personal data to the wrong recipient and losing a device. Where a breach must be reported to the ICO, the organisation must do so within 72 hours of becoming aware of it. The firm makes that decision, but it can only act once you have told it.

```process
Stop and contain what you safely can | For example, don't forward the message any further, and disconnect a device you think has been compromised. Don't delete evidence.
Report immediately | To the person named in your firm's procedure and your supervising solicitor, by the fastest approved route. Not tomorrow morning.
Give the facts | What happened, when, what information was involved, who received it or could get at it, and what you have done so far.
Follow instructions | The firm decides whether to contact the recipient, tell the clients, report to the ICO or do anything else.
Record and learn | Write it up for the file if asked, and agree any change to how you work.
```

{{exercise:remote-misdirected-email}}

> [!KEY] Reporting is part of the job
> Firms are far more concerned about an incident they hear about late than one reported straight away. Prompt, accurate reporting is evidence of professionalism.

## A weekly self-check

At the start of each week, ask yourself:

1. Is my device up to date, locked when I leave it, and used by nobody else?
2. Is any client information held anywhere other than the firm's systems?
3. Is there paper that needs to go back to the office or be securely destroyed?
4. Do I know exactly who to contact, and how, if something goes wrong out of hours?

If you are unsure of any answer, resolve it now rather than during an incident.

## Where are these habits taught?

Confidentiality and information security are taught in depth in Modules 4 and 18 of the [ALA Certified Legal Assistant curriculum](/curriculum), including how to recognise and escalate a breach. To try the Academy's scenario-based approach first, the free lesson [Your First Day at a Law Firm](/first-day) includes confidentiality decisions of this kind.

{{cta:free-lesson}}
