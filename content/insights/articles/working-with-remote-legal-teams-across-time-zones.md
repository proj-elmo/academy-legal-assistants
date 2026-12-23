---
{
  "slug": "working-with-remote-legal-teams-across-time-zones",
  "title": "How to work with a remote legal team across time zones",
  "dek": "When the solicitor you support is asleep while you work, or in meetings all day in another office, working across time zones in a remote team depends on clear handovers, agreed overlap hours and deadlines nobody can misread. A practical guide for legal support staff.",
  "format": "practical-guide",
  "category": "remote-working",
  "tags": [
    "remote-working",
    "teamwork",
    "collaboration",
    "deadlines",
    "international-working"
  ],
  "series": "working-remotely-in-legal-support",
  "status": "fact-check",
  "cluster": "remote-legal-support",
  "isCornerstone": false,
  "cornerstone": "how-to-become-a-legal-virtual-assistant",
  "primaryIntent": "informational",
  "primaryQuery": "working across time zones remote team",
  "primaryTopic": "Collaboration practice in distributed legal teams, including time-zone differences",
  "relatedQueries": [
    "working with remote legal teams",
    "remote legal team communication",
    "legal assistant different time zone",
    "handover notes remote team",
    "asynchronous communication law firm",
    "uk time deadlines working abroad"
  ],
  "audience": "Legal assistants and legal virtual assistants working remotely for teams in England and Wales, whether in the same time zone with different hours or several hours apart.",
  "entities": [
    "time zone",
    "Greenwich Mean Time",
    "British Summer Time",
    "asynchronous communication",
    "handover",
    "supervision",
    "Solicitors Regulation Authority",
    "bank holidays"
  ],
  "products": [
    "certification",
    "free-lesson"
  ],
  "modules": [
    "m19",
    "m09",
    "m05"
  ],
  "competencies": [
    "organisation",
    "communication",
    "deadlines",
    "judgement"
  ],
  "jurisdictions": [
    "England and Wales"
  ],
  "takeaways": [
    "Agree your working hours in UK time, a daily overlap window and a named urgent contact and deputy before you start live work.",
    "Write every deadline with the date, the time and \"UK time\", and confirm instructions back in the same form.",
    "In the weeks around each UK clock change, recheck your overlap window, recurring meetings and standing deadlines.",
    "End each day with a handover note that puts urgent items first and says where every piece of work is saved."
  ],
  "seoTitle": "How to work across time zones in a remote legal team",
  "seoDescription": "How remote legal assistants work across time zones with a distributed team: overlap hours, handover notes, channels, UK-time deadlines and clock changes.",
  "sources": [
    {
      "id": "s1",
      "title": "Effective supervision (guidance)",
      "publisher": "Solicitors Regulation Authority",
      "url": "https://www.sra.org.uk/solicitors/guidance/effective-supervision-guidance/",
      "accessed": "2026-12-17",
      "note": "Supervision rules apply to remote, hybrid and agile working, including different working hours and locations."
    },
    {
      "id": "s2",
      "title": "Supervision: good practice for remote supervision of junior staff and trainee solicitors",
      "publisher": "The Law Society",
      "url": "https://www.lawsociety.org.uk/topics/hr-and-people-management/supervision-good-practice-for-remote-supervision-of-junior-staff-and-trainee-solicitors",
      "accessed": "2026-12-17",
      "note": "Remote supervision can use calls, video, email and other means; firms should be clear about arrangements."
    },
    {
      "id": "s3",
      "title": "When do the clocks change?",
      "publisher": "GOV.UK",
      "url": "https://www.gov.uk/when-do-the-clocks-change",
      "accessed": "2026-12-17",
      "note": "UK clocks go forward 1 hour at 1am on the last Sunday in March and back 1 hour at 2am on the last Sunday in October."
    },
    {
      "id": "s4",
      "title": "UK bank holidays",
      "publisher": "GOV.UK",
      "url": "https://www.gov.uk/bank-holidays",
      "accessed": "2026-12-17",
      "note": "Bank holidays in England and Wales."
    },
    {
      "id": "s5",
      "title": "CPR Part 2: Application and interpretation of the rules",
      "publisher": "Ministry of Justice (justice.gov.uk)",
      "url": "https://www.justice.gov.uk/courts/procedure-rules/civil/rules/part02",
      "accessed": "2026-12-17",
      "note": "How time is calculated under the Civil Procedure Rules; supports the point that court time limits follow the rules, not local time."
    }
  ],
  "exercises": [
    {
      "id": "timezones-clock-change",
      "title": "When the UK clocks go forward",
      "spec": {
        "kind": "choice",
        "prompt": "You work from a country that does not use daylight saving time. In January your local time is 4 hours ahead of the UK. After the UK clocks go forward at the end of March, how far ahead of the UK are you?",
        "options": [
          {
            "id": "five",
            "text": "5 hours ahead"
          },
          {
            "id": "four",
            "text": "Still 4 hours ahead"
          },
          {
            "id": "three",
            "text": "3 hours ahead"
          },
          {
            "id": "depends",
            "text": "It depends on the day of the week"
          }
        ],
        "answer": "three",
        "feedback": {
          "five": "When its clocks go forward the UK moves an hour closer to you, so the gap shrinks rather than grows.",
          "four": "Your clocks have not moved, but the UK's have, so the gap changes.",
          "three": "Right. The UK moves from GMT to BST, an hour ahead, so the difference narrows from 4 hours to 3 until the clocks go back in October.",
          "depends": "The change happens on a single date, the last Sunday in March, and lasts until the last Sunday in October."
        },
        "explanation": "When the UK switches between GMT and BST, the gap to every country that does not change on the same date moves by an hour. Recheck overlap hours and any recurring deadlines in the week of each change."
      }
    },
    {
      "id": "timezones-handover-order",
      "title": "Build an end-of-day handover",
      "spec": {
        "kind": "sequence",
        "prompt": "Put these end-of-day steps in the most sensible order for a remote assistant whose supervising solicitor starts work after they log off.",
        "items": [
          {
            "id": "save",
            "text": "Save all work in progress to the matter in the document management system"
          },
          {
            "id": "update",
            "text": "Update task statuses in the case management system"
          },
          {
            "id": "note",
            "text": "Write the handover note: done, next steps, deadlines in UK time, open questions"
          },
          {
            "id": "flag",
            "text": "Put anything due on the next working day at the top of the note"
          },
          {
            "id": "send",
            "text": "Send the note through the agreed channel and confirm when you next start"
          }
        ],
        "explanation": "Save and update the record first, so the handover note points to things that genuinely exist in the system. Then write the note, put the urgent items at the top, and send it by the channel the team has agreed."
      }
    }
  ],
  "related": [
    "how-to-become-a-legal-virtual-assistant",
    "supporting-uk-law-firms-from-overseas",
    "managing-deadlines-in-a-law-firm",
    "digital-collaboration-in-legal-practice"
  ],
  "brief": {
    "title": "Working with remote legal teams across time zones",
    "slug": "working-with-remote-legal-teams-across-time-zones",
    "primaryIntent": "informational",
    "primaryTopic": "Collaboration practice in distributed legal teams, including time-zone differences",
    "primaryQuery": "working across time zones remote team",
    "relatedQueries": [
      "working with remote legal teams",
      "remote legal team communication",
      "handover notes remote team"
    ],
    "supportingQuestions": [
      "How do I agree working hours and overlap?",
      "How should deadlines be expressed?",
      "What goes in a handover note?",
      "Which channel should I use for what?",
      "What happens when something urgent arises out of hours?",
      "How do clock changes and bank holidays affect the team?"
    ],
    "entities": [
      "time zone",
      "GMT",
      "BST",
      "asynchronous communication",
      "handover",
      "supervision",
      "bank holidays"
    ],
    "terminology": [
      "overlap window",
      "handover note",
      "asynchronous",
      "escalation route"
    ],
    "audience": "Remote legal support professionals working with teams in England and Wales.",
    "knowledgeLevel": "Intermediate",
    "angle": "Merged guide: remote team collaboration and time-zone working as one practical intent, with concrete tools (handover note, channel table).",
    "coverage": [
      "working agreements",
      "overlap hours",
      "deadlines in UK time",
      "clock changes and bank holidays",
      "handover notes",
      "channel choice",
      "asynchronous supervision",
      "urgent escalation",
      "boundaries and wellbeing"
    ],
    "exclusions": [
      "collaboration software features (digital-collaboration-in-legal-practice)",
      "deadline calculation rules (managing-deadlines-in-a-law-firm)",
      "overseas data protection (supporting-uk-law-firms-from-overseas)"
    ],
    "cornerstone": "/insights/how-to-become-a-legal-virtual-assistant",
    "supportingArticles": [
      "supporting-uk-law-firms-from-overseas",
      "managing-deadlines-in-a-law-firm",
      "digital-collaboration-in-legal-practice"
    ],
    "commercialPages": [
      "/qualification",
      "/curriculum"
    ],
    "modules": [
      "m19",
      "m09",
      "m05"
    ],
    "outboundLinks": [
      {
        "url": "/insights/how-to-become-a-legal-virtual-assistant",
        "why": "Cluster cornerstone"
      },
      {
        "url": "/insights/managing-deadlines-in-a-law-firm",
        "why": "Deadline management detail"
      },
      {
        "url": "/insights/digital-collaboration-in-legal-practice",
        "why": "Tools"
      }
    ],
    "inboundOpportunities": [
      {
        "url": "/insights/digital-collaboration-in-legal-practice",
        "anchor": "working across time zones",
        "why": "Team dynamics live here"
      },
      {
        "url": "/insights/managing-deadlines-in-a-law-firm",
        "anchor": "deadlines when your team is in another time zone",
        "why": "Remote angle on deadlines"
      }
    ],
    "overlapNotes": "Merges the proposed 'working across time zones' and 'communicating with remote legal teams' topics. Digital collaboration owns tools and etiquette; this article owns team working practice across hours and places."
  },
  "factCheck": [
    "Confirm the description of the SRA effective supervision guidance on asynchronous supervision for people not working the same hours.",
    "Confirm that the article's general statement about court time limits (that they follow the Civil Procedure Rules and court orders, by reference to time in England and Wales) is accurate and appropriately cautious; it deliberately gives no specific cut-off times."
  ]
}
---
## What does working across time zones in a remote team require?

Working across time zones in a remote team requires written agreements about hours and overlap, deadlines stated in UK time, complete handover notes and an agreed route for urgent issues. In an office, much coordination happens informally: you see that the solicitor is off the phone, you hear that the client called, you notice that the partner has left for the day. In a remote team across time zones, each of those exchanges has to be arranged deliberately. The same applies to a team in one time zone where people keep different hours.

This guide covers the agreements and habits that make remote legal teams work. It forms part of our series on remote legal support, which starts with [how to set up as a legal virtual assistant](/insights/how-to-become-a-legal-virtual-assistant). If you are based outside the UK, also read our guide to [supporting UK firms from another country](/insights/supporting-uk-law-firms-from-overseas) for the data protection and legal questions.

## What should a working agreement cover?

Before you start live work, agree the following with your supervising solicitor or team lead, and record it in writing.

| Question | Why it matters |
|---|---|
| What are my working hours, in UK time? | Everyone needs to know when you are available, without converting time zones in their head |
| When is our daily overlap? | A window when you can both talk keeps small questions from becoming day-long delays |
| How do I reach someone urgently, and who? | Urgent issues need a named person and a route, including a deputy |
| What should I never start without confirmation? | Defines the boundary of work you can progress on your own |
| Where do instructions and updates go? | Keeps the matter record complete and findable |
| How will my work be checked? | Supervision needs a rhythm, especially early on |

The SRA's [effective supervision guidance](https://www.sra.org.uk/solicitors/guidance/effective-supervision-guidance/) applies to remote and agile working, including where people keep different hours. Supervision can include asynchronous exchanges by email or messaging, but live support should be available when it is needed. The Law Society's good-practice note on [remote supervision](https://www.lawsociety.org.uk/topics/hr-and-people-management/supervision-good-practice-for-remote-supervision-of-junior-staff-and-trainee-solicitors) makes a similar point: firms should be clear about which arrangements apply.

## How do you avoid time zone errors?

### Write every deadline in UK time

The most important habit is to write every deadline in UK time with the date, the time and the zone: "by 10:00 UK time on Thursday 12 March". Avoid phrases such as "tomorrow morning" and "end of day", which mean different things in different locations. When an instruction arrives, confirm it back in the same form.

Court time limits and deadlines in court orders are governed by the Civil Procedure Rules and the terms of the order, applied in England and Wales. Calculating them is the fee earner's responsibility. Your role is to record the deadline exactly as given, flag any ambiguity and have the work ready in good time. Our guide to [keeping control of deadlines in a law firm](/insights/managing-deadlines-in-a-law-firm) covers diary systems and reminders in detail.

### Allow for clock changes

UK clocks go forward one hour on the last Sunday in March and back one hour on the last Sunday in October, moving between Greenwich Mean Time and British Summer Time ([GOV.UK](https://www.gov.uk/when-do-the-clocks-change)). Many countries change on other dates, and many do not change at all. For some weeks of the year, or for half of it, the difference between you and the team may be an hour different from usual, which is a common cause of missed calls in late March.

In the weeks around each change:

- recheck your overlap window and recurring meetings;
- recheck any standing deadline written in your local time;
- tell the team in your handover note if your availability in UK time has changed.

{{exercise:timezones-clock-change}}

### Bank holidays in England and Wales

Bank holidays in England and Wales differ from those in Scotland and Northern Ireland and from your own country's public holidays. GOV.UK publishes the [official list](https://www.gov.uk/bank-holidays). Add them to your calendar, and give the team plenty of notice of any days you will not be working.

## What should a handover note contain?

When people work at different times, the handover note is where responsibility for the work passes from one person to the next. A good one lets the next person act without needing to ask questions. An incomplete one leads to follow-up emails and lost time.

```document
Handover: Thursday 12 March, 17:30 UK time (illustrative)
From: [Remote legal assistant]   To: [Supervising solicitor]
Matter: Example Ltd v Sample Co, 00123-0045
---
DUE NEXT WORKING DAY: draft list of documents ready for your review by 10:00 UK time Friday 13 March. [1]
Done today: indexed the 214 documents received from the client; saved as 'Disclosure index v2' in the matter workspace. [2]
Next steps: once you approve the categories, I will prepare the draft list in the firm's template. [3]
Open question: 6 documents appear to be privileged or partly privileged; listed on tab 'Review' for your decision. [4]
Not started: correspondence with the other side about format. Waiting for your instructions. [5]
My next start: Friday 07:00 UK time. Urgent before then: [deputy name] per our agreed route. [6]
---
1: Urgent items go first, with a date, a time and the time zone.
2: Say what was done and exactly where it is saved, so nobody has to search for it.
3: Next steps make clear who acts next and what they need to do.
4: Questions that need a legal decision are flagged for the solicitor, not answered by the assistant.
5: Saying what you have not done matters as much as saying what you have.
6: Availability and the urgent route are confirmed before you log off.
```

{{exercise:timezones-handover-order}}

## Which channel should a remote legal team use for each task?

Remote teams often have problems because messages are spread across every channel. Agree which channel is used for which purpose.

| Channel | Use it for | Avoid using it for |
|---|---|---|
| Case or practice management system | Tasks, key dates, file notes and the permanent record | Quick questions that need an answer now |
| Email | Instructions, confirmations, handover notes and anything that must be on the file | Rapid back-and-forth |
| Firm chat (for example Teams) | Quick questions during overlap hours; checking someone is free | Instructions that must be kept on the file, unless they are then saved there |
| Phone or video call | Anything nuanced, sensitive or urgent; resolving confusion | Replacing written confirmation of what was agreed |

Whichever channel you use, save instructions and decisions to the matter. Consumer messaging apps should not be used for client work; our guide to [keeping client information safe outside the office](/insights/managing-confidential-information-remotely) explains why. For the tools themselves, see our article on [digital collaboration in legal practice](/insights/digital-collaboration-in-legal-practice).

## How do you work asynchronously?

Asynchronous working means progressing work without waiting for a live conversation. It depends on complete, clear messages.

- **Ask complete questions.** Give the context, the options you can see, and what you will do if you hear nothing by a stated time, provided that default is safe.
- **Group non-urgent questions** for the overlap window or the handover note rather than sending them one at a time.
- **Keep your work visible.** Up-to-date task statuses let the team see progress without having to ask.
- **Confirm completion.** When an instruction is done, say so, and say where the result is saved.

> [!EXAMPLE] A complete question (illustrative)
> "On the Sample Co bundle: the court order says the bundle must be paginated, but doesn't say whether the index counts as page 1. The firm's precedent starts numbering after the index. Unless you tell me otherwise by 12:00 UK time, I'll follow the precedent and flag it in the covering note."

## What should you do when something urgent arrives out of hours?

At some point, something time-critical will arrive while the people who can decide it are unavailable, such as an email from the court, a distressed client, or a message from the other side with a deadline.

```process
Assess what you can see | Is there a deadline, and when is it in UK time? Is anyone at risk?
Use the agreed route | Contact your supervisor, then the named deputy, by the agreed urgent channel. Keep trying for a reasonable period.
Record what you did | Note the time, who you contacted and what you said, on the matter.
Do not decide legal questions | Do not reply on the substance, agree anything or give advice. A holding acknowledgement is only appropriate if the firm has authorised it.
Make it unmissable | Put it at the top of your handover and send a direct message as well.
```

## How do you keep reasonable working hours?

Distributed working can gradually extend your day, with late messages and early calls arranged to suit the UK office. Some flexibility is part of the arrangement, but regular overwork leads to mistakes, and mistakes in legal work can be costly. Agree your hours, keep to them, and raise it early if the arrangement is not working.

## Where are these skills taught?

Remote communication, task management and prioritisation are taught in Module 19 of the [ALA Certified Legal Assistant curriculum](/curriculum), alongside diary and deadline management in Module 9. To see how the Academy teaches through realistic scenarios, try the free lesson, [Your First Day at a Law Firm](/first-day).

{{cta:free-lesson}}
