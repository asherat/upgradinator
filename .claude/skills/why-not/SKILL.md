---
name: why-not
description: Explains why the gear page does or doesn't suggest an item for a character, rule by rule, from the real WoW folder - item scan, class and spec, reputation, finished quests, sources, gold limit, levels, leveling path, gain against the slot's 5% bar, rank in the slot and the ring/trinket pairing. Use when asked "why isn't X suggested?", "why does the planner show X instead of Y?", or where an item ranks for a character.
argument-hint: "<item id or name> [class or character name]"
---

# Why isn't it suggested?

## 1. Run the tool

From the repository root:

```bash
node tools/why-not-suggested.ts "<WoW folder>" <item id or name> [class or character name]
```

- The WoW folder is the `_forever_` folder (the maintainer's is in the project memory). The tool only reads it, and never prints the account folder's name.
- The item can be an ID or a name. A name that only partly matches lists the matches with their IDs: run again with the ID. When several items share the exact name, it takes the first, so use the ID.
- Without a class or name, it explains the item for every character in the addon's saves.

## 2. Read it top to bottom

The first rule that fails is the answer.

| Line | Fails when | Why |
|---|---|---|
| In game per the last item scan | `NO` | The scanner found it isn't in the game yet; it's left out everywhere |
| can be had now per the simulator | `NO` | It needs content that isn't open yet, such as a closed raid (`later-items.js`); it's left out everywhere |
| Can use | `NO` | Wrong class, armor or weapon type, a profession the character lacks, or the other faction's item |
| reputation within reach | `NO` | More than one standing above yours |
| quests already done | a quest ID | Its quest is done; that source is gone |
| quests QuestieDB lacks | a quest ID | Battle.net lists the quest but QuestieDB doesn't (a test or Season of Discovery quest, or one Forever players haven't met): it counts only once it's in the character's quest log |
| Sources / Obtainable / known source | `none` / `NO` | No source the planner counts: more than 3 creatures, containers and world drops count only on the auction house |
| within it (gold limit) | `NO` | Its cheapest way costs more than the gold limit |
| route availability | `none` | Off the leveling path (only when there is one) |
| suits spec | `NO` | Physical specs only get the best armor type their class wears, and Assassination only daggers from level 40 |
| `% of the slot` / 5% bar | `NO` | The gain is under 5% of what it replaces (2.5% "On your way": a free reward on the path, only with a path) |
| look-ahead 3 / 10 | `not ranked (reason)` | The ranking's own reason (`candidateVerdict` in `upgrades.ts`): `worn`, `hidden`, `unusable`, `unsuited`, `reputation`, `small-gain`, `no-source`, `gold-limit`, `off-path`, `beyond-look-ahead` (usable later than your level + the look-ahead), `other-slot`, `off-hand-behind-two-hander`, `limit-worn` (you wear one of a group you can wear only one of) |
| Suggested on the gear page | no `<- this item` | It ranks, but the slot's picks are better, or a ring or trinket partner (or the main hand, for weapon quests) took the same quest; `<- this item, as …` says which pick it is. These lines come from the page's own ranking (`rankEverySlot`) |

Spec lines come once per spec (main, then off spec): main/off switches the whole page. An item worn already is never ranked.

## 3. Mind the defaults

The player's leveling path, hidden items ("Not interested"), skipped dungeons, gold limit and look-ahead live in their browser, which the tool can't read. It assumes no path, nothing hidden or skipped, no gold limit and look-ahead 3, and says so. When the output says the item should be suggested but the player doesn't see it, ask about those settings.

## 4. Answer

In a few lines: the rule that stops it, its numbers (gain, share of the slot, rank), and what would change it. The output names real characters: don't paste it into the repository, a commit or an issue.
