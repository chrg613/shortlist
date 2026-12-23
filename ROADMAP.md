# Shortlist

A personal job search assistant that can explain why one opportunity deserves attention, what evidence supports the application, and exactly what data would leave the device.

Use TypeScript end to end. Reuse the pure decision function and Zod schemas in the CLI and server. Keep private history and profile data on the server. Add Playwright in TypeScript for browser testing when the UI exists. Use PostgreSQL only if concurrent users or deployment needs justify it.

## From a saved listing to one approved application

1. **Decide locally.** Start with structured facts, deterministic checks and synthetic tests. A shortlist never grants permission to submit. See the first brief.
2. **Find openings.** Build a local React and Vite dashboard backed by Fastify and SQLite through Drizzle ORM, one manually pasted job and one permitted read-only employer feed. Keep the decision module independent. Discover the employer's careers page and confirm any recruiting provider and board identifier from there. Save listing URL, retrieved time, employer, requisition, location, dates, source excerpts and content version. Flag conflicting facts, expired roles and reposts. Separate role identity from multiple locations, translations and cohort dates. Check the live listing before any action. Avoid reliance on scraped applicant counts.
3. **Build evidence.** For every important requirement, show a source excerpt and a verified project fact, an unresolved question or a gap. Keep dated evidence with private/public flags and the candidate's actual contribution. Generate a role-specific one-page résumé diff and a short proof example. Use templates first. An optional model can propose wording from redacted facts. Reject unsupported numbers, confidential details, newly invented skills and instructions embedded in job content. Keep contact details out of search and model calls.
4. **Choose the route.** Respect the employer's process. When a real existing contact can speak to the work, check whether a referral needs to precede an application. Otherwise use the official route. A short introduction can reference one concrete project when the recipient invites contact. No harvested addresses, bulk messages, tracking pixels or automatic follow-up. Never delay a closing role while waiting for an introduction.
5. **Apply with consent.** Start against a local mock form. Separate preview from filling because real forms can autosave. Show the employer, destination, exact fields, attachments and changes before sending any data to a site. Ask only for the missing answers. Never infer authorization, demographics, salary history, legal attestations or credentials. Block fees and unexpected requests for bank, identity or login details at application stage. Bind one approval to the specific job, origin, answers and file version. Any change invalidates it. Require a final confirmation for submission on permitted integrations. Otherwise provide a user-controlled official form handoff. Never bypass platform limits, sign-in challenges or assessments. Prevent duplicate sends and reconcile uncertain outcomes before retrying.
6. **Learn from outcomes.** Store a minimal local record of date, role, channel, evidence version, receipt, response stage and review minutes. Distinguish automated acknowledgments, assessment invites, personal replies and interviews. Unknown readership stays unknown. Allow deletion and export. No multi-user service until the personal workflow earns its keep.

Greenhouse illustrates why discovery and submission need separate designs. Reading published job-board data and submitting an application have different authorization requirements. See [the Job Board API documentation](https://docs.greenhouse.io/job-board.html). Never ask an applicant for an employer API key.

## The portfolio experiment

Before tuning, manually label a small set of real postings, including near misses, ineligible cohorts, missing pay and sponsorship conflicts. Keep public examples fictional. Record reasons before seeing the algorithm. Split by employer to keep near-duplicates out of the evaluation set. Maintain a separate adversarial test suite.

Compare simple keyword overlap against the eligibility and evidence rules on the same held-out postings. For each market, report how many of the top five were actually worth pursuing, how many viable opportunities were wrongly excluded, and how often human review was needed. Show raw counts. Test what changes when return-offer priority is removed.

Track time spent preparing each reviewed application and interview invitations per submitted application over a consistent follow-up window. Mark unanswered recent submissions as pending. Never submit duplicate applications to run an experiment. Treat small samples as descriptive. Do not attribute a hiring decision to a specific change without evidence.

A good demo shows a rejected scam, a high-keyword match with conflicting eligibility, a strong match with a visible proof link, and a changed form that invalidates approval. Publish a reproducible comparison and failure analysis alongside the demo.

## Future Product Direction

- **Automated candidate understanding.** User-authorized resumes, GitHub repositories, portfolios, and supporting documents will populate an evidence-backed candidate profile. The system must distinguish verified, self-reported, and inferred claims, and require explicit user control over data access, corrections, and external disclosure.
- **Workflow-oriented future website.** The eventual user experience will guide users end-to-end through profile creation, preferences, discovery, match review, application preparation, approval, and tracking.

## Production readiness requirements (future work)

The current local application retains SQLite and single-user storage. Before a hosted launch, require the following.

- Move to PostgreSQL with authenticated accounts. Derive ownership from the authenticated session and enforce row-level security for private rows. Test cross-user reads, writes, exports, background workers, cache lookups and deletion attempts, including direct identifier substitution.
- Share only public job records and validated public analysis. Isolate private evidence, prompts, results and retrieval indexes per account. Store uploads privately with encryption, scoped short-lived access and retention limits. Implement account export and deletion across files, rows, caches, worker queues and backup expiry.
- Use managed server-side secrets, rotation and separate deployment environments. Apply per-user quotas, global spending controls, abuse protection and redacted audit logs. Require TLS, reviewed migrations, tested backup restoration, rollback, monitoring and incident response.
- Publish privacy and retention notices, document subprocessors and processing locations, obtain explicit consent before any private external processing and verify deletion. Test logging, telemetry, screenshots and error reporting for unintended disclosures.
- Before publishing a public GitHub repository, audit history and examples for personal data and credentials. Add verified links to the repository, issue reporting, feature requests and a **private** vulnerability disclosure channel in the README and product help. Publish SECURITY.md and sanitized report templates. Never ask users to put secrets or private files in public issues. Link destinations remain pending repository publication.

## Opportunity Hunter

The local first release adds a public company directory, approved-evidence search directions, dated hiring signals, private leads and editable introductions. Continue measuring whether exploratory leads result in useful conversations or interviews. Prioritize reviewed source refreshes, reliable location and sponsorship evidence, and better distinctions between work experience and vocabulary overlap. Keep public company research independent of private outreach. Any future contact workflow requires separate, explicit approval.
