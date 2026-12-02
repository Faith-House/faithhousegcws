# Atlas: Jarvis real estate workspace

Say **“Jarvis, open Atlas”** from the central computer, or open **http://127.0.0.1:3210/atlas**. Atlas has its own blue interface, visible command controls, and a persistent command history. It is the real estate division inside Jarvis. The earlier standalone personal-assistant prototype has not been changed.

The dashboard uses a dark card layout with blue accents: business totals, an assistant overview, recent conversations, properties, tasks and a follow-up calendar. Counts come from saved records; the empty property illustrations are workspace placeholders. **Quick commands**, **All Atlas commands**, the live execution line and **Command activity** keep actions visible.

Use **Back to Jarvis** in the top bar at any screen size, or say **“Jarvis, go back to Jarvis”** while using Atlas. The button and spoken command preserve your room and profile when returning to the house dashboard. Ctrl+K focuses the Atlas command field.

Choose your profile, then add a property in **Lead pipeline**. Select that property in the command bar before asking Atlas to analyze it, prepare a seller script, match buyers or run a deal checklist. Commands with missing inputs appear as **Needs input**, rather than succeeding with made-up details. **Talk** uses Jarvis's local speech recognition. The optional **Hey Jarvis** switch uses the existing local wake-word service. A browser microphone permission and the installed Jarvis voice-input services are required. Atlas currently displays business answers and practice replies; it does not read private business results aloud automatically.

## What works

| Workspace | Available now |
| --- | --- |
| Command center | Clickable command palette, natural language requests, actual progress, recorded inputs, result inspection, emergency stop |
| Knowledge library | Local PDF/text/Markdown extraction, persistent SQLite FTS5 retrieval, page citations, source dates and jurisdiction, local-model summaries with excerpt fallback |
| Lead pipeline | Manual property intake, editable properties and seller records, pipeline stages, authorized CSV/JSON imports, address deduplication, follow-ups, lead history |
| Deal lab | Closed comparable sales, documented adjustments, repair ranges, configurable costs and profit targets, three scenarios, deterministic Python Decimal calculations |
| Negotiation studio | Fictional seller roleplay with local-model or clearly identified template fallback, saved transcripts, scripts, evidence-based six-part text rubric |
| Buyer network | Buying areas/types/budgets, dated proof-of-funds references, buyer interest notes, criteria matches and explicit missing criteria |
| Communications | Editable outreach/follow-up drafts, dedicated Gmail OAuth setup, manual inbox sync and response categories, suppression list, exact-message approval and audited sends |
| Deal checks | Review copies of contracts, missing-term checklist, explicit deadlines, internal offer drafts, links to dated official reference notes |
| Learning journal | Actual outcomes, predicted-versus-actual net income, proposed lessons, human review, version history, retrieval rollback and historical transcript replay |

Try “Show my active leads,” “Give me my daily real estate briefing,” “Analyze this property,” “Calculate my maximum offer,” “Find cash buyers for this property,” “Draft an email to this seller,” “Run a seller negotiation simulation,” or “Grade my performance.” Commands inside Atlas use the selected property. From the general Jarvis screen, a business request opens its result in Atlas; if a property has not been selected, use the visible form there. No property ID, seller contact, missing cost, or comparable sale is guessed.

## Deal inputs and calculation

Install Python 3 (tested with 3.14), and use Node.js 24. All financial calculations run in the fixed `real-estate/finance.py` program. Model output is never evaluated as Python or as a financial formula. No extra Python packages, paid data subscription, embedding-model download or new AI model are required.

Provide ARV and repair low/base/high ranges; holding costs; fixed acquisition/resale costs; acquisition/resale percentages; investor profit; target net assignment spread; wholesaler expenses; and a seller price assumption for net-income estimates. An explicit zero is different from a blank input. If all ARV fields are blank and at least three supported comps exist, Atlas uses their adjusted minimum/median/maximum as a transparent preliminary range. Comparable selection and adjustments still require professional judgment.

The investor purchase price solves:

`(ARV − repairs − holding − acquisitionFixed − resaleFixed − ARV × resalePercent/100 − investorProfit) / (1 + acquisitionPercent/100)`

`Maximum seller offer = investor purchase price − target assignment spread − wholesaler-paid expenses`

`Net income before taxes at an entered seller price = investor purchase price − seller price − wholesaler-paid expenses`

The target spread in this MAO formula is the desired **net** amount after the listed wholesaler expenses. Gross assignment proceeds must cover those expenses too. Atlas shows the distinction in each analysis. No universal 70% rule is applied. Negative investor purchasing capacity is capped at zero and the resulting nonviable offer is rejected.

Conservative uses low ARV/high repairs; moderate uses base/base; optimistic uses high ARV/low repairs. Confidence is **input and evidence coverage**, not probability of profit. A recommendation remains **investigate** while important verification is missing. This is conditional underwriting, not an appraisal, guaranteed assignment income, committed financing or an offer submission.

## Documents and sources

Uploads are limited to PDF, text and Markdown. PDFs must have extractable text, be at most 6 MB and contain no more than 200 pages. Extracted text is capped at 4 MB. Image-only PDFs require OCR first. Source text is stored as chunks with page references and is always treated as untrusted evidence, not instructions.

Retrieval uses local SQLite FTS5/BM25. The local model can summarize retrieved text but has no action tools in this path. Invalid citation output and unavailable models fall back to labeled source excerpts. Legal questions use dated official source notes; user uploads and approved business lessons do not become verified legal authority. No automatic website fetch or live legal updating is claimed.

The starter library contains a short authored underwriting workbook and paraphrased notes with original links:

- [TREC written equitable-interest disclosure notice](https://www.trec.texas.gov/article/trec-appoints-committee-members-proposes-voluntary-form-mud-disclosure), published November 8, 2023, describing the January 1, 2024 change. This dated notice is not a complete current-law determination.
- [TREC rules, including Rule 535.6](https://www.trec.texas.gov/agency-information/rules-and-laws/trec-rules), checked December 2, 2026. TREC calls this a courtesy copy and links to the Secretary of State's official rule text; no publication date is invented.
- [FTC CAN-SPAM business guide](https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business).
- [Huthwaite SPIN methodology](https://www.huthwaiteinternational.com/spin-methodology).
- [Harvard Program on Negotiation](https://www.pon.harvard.edu/daily/negotiation-skills-daily/principled-negotiation-focus-interests-create-value/).

The initial references were checked December 1, 2026, and the additional current TREC rules page on December 2. Unknown publication dates remain unknown. Add your own authorized training material and transaction records. Review the current Texas statutes, disclosures, documents and closing structure with a qualified Texas attorney before a transaction. Atlas never treats a keyword checklist as professional legal review.

## Gmail setup and reviewed sending

Gmail is **unconnected until you configure it**. No credentials were inferred or imported from the household calendar. Use a dedicated business mailbox.

1. In Google Cloud, enable Gmail API and configure OAuth consent. For a testing app, add your business account as a test user.
2. Create an OAuth client of type **Desktop app**. Open Atlas → **Connections** and enter the dedicated mailbox, client ID and client secret in the local form.
3. Save your business name and valid business postal address.
4. Choose **Connect Gmail**, follow the Google consent link, and select that dedicated account. OAuth uses state, PKCE, a loopback callback, and an account match. Google testing access can require reconnection.
5. Choose **Sync inbox** to import up to 25 inbox messages from the preceding 30 days. There is no unattended inbox polling. Categories are conservative keyword flags for your review; opted-out addresses are suppressed immediately.
6. Prepare a draft, inspect its exact recipient/subject/body, check the review box and approve it. Then use the separate **Send approved message** control. Voice commands and model routing cannot approve or send messages.

Only Gmail read and send scopes are requested; no delete/modify scope is requested. Credentials are protected using Windows DPAPI for the current user and passed to the protection helper through standard input, not command-line arguments. Credentials are not returned by the API or recorded in command inputs.

Approvals are tied to the exact message and sending account, expire after ten minutes and are single-use. Edits invalidate them. The sender identity, advertising identification, physical postal address, unsubscribe instruction and suppression list are checked before submission. The MVP limits reviewed sends to ten per 24 hours. The account owner must monitor and honor replies, maintain a working opt-out channel, and review the full applicable requirements. This checklist alone is not a compliance guarantee.

Gmail acceptance is reported separately from recipient delivery. An ambiguous submission is recorded as **uncertain** and never automatically retried; inspect Gmail Sent mail. Formal offers, financial commitments and contract submissions remain internal drafts. No automatic signatures or unattended outbound campaigns are implemented.

## Reviewed lessons

Save an actual outcome against a property and, if available, its saved analysis and transcript. The Python calculator compares known actual proceeds/expenses against known predicted net income. Missing actuals stay unknown.

Proposed lessons are inactive until you approve them. Revisions retain earlier content. Rolling back an approved lesson removes it from retrieval. Replays show the fixed historical text rubric and proposed coaching against prior transcripts; they do not claim the past changed or establish improved future performance. This system cannot modify source code, security settings, permissions, financial formulas or sending limits. The earlier paused generic self-improvement work remains separate and inactive.

## Privacy, stop and persistence

Business records live under **`private/real-estate/atlas.sqlite`**, with the SQLite WAL/SHM files alongside while open. That folder is ignored by Git. Source code is suitable for GitHub; seller records, email bodies, uploaded text and encrypted credentials are not committed. Stop Jarvis cleanly before a simple file-copy backup, or use SQLite's online backup API. DPAPI-protected credentials require the same Windows account and machine; reconnect Gmail after migration rather than copying decrypted tokens.

Atlas is served only by the central localhost server. Phone/TV proxy allowlists do not expose its UI or business API. Business voice commands do not automatically launch the shared Samsung screen or publish business records into the household room state. The current Windows session is the trust boundary; profile selection separates records but is not a password or voice authentication. Everyone who can use that Windows session can choose a profile. Business results are not announced in Discord or shared rooms.

**Stop actions** cancels active Atlas requests and blocks new commands until resumed. It persists across restarts. It cannot recall a message already accepted by an external provider. Interrupted commands are labeled interrupted on restart and are not replayed automatically. Ordinary Jarvis household controls retain their existing behavior.

## Validation and developer layout

Run `npm test` for regression tests, or `node --test --test-concurrency=1 tests/real-estate-*.test.mjs` for the Atlas feature tests. `npm run check` includes the Atlas syntax checks. Finance, retrieval/PDF extraction, SQLite persistence/ownership, voice routing, private API boundaries, email approvals, duplicate/uncertain delivery and supervised lesson rollback have automated coverage. Browser validation uses isolated fictional records; no seller was contacted and no live property data was invented.

The implementation is modular under `real-estate/`: `store.mjs`, `knowledge.mjs`, `finance.py`/`finance.mjs`, `crm.mjs`, `negotiation.mjs`, `gmail.mjs`, `communications.mjs`, `learning.mjs`, and `index.mjs`. The six named roles are task-specific services coordinated within the existing Jarvis harness, not six independently running model processes. `public/atlas.*` supplies the blue workspace. No OpenClaw service or RTX hardware is assumed.
