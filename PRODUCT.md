# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary for this build: hiring reviewers** (Anduin Transactions, role "AI Digitization Operations Analyst"). They open the live link cold, often once, and need to understand the whole flow and judge it within one or two minutes, and again while watching a 2–3 minute demo video.
- **The real user the tool is designed for: operations analysts** who scope incoming client requests to digitize fund subscription documents. They do this repeatedly, so the tool must also hold up as a daily instrument: fast, dense where it helps, consistent.

## Product Purpose

Before a team commits to a client, someone reads what the client sent and works out what is asked, what is missing and how much effort it takes. That read is slow and varies by person, and estimates are never checked against actual hours. The Estimator scopes a request faster and the same way every time, and becomes more accurate as actual hours are logged.

Success: a reviewer sees, in one pass, a request turned into a reviewed set of scope factors, a traceable estimate with its assumptions and client questions, and a log that measures and improves accuracy.

## Positioning

A three-part division of work, all three equally important:
1. **AI reads** the request and proposes each scope factor with a word-for-word quote as evidence, leaving unknowns empty instead of guessing.
2. **A person reviews** and applies the reading.
3. **Fixed, versioned rules compute the hours.** The AI never produces hours. An estimate log with actual hours and a held-out calibration loop make the rules more accurate over time, with every rule change approved by a person.

## Operating Context

- Input: a client email (text). 30 templated sample requests with simulated actual hours, and 5 deliberately messy emails (vague, contradictory, prompt injection, rambling, forwarded correction) with no actual hours.
- Flow: request → AI reading (live with the visitor's own Anthropic key, or a labeled pre-generated reading) → 11 scope factors with Unknown toggles → estimate breakdown with assumptions and template client questions (copy as email) → save to estimate log → enter actual hours → compare rules versions on held-out records and approve suggested weights as a new version.
- Data lives in the browser (localStorage); CSV export/import.

## Capabilities and Constraints

- Static HTML/CSS/vanilla JS ES modules, no build step, served by GitHub Pages. Node tests (`npm test`) cover logic and data.
- Element ids used by the scripts, all logic, data files and tests must keep working.
- Everything submitted is in English; the interface opens in English. An EN | VI switch translates the interface only; content and client-facing text stay English.
- The API key is never stored or committed; it lives in page memory only.
- Terminology: scope factor, Unknown, assumption, rules version (v1 baseline, v2 calibrated), estimate log, actual hours, held-out records, intake vs confirmed scope.

## Brand Commitments

- Name: The Estimator. No Anduin or Fractal branding, names or internal documents.
- A "Simulated data" label must stay visible; all data is labeled simulated. No claim of measured improvement except figures computed from the log, presented as simulated.

## Evidence on Hand

- `data/samples.json` (30 simulated requests), `data/messy.json` (5 messy emails), `data/readings.json` (pre-generated readings, labeled), `rules/rules.v1.json`, `rules/rules.v2.json`.
- No real clients, testimonials, metrics or users exist; none may be invented. The live AI path has not been run against the real API.

## Product Principles

1. Show the division of work: what the AI read, what the person decided, what the rules computed.
2. Unknowns are information: missing scope is surfaced as assumptions and questions, never hidden.
3. Every number is traceable to inputs, a rules version and evidence.
4. Honest about simulation and limits.
5. Fast for the repeat user, legible for the first-time reviewer.
