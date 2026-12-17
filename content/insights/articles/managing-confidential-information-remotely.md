---
{
  "slug": "managing-confidential-information-remotely",
  "title": "Managing confidential information when you work remotely",
  "dek": "Away from the office, the controls that usually protect client information (a locked building, a supervised printer, colleagues who notice) are missing. These are the habits that replace them, and what to do in the first minutes after something goes wrong.",
  "format": "practical-guide",
  "category": "remote-working",
  "tags": ["remote-working", "confidentiality", "data-protection", "cybersecurity"],
  "series": "working-remotely-in-legal-support",
  "status": "fact-check",
  "cluster": "remote-legal-support",
  "isCornerstone": false,
  "cornerstone": "how-to-become-a-legal-virtual-assistant",
  "primaryIntent": "informational",
  "primaryQuery": "confidentiality working from home law firm",
  "primaryTopic": "Practical confidentiality controls for remote legal support work",
  "relatedQueries": ["managing confidential information remotely", "remote working confidentiality legal assistant", "client confidentiality working from home", "data breach working from home what to do", "video calls confidentiality legal"],
  "audience": "Legal assistants, legal secretaries and legal virtual assistants who work from home, hybrid or while travelling for firms in England and Wales.",
  "entities": ["confidentiality", "legal professional privilege", "UK GDPR", "personal data breach", "Information Commissioner's Office", "Solicitors Regulation Authority", "National Cyber Security Centre"],
  "products": ["certification", "free-lesson"],
  "modules": ["m18", "m04", "m19"],
  "competencies": ["infosec", "conduct", "judgement"],
  "jurisdictions": ["England and Wales", "United Kingdom"],
  "takeaways": [
    "Remote confidentiality depends on four things you control: where you work, the devices and accounts you use, how you share and dispose of information, and how quickly you report problems.",
    "Use only the firm's approved systems. Personal email, personal cloud storage and consumer messaging apps are a common route for client information to leave the firm's control.",
    "Treat calls and video meetings as conversations that can be overheard or recorded. Check who can hear you and what is on screen before you start.",
    "If something goes wrong, report it to the person named in your firm's procedure immediately. The firm, not you, decides whether it must be reported to the ICO, and the clock may already be running.",
    "Most remote confidentiality failures are ordinary: a misaddressed email, a shared screen, a printout in a home recycling bin. Habits prevent them better than technology alone."
  ],
  "seoTitle": "Managing Confidential Information Remotely: Legal Support Guide",
  "seoDescription": "Practical controls for legal assistants working from home: workspace, devices, calls, sharing, printing and disposal, and what to do when a breach happens.",
  "sources": [
    { "id": "s1", "title": "Confidentiality of client information (guidance)", "publisher": "Solicitors Regulation Authority", "url": "https://www.sra.org.uk/solicitors/guidance/confidentiality-client-information/", "accessed": "2026-12-17", "note": "The duty to keep clients' affairs confidential and how firms should protect client information." },
    { "id": "s2", "title": "Working from home (data protection and security)", "publisher": "Information Commissioner's Office", "url": "https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/security/working-from-home/", "accessed": "2026-12-17", "note": "ICO guidance and checklists on security when working from home." },
    { "id": "s3", "title": "Personal data breaches: a guide", "publisher": "Information Commissioner's Office", "url": "https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/personal-data-breaches-a-guide/", "accessed": "2026-12-17", "note": "What counts as a personal data breach; reportable breaches must be notified to the ICO within 72 hours of the organisation becoming aware." },
    { "id": "s4", "title": "Home working: preparing your organisation and staff", "publisher": "National Cyber Security Centre", "url": "https://www.ncsc.gov.uk/guidance/home-working", "accessed": "2026-12-17", "note": "Device, account and removable media guidance for home working." },
    { "id": "s5", "title": "Legal professional privilege (practice note)", "publisher": "The Law Society", "url": "https://www.lawsociety.org.uk/topics/client-care/legal-professional-privilege", "accessed": "2026-12-17", "note": "Background on privilege and why privileged material needs protection." },
    { "id": "s6", "title": "SRA Code of Conduct for Solicitors, RELs and RFLs", "publisher": "Solicitors Regulation Authority", "url": "https://www.sra.org.uk/solicitors/standards-regulations/code-conduct-solicitors/", "accessed": "2026-12-17", "note": "Paragraph 6.3: keeping the affairs of current and former clients confidential." }
  ],
  "exercises": [
    {
      "id": "remote-misdirected-email",
      "title": "The email went to the wrong person",
      "spec": {
        "kind": "choice",
        "prompt": "Working from home at 5.40pm, you realise that a draft witness statement you emailed ten minutes ago went to a client with a similar name at another matter, not the intended client. What should you do first?",
        "options": [
          { "id": "recall", "text": "Try to recall the message and, if that seems to work, carry on without mentioning it" },
          { "id": "email-recipient", "text": "Email the wrong recipient asking them to delete it, then tell your supervisor in the morning" },
          { "id": "report", "text": "Report it straight away to the person named in the firm's breach procedure and your supervising solicitor, with the details, and follow their instructions" },
          { "id": "wait", "text": "Wait to see whether the recipient replies before deciding whether it is serious" }
        ],
        "answer": "report",
        "feedback": {
          "recall": "A recall rarely works reliably and hiding the incident takes the decision away from the people responsible for it.",
          "email-recipient": "Contacting the recipient may well be part of the response, but the firm should decide how. Waiting until the morning loses time the firm may need.",
          "report": "Right. The firm needs to assess the incident quickly, including whether it must be reported to the ICO within 72 hours of becoming aware and what to tell the clients.",
          "wait": "Waiting delays the firm's assessment. Whether a breach is serious is for the firm to judge, and quickly."
        },
        "explanation": "Report first, accurately and immediately. A misdirected email containing client information is a likely personal data breach and a breach of confidentiality. The firm decides on containment, notification and communication with both clients."
      }
    },
    {
      "id": "remote-end-of-day-review",
      "title": "Spot the problems in an end-of-day note",
      "spec": {
        "kind": "doc-review",
        "prompt": "A remote legal assistant wrote this note about their working day. Select the lines that describe a confidentiality problem.",
        "document": {
          "title": "End-of-day note (illustrative)",
          "meta": "Remote legal assistant, family team",
          "lines": [
            { "id": "l1", "text": "Logged in through the firm's remote desktop with multi-factor authentication." },
            { "id": "l2", "text": "Took the 2pm client call in the garden so my partner could watch TV inside." },
            { "id": "l3", "text": "Saved a copy of the financial disclosure to my personal cloud drive to read on my tablet." },
            { "id": "l4", "text": "Filed all emails to the correct matters in the document management system." },
            { "id": "l5", "text": "Printed the draft consent order and put the old copy in the household recycling." },
            { "id": "l6", "text": "Locked my screen whenever I left the desk." },
            { "id": "l7", "text": "Sent the solicitor a quick summary of the case on my personal messaging app as Teams was slow." },
            { "id": "l8", "text": "Logged out and shut the laptop away in the lockable drawer." }
          ]
        },
        "issues": ["l2", "l3", "l5", "l7"],
        "notes": {
          "l2": "Client calls in a garden can be overheard by neighbours and passers-by. Take them somewhere private.",
          "l3": "Personal cloud storage takes client data outside the firm's control.",
          "l5": "Confidential paper must be disposed of securely, as the firm's policy requires, not in household recycling.",
          "l7": "Consumer messaging apps are outside the firm's systems and records. Use approved channels."
        },
        "explanation": "The problems are all ordinary choices made for convenience. The good habits in the note (firm systems, filing, screen locking, secure storage) are what to keep doing."
      }
    }
  ],
  "related": ["how-to-become-a-legal-virtual-assistant", "building-a-remote-legal-workspace", "supporting-uk-law-firms-from-overseas", "client-confidentiality-in-legal-practice", "cybersecurity-for-legal-support-professionals"],
  "brief": {
    "title": "Managing confidential information when you work remotely",
    "slug": "managing-confidential-information-remotely",
    "primaryIntent": "informational",
    "primaryTopic": "Practical confidentiality controls for remote legal support work",
    "primaryQuery": "confidentiality working from home law firm",
    "relatedQueries": ["managing confidential information remotely", "client confidentiality working from home", "data breach working from home what to do"],
    "supportingQuestions": ["What are the main confidentiality risks when working from home?", "Can I use my own devices or apps?", "How do I handle calls and video meetings safely?", "How should I print and dispose of documents at home?", "What do I do if I make a mistake?"],
    "entities": ["confidentiality", "privilege", "UK GDPR", "personal data breach", "ICO", "SRA", "NCSC"],
    "terminology": ["personal data breach", "approved systems", "secure disposal", "privilege"],
    "audience": "Remote and hybrid legal support staff in England and Wales.",
    "knowledgeLevel": "Beginner to intermediate",
    "angle": "Behaviour-first: the everyday habits and the first-minutes response that keep client information safe outside the office.",
    "coverage": ["workspace privacy", "devices and accounts", "approved channels", "calls and video meetings", "printing and disposal", "household and visitors", "incident response"],
    "exclusions": ["the legal basis of confidentiality in depth (client-confidentiality-in-legal-practice)", "cyber threats such as phishing in depth (cybersecurity-for-legal-support-professionals)", "furniture and equipment (building-a-remote-legal-workspace)", "international transfers (supporting-uk-law-firms-from-overseas)"],
    "cornerstone": "/insights/how-to-become-a-legal-virtual-assistant",
    "supportingArticles": ["client-confidentiality-in-legal-practice", "cybersecurity-for-legal-support-professionals", "building-a-remote-legal-workspace"],
    "commercialPages": ["/qualification", "/first-day"],
    "modules": ["m18", "m04", "m19"],
    "outboundLinks": [
      { "url": "/insights/how-to-become-a-legal-virtual-assistant", "why": "Cluster cornerstone" },
      { "url": "/insights/client-confidentiality-in-legal-practice", "why": "The underlying duty" },
      { "url": "/insights/cybersecurity-for-legal-support-professionals", "why": "Cyber threats" },
      { "url": "/insights/building-a-remote-legal-workspace", "why": "Physical set-up" }
    ],
    "inboundOpportunities": [
      { "url": "/insights/client-confidentiality-in-legal-practice", "anchor": "confidentiality when working remotely", "why": "Remote application of the duty" },
      { "url": "/insights/digital-collaboration-in-legal-practice", "anchor": "keeping client information confidential at home", "why": "Collaboration tools context" }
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
## Why remote work changes the risk

The duty of confidentiality is the same wherever you work. Paragraph 6.3 of the SRA Code of Conduct for Solicitors requires solicitors to keep the affairs of current and former clients confidential, and firms extend that duty to everyone who works for them. Much client material is also protected by legal professional privilege, and almost all of it contains personal data protected by the UK GDPR. Our article on [client confidentiality in legal practice](/insights/client-confidentiality-in-legal-practice) explains these duties in full.

What changes at home is the environment. In an office, a lot of protection is built in: controlled entry, confidential waste bins, managed printers, IT staff, and colleagues who notice if a file is left open. At home, you are the control. This guide covers the habits that matter most, and the response that matters most when something goes wrong. It forms part of our series on remote legal work, which starts with [how to become a legal virtual assistant](/insights/how-to-become-a-legal-virtual-assistant).

## The four areas you control

| Area | The risk | The habit |
|---|---|---|
| Where you work | Being overheard or overlooked by household members, visitors, neighbours or the public | A private space for calls; screen facing away from windows and doors; no client work in cafés or on trains unless your firm permits it and you can do it privately |
| Devices and accounts | Client data on shared or unmanaged devices; weak passwords; no multi-factor authentication | Firm-managed device or a dedicated, secured account; multi-factor authentication; screen lock; updates installed; nobody else uses it |
| Sharing and storing | Client information leaving the firm's systems through personal email, personal cloud storage, USB sticks or messaging apps | Use only the firm's approved systems; never forward to personal accounts; no local copies unless the firm's policy allows them |
| Paper and disposal | Printouts lost, read by others or thrown away with household waste | Print only when necessary; store securely; dispose of it as the firm directs, for example cross-cut shredding or returning it to the office |

The ICO's guidance on [working from home](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/security/working-from-home/) includes checklists covering many of these points, and the National Cyber Security Centre's [home working guidance](https://www.ncsc.gov.uk/guidance/home-working) covers devices, accounts and removable media. The physical side of your set-up is covered in [building a remote legal workspace](/insights/building-a-remote-legal-workspace).

## Calls and video meetings

Calls are where remote confidentiality most often slips, because the risk is invisible.

### Before the call

- Check who else is in the house and whether they can hear you. Close the door. Headphones stop the other side being overheard, but your half of the conversation can still be heard.
- Use a plain or blurred background. Wall planners, whiteboards and papers on shelves can be legible on a video call.
- Close documents and messages you do not intend to share, and turn off notifications before you share your screen.
- Confirm you have the right meeting link and know who will attend.

### During the call

- Confirm the identity of anyone joining unexpectedly before discussing the matter.
- Do not record unless the firm's policy permits it and participants have been told.
- If someone walks into the room, pause.

### Smart speakers and voice assistants

Many households have devices that listen for a wake word. Follow your firm's policy. If it says nothing, the cautious approach is to keep such devices out of the room where you take client calls.

> [!TIP] The two-second check
> Before every call or screen share, look at what is behind you and what is on your screen. It takes two seconds and prevents the most common video-call disclosures.

## Approved channels only

Firms choose systems so that client information is secure, recorded on the matter file and recoverable. When work happens elsewhere, all three are lost. The most common slips are:

- forwarding an attachment to a personal email address to print it or read it on another device;
- saving a document to a personal cloud drive "just for today";
- sending a quick update to a fee earner on a consumer messaging app because the firm's tool is slow;
- photographing a document on a personal phone.

Each one takes information outside the firm's control and off the audit trail. If the approved tools are not working, tell the firm's IT contact and your supervisor, and wait or use another approved route. The wider principles of secure collaboration are covered in [digital collaboration in legal practice](/insights/digital-collaboration-in-legal-practice), and threats such as phishing in [cybersecurity for legal support professionals](/insights/cybersecurity-for-legal-support-professionals).

## Household, visitors and shared spaces

You do not need to treat your family as a threat, but you do need boundaries that everyone understands.

- Nobody else uses your work device, even briefly.
- Work papers stay in your workspace and are locked away at the end of the day.
- Household members know that you cannot discuss your work or let them see your screen.
- If you share your home with someone who works for another firm, or who might have a connection with a matter, take particular care and raise any concern with your supervisor.

If you use a co-working space, the same principles apply with more strangers: privacy screens, no calls in open areas and nothing left on the desk.

{{exercise:remote-end-of-day-review}}

## When something goes wrong

Mistakes happen in every firm. What turns a mistake into a serious incident is usually delay or concealment.

A personal data breach is wider than many people assume. The ICO's guide to [personal data breaches](https://ico.org.uk/for-organisations/report-a-breach/personal-data-breach/personal-data-breaches-a-guide/) explains that it covers accidental as well as deliberate incidents, including sending personal data to the wrong recipient and losing a device. Where a breach must be reported to the ICO, the organisation must do so within 72 hours of becoming aware of it. The firm makes that decision, but it cannot start until you tell it.

```process
Stop and contain what you safely can | For example, do not forward the message further; disconnect a device you think is compromised. Do not delete evidence.
Report immediately | To the person named in your firm's procedure and your supervising solicitor, by the quickest approved route. Do not wait until the next working day.
Give the facts | What happened, when, what information was involved, who received or could access it, and what you have already done.
Follow instructions | The firm decides whether to contact the recipient, notify clients, report to the ICO or take other steps.
Record and learn | Note what happened for the file if asked to, and agree any change in your working practice.
```

{{exercise:remote-misdirected-email}}

> [!KEY] Reporting is part of the job
> Firms worry far more about the incident they hear about late than the one reported promptly. Prompt, accurate reporting is evidence of professionalism, not a confession of failure.

## A short self-check

At the start of each week, ask yourself:

1. Is my device up to date, locked when I leave it and used only by me?
2. Is any client information stored anywhere other than the firm's systems?
3. Is there any paper that needs to be returned or securely destroyed?
4. Do I know exactly who to call, and how, if something goes wrong out of hours?

If the answer to any of these is uncertain, sort it out before the next incident tests it.

## Building the habit

Confidentiality and information security are taught in depth in Modules 4 and 18 of the [ALA Certified Legal Assistant curriculum](/curriculum), including how to recognise and escalate a breach. If you want to see the Academy's scenario-based approach first, the free lesson [Your First Day at a Law Firm](/first-day) includes confidentiality decisions of the kind covered here.

{{cta:free-lesson}}
