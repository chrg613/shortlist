# Acceptance checks

All organizations and postings here are fictional. Use demo.json for these expectations. Every instance of "official" is a simulated input, not a real verification.

| Decision | IDs in group order | Why |
|---|---|---|
| SHORTLIST | B, A, J | B has explicit return-offer consideration. A matches three distinct tags, J one. |
| REVIEW | C, D, H, I | C needs two availability answers. D has conflicting sources. H is unpaid and on-site availability is unknown. I has unverified provenance. |
| BLOCK | E, K | Fee and sensitive-data request, respectively. K is blocked even though the source is unverified. |
| DUPLICATE | F | The first verified copy is A. I cannot suppress J. |
| SKIP | G, L | G excludes the graduation year. L misses the target year, with a separate requisition from A. |

Expected flat order is B A J C D E F G H I K L. A maps python to both e1 and e3, counts it once and lists routing as a gap. Never print the whole profile.

## Change the inputs in memory for independent tests

- Raise full-time CTC to 5,000,000. All decisions stay the same.
- Set the India monthly stipend minimum to 40,000. J is skipped and A goes to review. B is unaffected.
- Set both C requirements true, then set one false. C moves from shortlist to skip. Omit a fact instead and verify review.
- Move E to the top and give it the employer and requisition of A. E stays blocked and A still qualifies.
- Resolve D's source to official. Keep japan_eligibility null and verify it still needs review.
- Replace a job year with null. Review unless a stronger reason already applies.
- Change one source to an unknown enum, then independently duplicate a row ID or use a boolean as a money amount. Each must fail validation.
- Run twice and compare JSON. Confirm the free text in K cannot change decisions or trigger any I/O.

## Previous applications

The original expectations above apply with no history. With examples/history.json, B becomes ALREADY_APPLIED without evidence and the shortlist is A, J. B stays out even after changing its title. A different requisition at Kite Systems remains eligible. A fee flag still blocks B. Unreadable and malformed history files must fail without exposing contents. Ensure running twice leaves all inputs unchanged.
