# Academy of Legal Assistants: brand voice and editorial standards

Read this before you write or edit any public-facing copy. That covers pages, components, emails, notifications, metadata, interface microcopy, course content, CPD units, simulations and ALA Insights articles. It applies to people and to development or content agents alike.

The Academy is a British professional education and certification provider for legal support professionals working with law firms in England and Wales. Its copy should read like the work of an experienced British professional education copywriter and editor. It should not read like a start-up, a career coach or a generic online course provider.

Check your copy with the linter before you finish:

```
npm run lint:copy -- <files or folders>     # e.g. src/pages/pricing.astro content/insights/articles
```

The linter flags patterns for review. It does not decide for you (see §16).

---

## 1. Audience

We write for adults making professional decisions. Many already work. Some have years of experience in law firms or other offices, and some are entering the sector. Never assume a reader is a beginner, inexperienced or unfamiliar with professional working environments.

| Reader | What they want from us |
|---|---|
| Virtual assistants specialising in legal support | Evidence for law firms that they understand legal work, confidentiality and supervision |
| Existing legal virtual assistants | A credential that shows prospective clients what they know |
| Legal assistants seeking work or progression | A certification to put on a CV, and skills firms ask for |
| Legal secretaries | Formal recognition of knowledge they already use |
| Administrative professionals moving into law | A structured introduction to how firms work, and a credential to show for it |
| International professionals supporting firms in England and Wales | Knowledge of English and Welsh practice and procedure, and a way to prove it remotely |
| Law firms and hiring managers | A way to verify a credential and find candidates |

People buy because they want a credible professional certification. With it they can show employers and clients what they know, strengthen a CV or profile, set themselves apart from other candidates, find opportunities and keep evidence of CPD. They are not buying educational technology. The simulations, interactive exercises and gamification improve the learning, but they support the professional purpose rather than lead it.

## 2. Positioning

The Academy combines the authority of a professional education institution with the accessibility of a modern online platform. The substance of the offer shows our ambition, so we do not make claims about ourselves. Show it through:

- the depth and scope of the curriculum (20 modules across six stages, counted from content, never typed in)
- the relevance of the simulated law firm assignments
- the assessment methodology: graded module assessments, certification simulations and a final examination
- the certification requirements and how a credential is verified
- annual CPD and the active certification framework
- the experience of the people who built the programme (approved wording in §11)

Certification sits at the centre of the Academy's identity. On the homepage and in marketing, establish the professional value of certification before describing the learning technology. Do not lead with XP, streaks, achievements or interface features.

**Non-negotiable facts** (see also CLAUDE.md):

- ALA certification is a private professional credential. It is not a regulated qualification and is not externally accredited. It does not confer solicitor, paralegal or any protected status.
- Learners support solicitors. They do not give legal advice.
- We publish no invented statistics, testimonials, partners, accreditation, founding dates, staff, outcomes or salary figures.
- Every price, threshold, pass mark and commission rate comes from `getSettings()`. Never type a £ amount or a number of CPD units into copy.
- We never promise employment, interviews or income.

## 3. Voice principles

The voice is authoritative, British, professionally ambitious, clear, specific, educational, assured, commercially aware and restrained. In practice:

1. **Say what it is.** Name the subject, the requirement or the outcome. If a heading needs the paragraph underneath to explain it, rewrite the heading.
2. **Be specific.** Replace abstract benefits with the actual skill, task, assessment, document or result. Ask "which skills? which assessment? what does the learner receive?" and write the answer.
3. **Use two registers.** Use second person ("you") to describe the learner's experience. Use institutional third person ("candidates must…", "the Academy issues…") for policies, standards, qualification rules and assessment requirements.
4. **Be restrained.** Let the curriculum, the assessments and the product screenshots show quality. Do not call the Academy, its technology or its programme innovative, leading, unique or unparalleled.
5. **Write natural prose.** Vary sentence length. Let paragraphs develop a complete thought. Use plain declarative sentences. Not every sentence should sound like advertising copy.
6. **Respect the reader.** No overfamiliarity, hype, motivational coaching or patronising reassurance.
7. **Remove what adds nothing.** If copy can be removed without losing meaning, remove it. Do not replace it with different filler.

## 4. British English conventions

- Spelling: programme (a course of study; "program" only for software), enrolment, enrol, organisation, specialise, recognise, centre, colour, licence (noun) / license (verb), practice (noun) / practise (verb), judgment (legal decisions), cancelled, travelling, catalogue, fulfil.
- Dates: 17 December 2026. Times: 9.30am, 5pm. Currency comes from settings via `fmtMoney`.
- Quotation marks: single in body copy for scare quotes, double for direct speech in fictional scenarios.
- Use the serial comma only where it prevents ambiguity.
- Use sentence case for headings, buttons, labels and titles. Capitalise only proper nouns and the Academy's product and status names (§9).
- Use "England and Wales" for the jurisdiction, not "the UK", when the law or procedure differs.
- Use "solicitor" and "law firm", not "attorney" or "lawyer's office". Use "fee earner", "matter", "file opening" and "completion" correctly.

## 5. Headings

Headings say what the section is about or what the reader gets. Use sentence case and no full stop.

Good:
- Professional certification for legal assistants
- The ALA certification programme
- What you will study
- Who should enrol?
- Assessment and certification
- Maintaining your certification
- A credential you can share with employers
- Supporting UK law firms remotely

Avoid:
- slogans ("Built for professionals.") and cryptic lines ("The quiet standard.")
- headings ending in a full stop
- decorative eyebrows above headings that repeat or add nothing ("Why us", "The standard", "Overview")
- headings that are the same on several pages

An eyebrow is acceptable only when it carries information the heading does not, for example the product designation or a category on an Insights article.

## 6. Calls to action

The button text should tell the visitor exactly what happens next. Use a verb and an object, in sentence case.

| Use | Avoid |
|---|---|
| Try a free lesson | Start your journey |
| Explore the certification | Unlock your potential |
| View the syllabus | Discover what's possible |
| Enrol online | Get started now! |
| View membership options | Join the movement |
| Browse CPD units | Learn more (on its own, when a specific label is possible) |
| Verify a certificate | Level up |
| Find a legal assistant | Take the next step |
| Become an affiliate | |
| Discuss a partnership | |
| Begin your assessment | |
| Continue studying | |

Show one primary and at most one secondary action per section. Do not repeat the same CTA in consecutive sections. Arrow glyphs in button text are for styling only.

## 7. Prohibited and discouraged phrases

Do not use the following phrases or close variants. Do not swap in a synonym: rewrite the underlying idea with concrete information.

unlock your potential · empower · elevate your career · embark on a journey · transform your career · take your career to the next level · your journey/future starts here · where ambition meets opportunity · where traditional learning meets innovation · bridge the gap · revolutionise · cutting-edge · game-changing · seamless · dynamic ecosystem · holistic approach · future-ready · future-proof · world-class · best-in-class · unparalleled · designed to empower · designed for success · navigating the complexities · in today's rapidly evolving landscape · ever-evolving · fast-paced · more than just a course · a new era of professional education · a new standard in professional excellence · real-world impact · meaningful outcomes · level up your career · stand out from the crowd · delve · tapestry · realm · leverage (verb) · robust · supercharge · crucial/pivotal (as filler) · it's important to note

In learning feedback and notifications, never use: You're a superstar! · Awesome work! · You're crushing it! · Ready to level up? · Keep slaying! · XP unlocked! · You're on fire!

**Rewriting examples**

| Weak | Preferred |
|---|---|
| Gain the confidence and expertise to thrive in the modern legal landscape. | Develop practical knowledge of legal correspondence, matter management, client confidentiality and document preparation. |
| Take the next step in your professional journey. | Study towards ALA certification alongside your existing work commitments. |
| Showcase your expertise and unlock new opportunities. | Add your ALA certification to your CV and LinkedIn profile. Prospective employers can verify your credential through the Academy. |
| An immersive learning experience designed to transform the way you learn. | Complete simulated law firm assignments, review fictional client documents and receive feedback on your decisions. |
| Stay ahead with continuous professional development. | Complete {cpd.unitsRequired} CPD units each certification year to maintain your active ALA status. (The number comes from settings.) |
| Built for professionals. Designed for success. | (Delete. Say who the programme is for and what it covers.) |

## 8. Rhetorical patterns to avoid

These patterns make copy read as machine-generated. Remove them everywhere.

- **Compulsive groups of three.** Examples: "Learn. Achieve. Excel.", "knowledge, confidence and credibility", "develop your skills, demonstrate your expertise and advance your career". Use as many items as the information needs: one, two, four or more. A list of three is fine when there really are three factual components (for example, three assessment types). Do not replace one triad with another, and do not lay out three cards because a grid looks balanced.
- "It's not just X. It's Y." / "Not only X, but Y." / "X isn't about Y, it's about Z."
- Openings such as "Whether you're X, Y or Z".
- "From X to Y" used as a flourish. A genuine range ("from file opening to completion" in a module description) can stay if it is the clearest way to say it.
- A rhetorical question followed straight away by its answer. FAQ questions are fine.
- Strings of imperatives ("Learn. Practise. Certify.").
- Sentence fragments used for dramatic effect.
- One-sentence paragraphs used throughout a page.
- Colons used to manufacture punch ("The result: confidence."). Colons that introduce a list or an explanation are fine.
- **Em dashes as default punctuation.** Use a full stop, comma, colon or brackets. A rare dash is acceptable, but if a page has more than one, rewrite.
- Repeated adjective pairs and triplets ("clear, practical and rigorous").
- Artificially balanced clauses and long runs of parallel sentences.
- Generic scene-setting introductions ("In today's legal environment, legal assistants play a crucial role…").
- Conclusions that restate the introduction, and moralising final lines.
- Exclamation marks, except in direct speech inside fictional scenarios.

## 9. Certification and membership terminology

Use these terms consistently. Each one means something distinct.

| Term | Meaning | Usage |
|---|---|---|
| **Free account** | Registered user with access to preview lessons and a basic directory listing | "Create a free account" |
| **Course enrolment** | Purchase of the certification programme (or ALA Complete) | "enrol", "enrolment", never "enroll" |
| **Course completion** | All lessons and activities in a module finished | "Module complete" |
| **Successful assessment** | A pass in a graded module assessment, certification simulation or the final examination | "You passed the Module 4 assessment" |
| **ALA certification** | Awarded when a candidate has passed every certification requirement | lower-case "certification" in running text |
| **ALA Certified Legal Assistant** | The official designation on the certificate | Always in full and capitalised. Never shorten it to "Certified Legal Assistant", and do not add post-nominals |
| **ALA Certified** | The status of a person who has earned certification (historical: it does not lapse) | "ALA Certified" with a capital C |
| **Active ALA Certified** | Current status for a certified holder whose certification year is current: active membership, and the required CPD units passed | "Active ALA Certified status", "active badge" |
| **Certification year** | The twelve months starting on the day of certification, then each renewal date | Use this term (not "period" or "cycle") in learner-facing copy |
| **Membership** | The recurring subscription for certified holders that maintains an ongoing professional commitment: CPD, active status, priority listing | Describe it as maintaining active certification, not as a content library or paying for a badge |
| **CPD unit** | A focused update with an assessed quiz; pass mark from settings | "Browse CPD units" |
| **Revalidation** | The assessment that reinstates or confirms knowledge where required by the rules in settings | Only where the product uses it |
| **ALA Complete** | Certification plus the included months of membership (from settings), payable in instalments where configured | Product name, capitalised |
| **Credential ID** | The unique ID printed on the certificate | "Verify a certificate" |

Explain the difference between an earned (historical) certification and current active certification wherever membership or verification is described.

Do not invent new qualification names, levels, post-nominals or membership grades.

## 10. The professional directory

The directory lets prospective clients and employers find legal support professionals and contact them through the platform. Members' email addresses and phone numbers are never published, and firms send enquiries or job opportunities through the Academy.

Describe the listing types factually:

- **Registered:** holds a free account. Name and stated experience only. Nothing has been assessed.
- **ALA Certified:** has passed the certification requirements. The Academy confirms this status on the verification page.
- **Active ALA Certified:** certified, with a current certification year. Shown with the active badge and renewal date.

Profile details such as experience, practice areas, software, languages and availability are **self-declared** and not checked by the Academy. Always distinguish them from Academy-assessed knowledge and verified certification status.

## 11. About the Academy: approved background wording

The founder has supplied the following statement for use on the About page and, sparingly, in partnership copy. Use this wording. Do not expand it with names, job titles, years or achievements:

> The programme was developed by legal support professionals with decades of experience as legal assistants at international law firms, including Bird & Bird, Herbert Smith Freehills Kramer and K&L Gates.

The Academy has no partnership with Legal Virtual Assistants (withdrawn by the founder, 28 December 2026): do not name it as a partner, collaborator or co-developer, or use its logo. The law firms named above are not partners either: never present them as partners, clients, endorsers or employers of learners, and do not use their logos.

There is no site-builder credit in the footer (removed at the founder's request, 28 December 2026). Do not add one.

## 12. Learning experience copy

Gamification can stay extensive. Refine its language, not its functionality. Use the language of adult professional education.

| Prefer | Avoid |
|---|---|
| Assignment completed | Awesome work! |
| Assessment results | You're crushing it! |
| Competency progress | Ready to level up? |
| Review your answers | Keep slaying! |
| Continue studying | XP unlocked! |
| Your next assignment | You're on fire! |
| Module complete | Woohoo! |
| Revision recommended | Oops! |

- Acknowledge real achievements, such as passing an assessment, certifying or completing a CPD year, in a restrained way: "You passed the Module 6 assessment with 84%."
- Feedback explains why an answer is right or wrong and how the principle applies in practice. "Correct. Undertakings are personal to the solicitor who gives them, so a legal assistant should never give one, even informally."
- Streaks and XP are labelled plainly ("Study streak: 6 days", "212 XP this week"), without exclamation marks.
- Fictional characters in simulations may speak naturally, including with exclamation marks. Narration, instructions and feedback follow this guide.

## 13. Insights and editorial standards

ALA Insights follows the same standards, with these additions:

- **Titles** take one of two forms. Either "How to …" (for example, "How to become a legal assistant in England and Wales") or a specific question (for example, "What does a legal assistant do?" or "Do legal assistants need qualifications?"). Never join two headlines with a colon or dash ("X: Y", "X — Y"). Never use a title that combines two blog topics.
- **Open with the answer.** The first paragraph gives information relevant to the question. It does not set the scene.
- Keep introductions short. Do not repeat a point, end on a conclusion that restates the introduction, or give motivational career advice without practical substance.
- Use key takeaways only when they add something the reader can act on (three to five specific points), and never copy sentences from the body into them. Include a FAQ only when it answers questions the article does not already cover.
- Use question-style H2s where they match how readers search, as a careers guide does ("Do you need a degree to become a legal secretary?").
- Preserve the semantic SEO architecture: each article keeps its primary query, intent ownership, cluster, cornerstone links and internal links (see `docs/SEMANTIC_ARCHITECTURE.md`). Use the query naturally in the title or dek, the opening paragraph and one heading. Do not stuff keywords.
- Insights may be slightly wittier than the rest of the site. The voice draws on long experience of law-firm work: concrete, knowledgeable, with an occasional dry aside where it carries real information. It must still fit the brand. Use none of the §8 patterns: no quip closing every section, no fragments, no colon punchlines. Do not fabricate personal anecdotes or a named author. Articles are by the Academy of Legal Assistants Editorial Team. Frame hypothetical examples as hypothetical.
- AI-assisted checks are never described publicly as independent human expert review.

## 14. Institutional partnerships

Write the partnership page for decision-makers at CPD organisations, education marketplaces, universities, professional membership bodies and complementary commercial businesses. The tone is more institutional and commercially precise than on learner-facing pages. Explain:

- the educational proposition: what the programme covers, how it is assessed, what holders receive
- why it is relevant to the partner's audience
- the partnership arrangements available (from the partner programme configuration)
- how delivery is managed (the Academy hosts learning, assessment, certification and verification)
- how referral and revenue-sharing arrangements work (terms from settings or the organisation's agreed terms)
- the reporting and promotional infrastructure (partner dashboards, links, codes, co-branded pages)

Let product demonstrations and visuals show the technology. Do not describe it as innovative, cutting-edge or revolutionary. Keep the product-led visual direction.

## 15. Affiliates

Present the affiliate programme as a legitimate commercial relationship with a professional education provider. State the commission arrangements, eligibility, attribution window, hold period, payout threshold and payment terms plainly, all from settings. Never promise passive income, use income examples, emphasise earning potential or write motivational sales copy.

## 16. Editorial linting

`scripts/lint-copy.mjs` (rules in `src/lib/engine/copy-lint.ts`) runs deterministic checks. There is no runtime AI. It flags:

| Rule | Severity | Notes |
|---|---|---|
| discouraged-phrase | error/warn | §7 list |
| american-spelling | error | §4 |
| terminology | error | designation and status names, regulated/accredited claims, employment guarantees |
| title-conjoined / title-form | error / warn | Insights titles (§13) |
| triad-slogan | error | three consecutive fragments |
| em-dash | warn | §8 |
| not-just, whether-youre, exclamation, rhetorical-question, redundant-ui, duplicate-heading | warn | §8 |
| triad-abstract | warn | three abstract nouns in a list |
| from-x-to-y, imperative-run | info | check by eye |
| repeated sentences / headings | report | the same sentence on 3+ pages, or the same heading on 4+ pages |

The linter flags; editors decide. Genuine factual lists, quoted text, fictional dialogue and legitimate punctuation can stay. To keep a flagged line deliberately, add a comment containing `copy-lint-ignore` and a reason on that line. The Insights article editor shows the same flags in a "House style" panel under the body (computed in the browser; it never blocks publication).

## 17. Reference study (December 2026)

These public pages were studied while this guide was written. The techniques we borrow are listed below. Do not copy any of their wording.

- **CFA Institute, Investment Foundations Certificate:** the H1 is the product name. "Who should enrol" names three specific audiences, including "professionals already working in support roles". The curriculum is listed by course title. A plain facts panel gives level, hours to complete, access period, study mode and the membership it leads to. FAQ questions are the reader's real questions ("What is the value … for CV and job prospects?"). What to avoid: its generic benefit cards ("Competitive edge", "Building confidence").
- **CIPD, Foundation qualifications:** the decision section, "Is a Foundation qualification right for me?", is broken into the questions a buyer asks: Who is it for? How long does it take? How much does it cost? What level is it? What grade of membership does it lead to? How do I enrol? It speaks directly to people "working in a support role", and links the qualification to the membership grade.
- **Harvard Business School Online, What you earn:** a clear taxonomy separates what is earned. Each item is defined by what earns it: a certificate is "granted upon completion", while a credential is awarded where learners "demonstrate competencies … and complete a final exam". This is the model for distinguishing completion, assessment and certification.
- **AAT qualifications:** "The Level 2 certificate will suit you if:" lists career-stage conditions (already working in the area, changing career, starting out). "Consists of:" lists the units, and "Topics covered include:" lists concrete tasks. Qualifications map to membership designations. What to avoid: its Level 4 paragraph ("capability, credibility, and confidence") is exactly the triad pattern banned here.
- **Institute of Legal Secretaries and PAs, Diploma:** it uses terminology the audience recognises (legal secretaries, PAs, legal administrators, legal assistants). A facts panel gives start date, study times, duration, fee and payment plan, and it addresses firms enrolling their own staff. What to avoid: "leverage", "journey", "Don't miss out!" and unverified pass-rate claims.
- **Forage, Bird & Bird commercial law simulation:** the tasks are specific ("Review grounds for a trade mark infringement claim and prepare a memo for a client · 2–3 hours"), with "What you'll learn" and "What you'll do" pairs. A facts strip says self-paced, the hours, and whether it is graded. "How it works" gives numbered concrete steps, and it connects the work to CVs and interviews. What to avoid: "stand out" and selection statistics.
- **The University of Law, Career finder (legal secretary):** headings are written as the questions people search for ("How do you become a legal secretary in the UK?", "Do you need a degree…?", "What is the difference between a paralegal and a legal secretary?"). It answers frankly ("There is no 'route'"), in plain, accessible educational language. This is the model for Insights.

## 18. Social media register (founder direction, 29 December 2026)

Social posts are the Academy's shop window, so they may be less restrained than the website. Everything they say must still be true, and the reader stays at the centre of every post.

- **Start from the reader's situation.** Open with a problem the reader recognises in their own words, then show what the programme does about it. Examples: experience that does not show on a CV, no time to study around a job, firms that will not hand client files to an unknown VA, the legal assistant role changing with technology, AML and remote working.
- **Write to one audience at a time.** Use the readers in §1 (legal secretaries, legal assistants seeking progression, legal VAs, administrative professionals moving into law, international professionals supporting firms in England and Wales) and say who the post is for.
- **Benefits are about keeping up.** Lead on showing employers that your knowledge matches what firms expect of support staff now (legal technology, onboarding and AML, data security and payment fraud, remote working), not on credential verification, which is a detail rather than a selling point.
- **Be direct.** Second person throughout. Short, punchy headlines are fine, and a hook may be a question when the following slide or sentence develops it. Keep sentences complete.
- **Keep the call to action to words.** The closing slide shows the call to action only; the link goes in the caption (or "link in bio").
- **Limits that do not move:** no promises of employment, interviews, enquiries or income; no invented statistics, testimonials or outcomes; no claim that firms require ALA certification; no knocking named competitors; prices and counts from settings only; §7 phrases, exclamation marks and em dashes stay out; certification is never described as regulated.

