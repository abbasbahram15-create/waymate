@AGENTS.md

# Axiaway — rules for every agent working in this repo

Axiaway is a silent (no voice) Waze-style navigation app for Iraq with crowd-sourced road reports and a "book a taxi driver for tomorrow" feature. Languages: English, Arabic, Kurdish (Sorani). Expo SDK 58 / React Native 0.88 / React 19.3 (React Compiler on) / TypeScript 6.

Before writing code, read:
1. `docs/SPEC.md` — what to build (behaviour, design tokens, privacy rules). SPEC wins on behaviour.
2. `docs/ARCHITECTURE.md` — how it is built (folders, ownership, contracts, conventions). ARCHITECTURE wins on structure.
3. `docs/superpowers/plans/2026-12-05-axiaway-app.md` — the implementation plan; your task is one section of it.
4. The contract files: `src/services/types.ts`, `src/services/contracts.ts`, `src/components/map/types.ts`, `src/theme/tokens.ts`, `src/stores/*`, `src/utils/time.ts`, `src/utils/digits.ts`.

Hard rules (details in ARCHITECTURE §8):
- Several agents work in this working tree at the same time, each in its own folders. Only edit files your task owns. Never delete or rewrite another area's files; never run `git checkout`, `git reset`, `git stash`, `git clean` or commits.
- Type errors or failing tests in files you do not own are someone else's work in progress: ignore them, but your own files must be clean.
- Contract files change additively only; note every change in `docs/DECISIONS.md`.
- No hard-coded user-visible strings (use `t()`), no hand-formatted numbers/dates (use `@/i18n/format`), no hex colours outside `src/theme`, map styles and illustrations, no `Alert.alert`, no `console.log`, no `any`, no `left/right` layout (use start/end).
- Web must work for every screen. Check your screens with `node scripts/web-check.mjs` (see ARCHITECTURE §9) and look at the screenshots before you finish.
- Translations: every key in `en`, `ar` and `ckb`. Kurdish uses Kurdish letters (ک ی ە ێ ۆ ڕ ڵ), never ك or ي. Glossary: ARCHITECTURE §7.
- Never add voice, sounds, prices on listings, or payment features.
- Finish by appending a short entry to `docs/PROGRESS.md` (what you built, how you verified it, open issues).
