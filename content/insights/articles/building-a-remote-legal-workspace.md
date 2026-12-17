---
{
  "slug": "building-a-remote-legal-workspace",
  "title": "Building a professional remote legal workspace",
  "dek": "A remote legal workspace has to do three jobs: keep client information private, keep you working reliably, and keep you comfortable through long days of screen work. How to plan the space, the equipment and the routines.",
  "format": "practical-guide",
  "category": "remote-working",
  "tags": ["remote-working", "legal-virtual-assistants", "cybersecurity", "confidentiality"],
  "series": "working-remotely-in-legal-support",
  "status": "fact-check",
  "cluster": "remote-legal-support",
  "isCornerstone": false,
  "cornerstone": "how-to-become-a-legal-virtual-assistant",
  "primaryIntent": "informational",
  "primaryQuery": "remote legal assistant home office setup",
  "primaryTopic": "Physical and technical set-up of a remote workspace for legal support",
  "relatedQueries": ["remote legal workspace", "home office for legal work", "legal virtual assistant equipment", "working from home law firm setup", "display screen equipment home working"],
  "audience": "Legal assistants and legal virtual assistants setting up, or improving, a home or remote workspace for law firm work in England and Wales.",
  "entities": ["home office", "display screen equipment", "Health and Safety Executive", "multi-factor authentication", "secure disposal", "National Cyber Security Centre", "Information Commissioner's Office"],
  "products": ["certification", "directory"],
  "modules": ["m19", "m18", "m17"],
  "competencies": ["organisation", "infosec", "technology"],
  "jurisdictions": ["England and Wales", "United Kingdom"],
  "takeaways": [
    "Choose the space for privacy first: somewhere you can close a door, take calls without being overheard and keep your screen out of sight of others.",
    "Plan for failure. A backup internet connection, a charged device and a known route to the firm's IT support will matter more than an expensive chair on the day the broadband drops.",
    "If you are employed and work from home long term, your employer has health and safety duties for your display screen work. If you are freelance, assessing your own set-up is your responsibility.",
    "Keep paper to a minimum and plan for its whole life: where it is stored, who can see it and how it is destroyed or returned.",
    "Use firm-managed equipment where it is provided. If you use your own, keep work separate, secured and used only by you, in line with the firm's requirements."
  ],
  "seoTitle": "Building a Remote Legal Workspace: Home Office Set-up Guide",
  "seoDescription": "How legal assistants can set up a private, reliable and comfortable remote workspace: space, equipment, connectivity, paper, devices and display screen work.",
  "sources": [
    { "id": "s1", "title": "Working with display screen equipment at home", "publisher": "Health and Safety Executive", "url": "https://www.hse.gov.uk/msd/dse/home-working.htm", "accessed": "2026-12-17", "note": "When the DSE Regulations apply to home workers and what employers should do." },
    { "id": "s2", "title": "Home working: preparing your organisation and staff", "publisher": "National Cyber Security Centre", "url": "https://www.ncsc.gov.uk/guidance/home-working", "accessed": "2026-12-17", "note": "Devices, accounts, VPNs and removable media for home working." },
    { "id": "s3", "title": "Working from home (data protection and security)", "publisher": "Information Commissioner's Office", "url": "https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/security/working-from-home/", "accessed": "2026-12-17", "note": "Data protection and security checklists for home working." },
    { "id": "s4", "title": "Turn on 2-step verification (2SV)", "publisher": "National Cyber Security Centre", "url": "https://www.ncsc.gov.uk/collection/top-tips-for-staying-secure-online/activate-2-step-verification-on-your-email", "accessed": "2026-12-17", "note": "Why to use 2-step verification on accounts." }
  ],
  "exercises": [
    {
      "id": "workspace-what-needs-fixing",
      "title": "What needs fixing in this set-up?",
      "spec": {
        "kind": "multi",
        "prompt": "A freelance legal assistant describes their new workspace. Which features need fixing before they take on client work? Choose all that apply.",
        "context": "Illustrative example.",
        "options": [
          { "id": "window", "text": "The desk faces away from the window, but the screen is visible from the street-facing window behind it" },
          { "id": "family-laptop", "text": "They will use the family laptop, which their teenager uses for homework in the evenings" },
          { "id": "lock-drawer", "text": "Paper is kept in a lockable drawer and shredded with a cross-cut shredder" },
          { "id": "no-backup", "text": "They have no backup connection, and do not know how to contact the firm's IT support" },
          { "id": "door", "text": "The room has a door that closes, and they use a headset for calls" },
          { "id": "updates", "text": "Software updates are postponed indefinitely because they interrupt work" }
        ],
        "answers": ["window", "family-laptop", "no-backup", "updates"],
        "feedback": {
          "window": "A screen visible from the street is a confidentiality risk. Reposition the screen or use a privacy filter or blinds.",
          "family-laptop": "A shared device is unsuitable for client work. Use a dedicated device or, at minimum, follow the firm's requirements for a secured, separate set-up used only by you.",
          "lock-drawer": "This is good practice, provided the firm's policy allows paper at home and the shredding standard meets its requirements.",
          "no-backup": "A plan for outages, and knowing who to contact, is part of being reliable.",
          "door": "Good practice for private calls.",
          "updates": "Postponing updates leaves known vulnerabilities open. Schedule them, but install them promptly."
        },
        "explanation": "Privacy, a dedicated and updated device, and a plan for outages are baseline requirements. The lockable storage, shredder, door and headset are exactly the kind of features to keep."
      }
    }
  ],
  "related": ["how-to-become-a-legal-virtual-assistant", "managing-confidential-information-remotely", "essential-software-for-legal-assistants", "cybersecurity-for-legal-support-professionals"],
  "brief": {
    "title": "Building a professional remote legal workspace",
    "slug": "building-a-remote-legal-workspace",
    "primaryIntent": "informational",
    "primaryTopic": "Physical and technical set-up of a remote workspace for legal support",
    "primaryQuery": "remote legal assistant home office setup",
    "relatedQueries": ["remote legal workspace", "home office for legal work", "legal virtual assistant equipment"],
    "supportingQuestions": ["Where should I set up?", "What equipment do I need?", "How do I stay reliable when the internet fails?", "What about display screen health and safety?", "How do I handle paper at home?", "Can I use my own computer?"],
    "entities": ["home office", "display screen equipment", "HSE", "multi-factor authentication", "secure disposal", "NCSC", "ICO"],
    "terminology": ["DSE assessment", "firm-managed device", "privacy filter", "cross-cut shredding"],
    "audience": "Remote legal support staff in England and Wales.",
    "knowledgeLevel": "Beginner",
    "angle": "A practical planning guide that puts privacy and reliability first and treats comfort as a professional necessity.",
    "coverage": ["choosing the space", "equipment table", "connectivity and contingency", "devices and accounts", "paper lifecycle", "display screen work and HSE guidance", "set-up checklist"],
    "exclusions": ["behavioural confidentiality controls and breach response (managing-confidential-information-remotely)", "software choice (essential-software-for-legal-assistants)", "cyber threats (cybersecurity-for-legal-support-professionals)", "product recommendations or prices"],
    "cornerstone": "/insights/how-to-become-a-legal-virtual-assistant",
    "supportingArticles": ["managing-confidential-information-remotely", "essential-software-for-legal-assistants", "cybersecurity-for-legal-support-professionals"],
    "commercialPages": ["/qualification", "/directory"],
    "modules": ["m19", "m18", "m17"],
    "outboundLinks": [
      { "url": "/insights/how-to-become-a-legal-virtual-assistant", "why": "Cluster cornerstone" },
      { "url": "/insights/managing-confidential-information-remotely", "why": "Behavioural controls" },
      { "url": "/insights/essential-software-for-legal-assistants", "why": "Software" }
    ],
    "inboundOpportunities": [
      { "url": "/insights/essential-software-for-legal-assistants", "anchor": "setting up a remote legal workspace", "why": "Hardware and space complement software" },
      { "url": "/insights/managing-confidential-information-remotely", "anchor": "the physical set-up of your workspace", "why": "Already linked" }
    ],
    "overlapNotes": "Owns the physical and technical set-up. Managing confidential information remotely owns behaviour and incident response; essential software owns applications."
  },
  "factCheck": [
    "Confirm the HSE's current statement of when the Display Screen Equipment Regulations apply to home workers and what employers must do (https://www.hse.gov.uk/msd/dse/home-working.htm).",
    "Confirm that the article's statement that freelancers are responsible for assessing their own set-up is appropriately framed; it avoids stating how the DSE Regulations apply to the self-employed."
  ]
}
---
## Three jobs for one room

A remote legal workspace has to keep client information private, keep you working reliably and keep you comfortable through long stretches of screen work. Most set-up advice focuses on the third. In legal work, the first two come first, because a firm's trust in remote support depends on them.

This guide covers the physical and technical set-up. The behaviour that goes with it (calls, sharing, disposal and what to do when something goes wrong) is covered in [managing confidential information remotely](/insights/managing-confidential-information-remotely). Both sit within our series on remote legal work, which starts with [how to become a legal virtual assistant](/insights/how-to-become-a-legal-virtual-assistant).

## Choosing the space

The best room is the one where you can work privately, not necessarily the one with the best view.

- **A door that closes.** You need to take client calls without being overheard by household members or visitors.
- **Screen out of sight.** Position the screen so it cannot be seen from doors, windows or shared areas. A privacy filter helps where layout is limited.
- **Away from shared equipment.** Avoid sharing a desk or printer with someone else's work, especially if they work for another firm.
- **Somewhere you can lock things away.** A lockable drawer or cabinet for any paper and for your device at the end of the day.
- **Reasonable quiet and light.** Background noise on calls undermines confidence, and poor lighting makes long screen days harder.

If you have no separate room, a corner of a room can work with careful screen positioning, a headset and firm rules about calls. A kitchen table shared with the household is unlikely to be suitable for regular client work.

## Equipment

You do not need expensive equipment, but you do need the right equipment, and much of it may be provided by an employer.

| Item | Why it matters | Notes |
|---|---|---|
| Work device | Client work should be on a device that is secure and used only by you | Use firm-managed equipment where provided; if freelance, a dedicated device is the cleanest approach |
| Second monitor | Legal work often means comparing documents, drafting from a precedent or checking a bundle against an index | Position both screens away from windows and doors |
| Keyboard and mouse | Laptops alone encourage poor posture over long days | Separate keyboard and mouse let you raise the screen to eye level |
| Headset with microphone | Clearer calls, and the other side of the conversation is not broadcast to the room | Your own voice still carries, so privacy still matters |
| Adjustable chair and suitable desk | Comfortable, sustainable posture for long screen work | See the display screen section below |
| Lockable storage | Paper and devices secured when you are not working | Check whether your firm allows paper at home at all |
| Shredder (if paper is allowed) | Secure destruction of confidential paper | Follow the firm's standard; many specify cross-cut, or require return to the office |
| Backup connection | Keeps you working during a broadband outage | A mobile hotspot is a common option; check that it meets the firm's security requirements |

> [!TIP] Ask before you buy
> If you are employed, ask what the firm provides before buying anything. If you are freelance, ask each firm about its requirements (for example, operating system versions, encryption or approved remote access) before you invest.

## Connectivity and contingency

Reliability is part of professional credibility. Plan for the predictable failures.

- **Broadband outage.** Have a backup connection and know how long your device battery lasts.
- **Power cut.** Keep your laptop charged; know which work you could continue offline, if the firm allows it, and which you could not.
- **Device failure.** Know how to contact the firm's IT support, and keep work in the firm's systems so that nothing is lost if your device fails.
- **Illness or emergency.** Make sure your supervisor could see the status of your work from the firm's systems without you. The handover habits in [working with remote legal teams across time zones](/insights/working-with-remote-legal-teams-across-time-zones) help here.

Write your contingency plan down, with phone numbers, and keep a copy somewhere you can reach without your work device.

## Devices and accounts

The National Cyber Security Centre's [home working guidance](https://www.ncsc.gov.uk/guidance/home-working) and the ICO's [working from home guidance](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/security/working-from-home/) set out the essentials. In practice:

- **Firm-managed where possible.** A device managed by the firm's IT team will have encryption, updates and security software set up for you.
- **Separate and personal.** If you use your own device, keep work separate, in line with the firm's requirements, and do not let anyone else use it.
- **Multi-factor authentication.** Turn it on wherever it is available. The NCSC explains [2-step verification](https://www.ncsc.gov.uk/collection/top-tips-for-staying-secure-online/activate-2-step-verification-on-your-email) in plain terms.
- **Updates installed promptly.** Schedule them outside working hours if they disrupt you, but do not postpone them indefinitely.
- **Screen lock.** Set a short automatic lock and lock manually whenever you step away.
- **Home router.** Change any default router password and keep its software up to date.
- **No removable media** unless the firm's policy allows it and specifies how.

For the software itself, see [essential software for legal assistants](/insights/essential-software-for-legal-assistants). For threats such as phishing and payment diversion fraud, see [cybersecurity for legal support professionals](/insights/cybersecurity-for-legal-support-professionals).

## Paper: plan its whole life

The safest paper is paper that never exists. Many firms now discourage or prohibit printing at home. If you do need paper, plan for its whole life:

```process
Decide whether it is needed | Can you review the document on screen, or on two screens, instead?
Print on a printer you control | Not a shared or public printer; collect it immediately.
Keep it in your workspace | Never in shared areas; locked away when you are not working.
Track it | Know what you have at home, so you would know if something went missing.
Destroy or return it as the firm directs | Cross-cut shredding or return to the office for confidential waste. Never household recycling.
```

## Display screen work and comfort

Legal support involves long days at a screen. Comfort is not a luxury; discomfort and fatigue lead to errors.

The Health and Safety Executive explains that the Health and Safety (Display Screen Equipment) Regulations can apply to people who work at home on a long-term basis, as well as those who regularly split their time between home and the workplace. Where they apply, employers should carry out a workstation assessment and give workers information and training ([HSE: working with display screen equipment at home](https://www.hse.gov.uk/msd/dse/home-working.htm)). If you are employed, your firm should tell you how it handles this; ask if it does not.

If you are freelance, assessing and improving your own set-up is your responsibility. The HSE's guidance is a good place to start. The basics are:

- top of the screen at roughly eye level, about an arm's length away;
- forearms roughly horizontal, wrists straight, shoulders relaxed;
- feet flat on the floor or a footrest, lower back supported;
- regular short breaks or changes of activity, and looking away from the screen.

> [!NOTE] Not health advice
> This is general information. If you have discomfort or a health condition, speak to a suitably qualified professional, and to your employer if you are employed.

{{exercise:workspace-what-needs-fixing}}

## A set-up checklist

Before you start client work, check that:

1. You can take calls privately and your screen cannot be seen by others.
2. Your work device is secured, updated, protected by multi-factor authentication and used only by you.
3. You know exactly how you will access the firm's systems, and nothing will be stored outside them unless the firm agrees.
4. You know whether paper is allowed, and if it is, how it will be stored and destroyed.
5. You have a backup connection and written contact details for IT support and your supervisor.
6. Your chair, desk and screen let you work comfortably for a full day.

## Showing firms you are ready

A thoughtful set-up is part of what you offer a firm. When you discuss remote work, be ready to describe your workspace, your devices and your contingency plan specifically. The [ALA Certified Legal Assistant curriculum](/curriculum) covers remote working practice and information security in Modules 18 and 19, and certified members can list their availability in the Academy's [directory](/directory). The [qualification](/qualification) is a private professional credential; it is not regulated or externally accredited.

{{cta:certification}}
