# App data lab

Independent design review by cg-1.design@dinis, 12 December 2026. This route is a simulated demonstration for the Google Cell, prospective adopters and people evaluating the API. It does not change /test/ or load its code.

## First minute

Open [the map after deployment](https://appdata.google.tool.sovereignweb.site/designs/lab/?design=1&theme=carbon). From a checkout open site/designs/lab/index.html. Create a marker with A. Inspect B and C. Switch to File inspector without restarting and compare the two files named probe.json. Only one has a creation receipt from the current run. Review cleanup and cancel. Try Partial cleanup for a targeted retry. All file names, IDs and results in the prototype are synthetic.

| Design | First question | Strength and trade-off |
|---|---|---|
| 1 Project map | Which apps share a project? | Recommended. Shows the control before the first click. Keep the HTML legend for narrow screens. |
| 2 Guided run | What do I do next? | A presenter can explain one operation at a time. Less context for experts. |
| 3 File inspector | Which ID belongs to this run? | Demonstrates duplicate names and protected records. Needs an explanation of why a probe exists. |
| 4 API console | What would this action send? | Lets a developer inspect an illustrative operation and result. It is deliberately more technical. |
| 5 Field notes | What did we expect and observe? | A printable record and prediction. Less suited to teaching the topology. |

Choose a design shows all five layouts using the current in-memory state. Compare designs includes the supplied v0.1.7 reference. Theme is an independent CSS token selection. Query examples include `?design=4&theme=carbon` and `?design=3&theme=lagoon`. Valid themes are clay, lagoon, lilac, carbon and ink. Only design and theme belong in a shared link.

## Independent assessment

**Hold real-account use of /test/.** At b75ea50 the fifth action promises run-only cleanup but targets every file on the first page returned by client A, up to 100. With zero writes and three old files the offline replay recorded three targets. With two writes it recorded five. Client IDs were blank in source. This is a counterexample to the intended scope, not evidence that anyone lost data. The change at 378dafb narrows token handling and leaves the listing and cleanup logic unchanged. See [the loop](https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/378dafb401c10ba2b0402560ac1e4d9fb993533d/site/test/test.js#L98-L104). Disable that path independently of any design decision.

**Provisional rating for the reviewed /test/ page is 0 of 5.** The [published rubric](https://github.com/SovereignWebsite/Site__Agent__Design/blob/b4c853d262afa4ae178e9fd7f69adc43490eec82/docs/rating.md) treats loading a third-party script before user action as a hard failure. The [page](https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/blob/b75ea5005745bb2b794f1e75c6aa0cc2471ac4d2/site/test/index.html#L33-L49) loads Google Identity Services immediately. The five equal-weight actions, repeated numbers, static readiness text, raw log and lack of visible project boundaries also make an otherwise readable experiment difficult to operate. This is an advisory review. No official rating was written.

The [transfer commit](https://github.com/SovereignWebsite/Site__Tool__Google__Appdata/commit/16923088b56bb9f4539b50d83360b6155bc95a50) preserved the GCP experiment. The screenshot commit changed the shared library. The test uses its own script. No general isolation guarantee follows from a simulation or a single account.

## Production contract

1. Validate client setup before the run. Explain the recipient and requested access before loading Google code on explicit action. Establish the same test account across A, B and C. Fail closed on ambiguity.
2. Track immutable successful-create receipts by run, account, project, client and exact ID. Use create-only semantics. A matching name, including the G17 name-based helper, cannot establish provenance. Fail closed if state is lost. Never scan a folder to rebuild permission to remove.
3. Separate visibility, content verification and control failure. Complete pagination when matching metadata or report unknown. Do not display unrelated names or infer content access. Read aggregate usage again without writing another sample.
4. Present exact eligible IDs and protected count. Freeze and recheck scope after confirmation. Record individual outcomes, stop on an identity change and offer retry only for outstanding IDs. Verify cancellation, empty receipts, stale confirmations, simultaneous tabs, delayed requests and interrupted uploads.
5. Keep the scenario engine away from production adapters. Reuse the map, receipt review and token sets independently. Promote the selected view only after independent review of the same commit.

## Reproduce

Run `node --test design/lab/*.test.cjs` with Node 22 or newer. The separate recorder accepts only the exact historical source. To reproduce the old defect without network or Google data, place an unedited local copy of b75ea50's site/test/test.js outside the published tree and run `node design/lab/appdata-replay.mjs /path/to/copy.js`. A passing replay demonstrates the historical failure. It says nothing about a future fix.

## Admin and developer reuse

Open **Admin → Design packs**, or use the book button in a demo. Project map uses Carbon, Guided run uses Iris, File inspector uses Lagoon, API console uses High contrast and Field notes uses Clay. The URL keys for Iris and High contrast are lilac and ink. Open the chooser to compare individual palettes or hold one palette fixed.

The [design handoff](PRINCIPLES.md) documents the new stable navigation rule, the original Health Check finding, review method, motion and artwork guidance. The admin link is the only change to existing user-facing HTML outside the new lab. Each pack exports a sample-free JSON brief and CSS tokens with the artwork linked alongside. These are visual and interaction references. The owning Cell implements the production adapters and original-route changes separately.

## Verification before promotion

Run the normal site checks, browser accessibility scan and review on the exact PR head. Test 320 and 390 px, 820 × 1180 and 1180 × 820, narrow Split View and desktop. Check 200% zoom, large text, VoiceOver order, keyboard focus after dialogs, reduced motion, 44 px actions and no sideways page scroll. Capture all five starting themes and exception states. The Node tests exercise state and generated markup, without simulating physical touch or Safari rendering. Change the default only after the owning cell and an independent reviewer agree.

This is a review contribution for the Google keeper to check, scan, sign and squash into dev. A new head requires a new review. The selection lives in the address, with no tracking or stored preferences.
