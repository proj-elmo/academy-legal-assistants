---
{
  "slug": "client-confidentiality-in-legal-practice",
  "title": "Client confidentiality in a law firm: the rule support staff break without noticing",
  "dek": "Client confidentiality in a law firm covers far more than most new starters assume. What the duty includes, how it differs from privilege and data protection, and the ordinary Thursday-afternoon moments when legal support staff let things slip.",
  "format": "interactive",
  "category": "professional-development",
  "tags": [
    "confidentiality",
    "data-protection",
    "professional-conduct",
    "client-care"
  ],
  "series": "professional-standards-in-practice",
  "status": "fact-check",
  "cluster": "professional-standards",
  "isCornerstone": false,
  "cornerstone": "professional-standards-in-legal-administration",
  "primaryIntent": "informational",
  "primaryQuery": "client confidentiality law firm",
  "relatedQueries": [
    "duty of confidentiality solicitors",
    "confidentiality for legal assistants",
    "confidentiality vs legal privilege",
    "breach of client confidentiality law firm",
    "can i tell anyone who my firm's clients are"
  ],
  "audience": "Legal support professionals in England and Wales, especially new starters.",
  "entities": [
    "duty of confidentiality",
    "SRA Code of Conduct for Firms",
    "paragraph 6.3",
    "legal professional privilege",
    "legal advice privilege",
    "litigation privilege",
    "UK GDPR",
    "Data Protection Act 2018",
    "Information Commissioner's Office",
    "personal data breach",
    "client consent"
  ],
  "products": [
    "free-lesson",
    "certification"
  ],
  "modules": [
    "m04",
    "m05",
    "m18"
  ],
  "competencies": [
    "conduct",
    "infosec",
    "communication"
  ],
  "jurisdictions": [
    "England and Wales"
  ],
  "takeaways": [
    "The duty covers everything about a client's affairs, starting with the fact that they are a client at all, and it outlives the matter.",
    "Disclosure needs the client's consent or a legal basis, and deciding which applies is the solicitor's call, never yours.",
    "Confidentiality, legal professional privilege and data protection overlap, but each protects information in its own way.",
    "Support staff rarely leak on purpose. The usual culprits are autocomplete, chatty relatives on the phone, the train home and social media.",
    "If you think something has gone astray, report it straight away so the firm can assess and contain it."
  ],
  "seoTitle": "Client confidentiality in a law firm: a guide for staff",
  "seoDescription": "Client confidentiality in a law firm, explained for legal support staff in England and Wales: what the duty covers, privilege and GDPR, and everyday slips.",
  "sources": [
    {
      "id": "s1",
      "title": "Confidentiality of client information",
      "publisher": "Solicitors Regulation Authority",
      "url": "https://www.sra.org.uk/solicitors/guidance/confidentiality-client-information/",
      "accessed": "2026-12-17",
      "note": "Paragraph 6.3 of both Codes: keep the affairs of current and former clients confidential unless disclosure is required or permitted by law or the client consents."
    },
    {
      "id": "s2",
      "title": "SRA Code of Conduct for Firms",
      "publisher": "Solicitors Regulation Authority",
      "url": "https://www.sra.org.uk/solicitors/standards-regulations/code-conduct-firms/",
      "accessed": "2026-12-17",
      "note": "Firm-level confidentiality duty."
    },
    {
      "id": "s3",
      "title": "Personal data breaches: a guide",
      "publisher": "Information Commissioner's Office",
      "url": "https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/",
      "accessed": "2026-12-17",
      "note": "Breach assessment and reporting to the ICO within 72 hours where required."
    }
  ],
  "exercises": [
    {
      "id": "ccl-spot-disclosure",
      "title": "Spot the confidentiality slips",
      "spec": {
        "kind": "doc-review",
        "prompt": "Here is a legal assistant's account of an ordinary afternoon. Select every line that describes a breach or a serious confidentiality risk.",
        "document": {
          "title": "Afternoon notes",
          "meta": "Private client team, Thursday",
          "lines": [
            {
              "id": "l1",
              "text": "Took a call from a man who said he was Mr Patel's son and told him the will appointment had moved to Monday."
            },
            {
              "id": "l2",
              "text": "Saved the signed lasting power of attorney to the right matter folder."
            },
            {
              "id": "l3",
              "text": "Talked through the Ahmed estate with a colleague on the train home, leaving out surnames."
            },
            {
              "id": "l4",
              "text": "Locked my screen before walking to the printer."
            },
            {
              "id": "l5",
              "text": "Posted a photo of my desk on social media; the matter list was on the monitor behind the coffee."
            },
            {
              "id": "l6",
              "text": "Checked the recipient's address twice before sending a draft will to the client."
            }
          ]
        },
        "issues": [
          "l1",
          "l3",
          "l5"
        ],
        "notes": {
          "l1": "A son is a third party. Without the client's authority you confirm nothing, and that includes the existence of an appointment.",
          "l3": "Matters stay out of public places. Plenty of details besides a surname will identify a client to the person in the next seat.",
          "l5": "Desk photos give away client names and matters with depressing regularity. Check the background, or simply do not post the workplace.",
          "l2": "Good practice.",
          "l4": "Good practice.",
          "l6": "Good practice: the misdirected email is one of the most common breaches there is."
        },
        "explanation": "Most breaches are accidental and entirely ordinary. The defence is habit: verify callers, keep work talk in the office, check recipients and think twice before posting anything."
      }
    },
    {
      "id": "ccl-caller-response",
      "title": "The very plausible caller",
      "spec": {
        "kind": "choice",
        "prompt": "A caller says she is from a client's bank and needs to confirm the completion date for a mortgage. She has the client's name and address exactly right. What do you do?",
        "options": [
          {
            "id": "a",
            "text": "Confirm the date, since she obviously knows the client"
          },
          {
            "id": "b",
            "text": "Take her details, say you will pass the message to the fee earner, and leave the fee earner to decide how to respond using the firm's verified contact details for the lender"
          },
          {
            "id": "c",
            "text": "Tell her you cannot say anything and put the phone down"
          },
          {
            "id": "d",
            "text": "Email her the completion statement so she has the full picture"
          }
        ],
        "answer": "b",
        "feedback": {
          "a": "Knowing a client's details proves neither who she is nor that she is entitled to anything. Impersonation is a well-known fraud technique.",
          "b": "Correct. Polite, non-committal, passed to the fee earner, and any reply goes through verified channels.",
          "c": "The instinct to say nothing is right, but the call deserves courtesy and a message passed on. It may be perfectly genuine.",
          "d": "Sending documents to someone you have not verified is a serious breach risk and a gift to fraudsters."
        },
        "explanation": "Knowing things about a client is not the same as having authority. Third-party requests go to the fee earner, who can verify the caller and decide what may be shared."
      }
    }
  ],
  "related": [
    "professional-standards-in-legal-administration",
    "managing-confidential-information-remotely",
    "cybersecurity-for-legal-support-professionals",
    "developing-professional-judgement",
    "legal-correspondence-and-professional-communication"
  ],
  "brief": {
    "title": "Client confidentiality in legal practice",
    "slug": "client-confidentiality-in-legal-practice",
    "primaryIntent": "informational",
    "primaryTopic": "The duty of confidentiality for legal support staff",
    "primaryQuery": "client confidentiality law firm",
    "relatedQueries": [
      "duty of confidentiality solicitors",
      "confidentiality vs legal privilege"
    ],
    "supportingQuestions": [
      "What does confidentiality cover?",
      "When can information be disclosed?",
      "How is it different from privilege and GDPR?",
      "What are the common risks?",
      "What do I do after a slip?"
    ],
    "entities": [
      "SRA Code paragraph 6.3",
      "legal professional privilege",
      "UK GDPR",
      "ICO"
    ],
    "terminology": [
      "confidentiality",
      "privilege",
      "consent",
      "personal data breach"
    ],
    "audience": "Legal support staff.",
    "knowledgeLevel": "Beginner",
    "angle": "Practical, scenario-led explanation of the duty and the everyday ways support staff breach it by accident.",
    "coverage": [
      "scope of the duty",
      "exceptions",
      "privilege and data protection compared",
      "everyday risks",
      "habits",
      "after a breach"
    ],
    "exclusions": [
      "remote working controls (managing-confidential-information-remotely)",
      "cyber threats (cybersecurity-for-legal-support-professionals)",
      "full regulatory framework (professional-standards-in-legal-administration)"
    ],
    "cornerstone": "/insights/professional-standards-in-legal-administration",
    "supportingArticles": [
      "managing-confidential-information-remotely",
      "cybersecurity-for-legal-support-professionals",
      "developing-professional-judgement"
    ],
    "commercialPages": [
      "/first-day",
      "/qualification"
    ],
    "modules": [
      "m04",
      "m05",
      "m18"
    ],
    "outboundLinks": [
      {
        "url": "/insights/professional-standards-in-legal-administration",
        "anchor": "professional standards that apply to support staff"
      },
      {
        "url": "/insights/managing-confidential-information-remotely",
        "anchor": "confidentiality when working remotely"
      },
      {
        "url": "/insights/cybersecurity-for-legal-support-professionals",
        "anchor": "cyber threats facing law firm staff"
      }
    ],
    "inboundOpportunities": [
      {
        "url": "/insights/professional-standards-in-legal-administration",
        "anchor": "client confidentiality"
      },
      {
        "url": "/insights/managing-confidential-information-remotely",
        "anchor": "the duty of confidentiality"
      },
      {
        "url": "/insights/legal-assistant-interview-questions",
        "anchor": "how confidentiality works in a law firm"
      }
    ],
    "overlapNotes": "Owns the duty and everyday disclosure risks; remote controls and cyber threats sit with sibling articles in other clusters."
  },
  "factCheck": [
    "Confirm SRA paragraph 6.3 wording on the confidentiality guidance page (URL confirmed via search, not fetched).",
    "The summary of legal professional privilege (legal advice privilege and litigation privilege) is a general description; an editor with legal expertise should confirm it is accurate and appropriately cautious.",
    "Confirm ICO breach reporting description."
  ]
}
---
## Client confidentiality in a law firm starts before you open a file

Picture the reception desk on a Monday morning. Someone rings to ask whether Mrs Hughes is "one of yours". The honest-sounding answer is the wrong one. Client confidentiality in a law firm begins with the fact that a person is a client at all, and every legal support professional is tested on it daily, usually by somebody perfectly pleasant.

Clients hand over their money worries, their health, their families, their businesses and their fights, on the footing that none of it travels. A firm that leaks cannot trade for long.

What follows is the working version of the duty for support staff in England and Wales. For the full regulatory picture, see our wider guide to [the professional standards that apply to legal administration](/insights/professional-standards-in-legal-administration).

## What the duty of confidentiality actually covers

The SRA's codes require solicitors and firms to keep the affairs of current and former clients confidential unless disclosure is required or permitted by law, or the client consents. The SRA's guidance is clear that this bites on firms as a whole, which means it bites on everyone in the building, support staff included.

"The affairs of clients" is a generous phrase. In practice it takes in:

- **the fact that someone is a client** in the first place;
- what kind of matter they have;
- what they have told the firm and the documents they have handed over;
- dates, appointments and how things are progressing;
- money, and personal details about them and anyone else involved.

None of this expires when the file closes. The client whose conveyance completed five years ago is owed exactly the same discretion today.

> [!KEY] Assume everything is confidential
> The working rule that keeps support staff out of trouble: treat everything about a client, including whether they are one, as confidential unless the responsible solicitor tells you otherwise.

## When disclosure is allowed, and whose call it is

Information can go out where the client consents or where the law requires or permits it. Think of the client asking you to send papers to their accountant, or a court order, or certain statutory reporting duties.

Deciding whether one of those exceptions applies belongs to the solicitor running the matter. Your part is smaller and more important than it sounds: spot the request, say nothing yourself, and pass it up quickly.

## Confidentiality, privilege and data protection compared

Three ideas sit on top of each other here, and new starters mix them up with great regularity.

| | Duty of confidentiality | Legal professional privilege | Data protection |
| --- | --- | --- | --- |
| What it protects | All information about a client's affairs | Certain communications, such as those for the purpose of legal advice or litigation, from being disclosed to others, including courts | Personal data about living individuals |
| Source | Professional conduct rules and the law | The law | UK GDPR and the Data Protection Act 2018 |
| Who it is about | Clients, current and former | The client, whose privilege it is | Anyone whose personal data is processed: clients, opponents, witnesses, staff |
| Key point for support staff | Never disclose without authority | Do not do anything that might waive it, such as forwarding privileged advice to third parties | Handle personal data securely and only for proper purposes |

The practical upshot is unwelcome. One careless email can breach confidentiality, put privilege at risk and count as a personal data breach in a single click.

## Breach of client confidentiality: how it usually happens

Hardly anybody leaks on purpose. The damage is done on busy, unremarkable days by people who were trying to be helpful.

```process
Misdirected email | Autocomplete offers the wrong Sarah, or the right email goes out with the wrong attachment.
Callers who are not the client | Relatives, friends, employers, journalists and impersonators who know just enough to sound convincing.
Conversations in public | Work talk on trains, in cafés and in lifts, where the details identify a client even without a name.
Screens and paper | Unlocked screens, papers forgotten on the printer, files taken home and left on the kitchen table.
Social media | Photos of desks and monitors, or a coy post about "a fascinating case today".
Over-sharing with colleagues | Chatting about matters with people who have no need to know, or who sit on the other side of an information barrier.
```

### Telephone callers

The phone is where most people get caught. A husband, mother or grown-up son is a third party, and without the client's authority you confirm nothing, including that the person is a client. Be warm about it: "I'm sorry, I can't discuss anyone's affairs, but if you leave your details I'll make sure the message is passed on." Then pass it to the fee earner. A caller who knows the client's date of birth has done some homework, nothing more. Impersonation is a known fraud technique.

### Email

Before you press send, check three things: who it is going to, what is attached and what is lurking further down the thread. Autocomplete, reply-all and forwarding a forty-message chain with someone else's settlement figures at the bottom are the classic traps. Our guide to [writing professional legal correspondence](/insights/legal-correspondence-and-professional-communication) has a fuller set of pre-send checks.

{{exercise:ccl-spot-disclosure}}

## Habits that keep you out of the incident log

- **Verify before you disclose:** who is asking, and has the solicitor said yes?
- **Need to know:** inside the firm, share only with people who need it for their work.
- **Clear desk, locked screen:** every time you get up, even for the kettle.
- **Work talk stays at work.** The lift has ears.
- **Pause before sending:** recipient, attachment, thread.
- **Think before you post:** no workspace photos, no hints about matters.

None of this changes when you leave the office. If you work from home or elsewhere, read up on [keeping client information confidential when working remotely](/insights/managing-confidential-information-remotely), and our piece on [the cyber threats aimed at law firm staff](/insights/cybersecurity-for-legal-support-professionals) covers the phishing and payment fraud that targets people in your seat.

{{exercise:ccl-caller-response}}

## If you think information has got out

Tell your supervisor, or whoever your firm's procedure names, straight away, even if you suspect it is nothing. The firm may need to contain the disclosure, work out whether it is a personal data breach, and decide whether the client, the ICO or the SRA must be told. The ICO's guidance says notifiable personal data breaches must be reported without undue delay and, where feasible, within 72 hours of the organisation becoming aware, which is why the internal report cannot wait until after lunch.

Do not sit on it and do not try to fix it quietly. Owning up promptly is what professionals do, and a cover-up is treated far more seriously than the original slip. Our guide to [building sound professional judgement](/insights/developing-professional-judgement) talks through how to handle moments like this without panicking.

## Confidentiality inside the firm

The duty does not stop at the front door. Colleagues should see client information only where their work needs it. Some firms run information barriers, often called ethical walls, to keep teams apart where the firm acts for clients whose interests might conflict, or where a team holds especially sensitive material. If you are told a wall is up, treat it as solid: no chat about the matter, no browsing its files, nothing passed across. And if you stumble on something you should not have seen, tell your supervisor.

## Frequently asked questions

```qa
Q: Can I tell my family which clients my firm acts for?
A: You can tell people where you work. You cannot tell them who the firm's clients are or anything about their matters. Famous clients are owed confidentiality too, perhaps more than most.
Q: What if a client says it is fine to talk to their relative?
A: Tell the solicitor. The firm needs to confirm the client's instructions about who may be told what, and note them on the file. Until that happens, say nothing.
Q: Does confidentiality apply to information that is already public?
A: Tread carefully. Even where some of it is public, confirming it, adding to it or linking it to the firm can still be a breach. Leave that judgement to the solicitor.
Q: Is every personal data breach reported to the ICO?
A: No. The firm assesses whether the breach is likely to result in a risk to people's rights and freedoms, and if so it must be reported. That assessment can only happen if every suspected breach is reported internally at once.
```

## Practise before it is real

Saying no politely is easier once you have rehearsed it. The Academy's [free first-day lesson](/first-day) includes a branching phone call where you decide what can and cannot be said, and confidentiality runs right through the professional conduct module of the [ALA Certified Legal Assistant qualification](/qualification).

This article is professional education, not legal advice. It describes England and Wales.
