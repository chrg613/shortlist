# Sprint 1 • Which internships deserve a closer look?

Implement an offline Node.js CLI in strict TypeScript with ESM. No web framework, database, runtime network, AI, resume parsing, accounts or form filling. Use npm, tsc, node:test, node:assert/strict and Zod for runtime validation. Only install zod, typescript and @types/node with --ignore-scripts. Keep package-lock.json, ignore node_modules, dist and private data. Infer types from schemas and use an exhaustive decision union. Separate pure policy from file handling. No explicit any. The first milestone is a small reusable decision function and its tests. Input files are already normalized by a human. No free-text scam detection claim.

Read examples/demo.json, examples/jobs.json, examples/history.json and examples/acceptance.md. Support:

    npm run typecheck
    npm test
    npm run build
    npm run triage -- --profile examples/demo.json --jobs examples/jobs.json
    npm run triage -- --profile examples/demo.json --jobs examples/jobs.json --history examples/history.json

Use tsc --noEmit for typecheck. Tests must build from a clean checkout and execute compiled tests. The triage script runs compiled JS. Use npm run --silent triage -- for machine-readable output with --json.

## Contract

Load UTF-8 JSON. Validate shapes, types, enums, nonempty IDs, unique row and evidence IDs, and required keys before evaluating. Unknown facts use explicit null or "unknown" as shown. Never interpret absence as a confirmed answer. Invalid input exits nonzero with a short field path and error, without dumping the record. Don't log the profile. Add a --json flag for deterministic tests and later UI integration.

Profile contains target_year, graduation_year, markets, target_india_ctc_inr, minimum_monthly_stipend_inr, facts (string keys to true, false or null), evidence (id, label, tags). Allow null compensation preferences. Jobs use id, employer, requisition, market, title, year, source (official, unverified or conflict), risk (none, fee or sensitive_request), ppo (explicit, unknown or no), pay (unknown, unpaid or monthly_inr), amount_inr (nonnegative integer only for monthly_inr, otherwise null), grad_years (list or null for unrestricted), requires (fact keys), skills (desirable tags). This batch contains internships only.

## Decision order

1. BLOCK on fee or sensitive_request, regardless of source or match. A clean flag is not proof of legitimacy.
2. REVIEW on conflicting or unverified source. These and blocked rows must never suppress a later official row.
3. Among remaining rows, use trimmed case-insensitive employer + requisition for deduplication, preserving the first. DUPLICATE must point to the original ID. Different IDs for the same title remain distinct.
3a. After current-batch deduplication, check optional --history. Omission means empty history. If supplied, a missing or malformed file fails closed. History is an array of objects with employer and requisition (nonempty strings), status (literal "submitted"), submitted_on (ISO date or null), outcome (null for now). Allow unknown extra fields only in history and strip them. Match normalized employer + requisition exactly. An already submitted role yields ALREADY_APPLIED and never re-enters the apply queue. Never attach evidence to it. Preserve BLOCK and source review precedence. Do not print history contents or auto-write records. Titles alone cannot prove identity. Use a stable program key for a program without a requisition. Future cohorts need separate verification.
4. SKIP for an explicit graduation mismatch, a false required fact, non-target year or market, or known monthly INR below a configured minimum for India. Explain preference exclusions separately from eligibility failures. Unknown dates and facts go to REVIEW, never assumed false. Unknown year is null. Unpaid always goes to REVIEW unless already skipped. Unknown pay alone is an informational note unless an India stipend minimum must be checked. Never apply full-time CTC or currency conversion to internship pay.
5. Remaining rows are SHORTLIST. This means worth human review only. Order them by explicit return-offer consideration first, then descending count of distinct matched skill tags, then input order. Other states retain input order and follow the shortlist. No probability estimates. No hard gate for missing desirable skills.

Return a JSON array with one row per input containing id, decision, reasons (short stable codes), questions (unknown fact keys or specific checks), matches (skill to sorted evidence IDs), gaps (unmatched tags), duplicate_of (ID or null). Use exact normalized tags, no fuzzy claims. Display concise human-readable results by default, including employer/title, reason and next question. Never attach evidence to BLOCK, DUPLICATE or non-official source rows. Do not write any output files.

## Definition of done

Cover the acceptance sheet with node:test including mutations, not only the original dataset. Verify CLI output, invalid input and deterministic ordering. Update a short README with commands and policy limitations. Report in under 200 words with changed files, test command/count, demo IDs grouped by decision in output order, assumptions and failures. Do not start the next milestone.
