# Bazaar correction: bears, fire, and the bull station

Dec 3, 2026 · @Oghenekparobor

## Summary

This correction replaces the storm with an attack. When the market moves against the player's position, bears come out of the forest, attack the farm, and set it ablaze. When a stop loss is set, bulls stationed beside the farm come out and fight them off. There are no thunderclouds, no flood, no gutter, and no sandbags anywhere in the game. Rain returns with a different job: it now shows liquidity, not danger.

**What it overrides**

| Document | What this correction changes in it |
| --- | --- |
| [Bazaar: implementation spec](https://claude.ai/artifact/FPsr3nM5x63A7jEyFDEq3q) (main) | Flood, thunderclouds, rain, washed away, gutter, and every sentence that uses them |
| [Bazaar add-ons spec](https://claude.ai/artifact/XR7pbZU5JEz4YBZTHaaukc) | Sandbags, "flood receding", and gutter mentions |
| [Bazaar expansion spec](https://claude.ai/artifact/Gim7ntGxND8cwEbVX8Ffgv) | Weather on World plots, the flood post, "dry streak", gutter mentions, and wind wording |

- **Precedence:** where any of the three documents mentions flood, rain, clouds, washed away, gutter, or sandbags, this correction wins. Everything else in them stands.
- **In the repo:** save this as `SPEC-CORRECTION-1.md`. Claude Code reads it after the other three.

**What does not change**

- **No formula changes.** The attack is driven by exactly the number that drove the flood: how far price has moved against the position, as a share of the distance to liquidation.
- **No engine or Phoenix behaviour changes.** Stop loss, take profit, liquidation, add margin, fees, funding, and slippage all work as specified.
- **Unchanged game pieces:** farms, crew, produce pile and IOU crates, carriers, sales desk, buyer queue, cash stack, bell, toll gate (now kept by a troll), bandits, rent collector, watchtower, traps, extra crew, send part home, the World, town, and leaderboards.
- **The three rules still hold,** with one word changed: the buyer queue means price, the cash stack means money, bears mean danger.

## Old to new

Every replaced piece keeps its job and its trigger. Only what the player sees changes.

| Old | New | Job, unchanged |
| --- | --- | --- |
| Flood, the 0 to 1 value | Danger, the 0 to 1 value | Liquidation risk |
| Nothing shown under 0.5 | Bears prowl at the forest edge from 0.25 | Earliest warning, new |
| Thunderclouds at 0.5 | Bears attack and light the first fires at 0.5 | Warning |
| Rain and rising water at 0.75 | Farm ablaze at 0.75 | Serious danger |
| Farm washed away at 1 | Farm burned down at 1 | Liquidated |
| Flood edge, top right of the scene | Forest, top right of the scene | Where danger comes from |
| Gutter | Bull station, with bulls on guard | Stop loss |
| Gutter line on the ground | The bulls' stand line | Stop price |
| "Gutter held" ending | "Bulls held the line" ending | Closed by stop loss |
| Sandbags | Fences | Add margin |
| Water falls back | Bears are pushed back | Liquidation price moved away |
| Flood line on the watchtower chart | Burn-down line | Liquidation price |
| "Distance to flood" | "Distance to burn-down" | Percent between mark and liquidation price |
| Flood post in the town | Ash post | One notch per liquidation |
| "Dry streak" | "Safe streak" | Trades in a row without a liquidation |
| Weather on a World plot | Bears on a World plot | Another trader's danger stage |

**Removed outright:** thunderclouds, storm rain, rising water, flood water, the gutter channel, sandbag rings. No replacement sprite is needed beyond the ones in this document.

## Bear attack

The bear attack shows liquidation risk. Bears come from the forest as price moves against the position, and they go back when it recovers.

- **Trigger:** `danger` = adverse move so far / adverse move to liquidation, clamped 0 to 1. This is the old `flood` formula, unchanged.
- **Where:** a dark forest fills the top right corner of the scene. Bears walk from it toward the active farm along a marked path.

| Stage | `danger` | Bears | What the player sees |
| --- | --- | --- | --- |
| Quiet | Under 0.25 | 0 | Still forest |
| Prowling | 0.25 to 0.5 | 1 | A bear steps out of the trees and watches the farm |
| Attacking | 0.5 to 0.75 | 3 | Bears reach the farm's fence, the first fires start on the fence and the edge of the pile |
| Ablaze | 0.75 to 1 | 5 | The farm, the pile, and the path to the desk are burning, workers shield themselves |
| Burned down | 1 | 5, then leaving | Farm and sales desk are ash, the cash stack is gone |

- **Position on the path:** the lead bear's distance along the forest-to-farm path equals `danger`. At 0.5 it is at the fence, so the player can read the number from where the bears are.
- **Fire follows the number both ways.** When price recovers and `danger` falls, fires shrink and go out, and bears walk back into the forest. A fire is a warning, not a loss already taken.
- **Money is still the cash stack.** Fire shows how close the farm is to being lost. The cash stack shows what has been lost so far, in USDC.
- **Burned down, Paper:** `danger >= 1`. **Live:** the position disappears from trader state without a close from the game.
- **After a burn-down:** the farm stands as ash until the Summary panel is closed, then it is rebuilt and idle.
- **Wind:** in the expansion spec, wind is volatility. It now also bends the flames and smoke, which reads naturally: strong wind and fire together mean the bears can cover ground fast. Wind still changes no numbers.
- **No random bears.** A bear never appears for any reason other than `danger`.

## Bull station

The bull station is the stop loss. It is a new building beside each farm, and bulls stand guard there only while a stop loss is set.

- **The building:** a stable with a yard, placed between the farm and the forest. It is always there, so the player always sees whether they are protected.
- **No stop loss set:** the yard is empty and a sign reads `No bulls on guard`. Bears that come are unopposed.
- **Setting one:** the old Gutter button becomes Station bulls. Same three presets as before: accept losing 25%, 50%, or 75% of the coins loaded. Three bulls walk out and take position.
- **The stand line:** the bulls stand on a line across the bear path. Its place on the path is `stopDanger`, the danger value at the stop price. A tight stop puts the bulls near the forest. A loose stop puts them near the farm.
- **When price reaches the stop price:** the bears reach the line, the bulls charge, the bears are driven back into the forest, and every fire goes out. The position closes and the crew walks home through the toll gate with what is left.
- **Ending:** `Bulls held the line`.
- **Fire can never pass the bulls.** With a stop set, the scene cannot show a stage beyond the one at `stopDanger`. A stop at 25% of coins on a 20x trade keeps the bears at the forest edge.
- **Moving or removing:** Station bulls again moves the line. Call bulls back removes the stop loss, and the bulls return to the stable.
- **Watchtower chart:** the stop price is drawn as the bulls' line.

```
stopDanger (long)   = (entry - stopPrice) / (entry - liqPrice)
stopDanger (short)  = (stopPrice - entry) / (liqPrice - entry)
```

**Honest limits, shown in the game**

- **A stop loss is not a guarantee.** If price jumps past the stop in one move, the fill is worse than the line. The close then shows bandits at the gate, as slippage always does.
- **Overrun:** if a Live position is liquidated even though a stop was set, the bulls are shown overrun and the ending is `Burned down`. The game never pretends the bulls won.
- **Browser fallback:** if Live stop losses run through the in-browser price watch instead of Phoenix conditional orders, the sign on the station reads `Bulls only guard while this tab is open`.

## IOU (short) trades: who attacks and who defends

On an IOU trade the roles swap: bulls attack and bears defend. This keeps the animals meaning what every trader already knows them to mean.

- **Why:** a bear is a falling market and a bull is a rising one. A produce (long) trade is hurt by falling prices, so bears attack it. An IOU (short) trade is hurt by rising prices, so bulls attack it. Showing bears attacking a short would be backwards to anyone who trades, including the judges.

| Trade | Hurt by | Attackers | Defenders | Station sign |
| --- | --- | --- | --- | --- |
| Produce (long) | Price falling | Bears, from the forest | Bulls | Bull station |
| IOU (short) | Price rising | Bulls, from the hills | Bears | Bear station |

- **One rule covers both:** the animal that matches the price direction attacks, and the other one guards.
- **Scene:** the forest in the top right is the bears' home. A range of hills beside it is the bulls' home. Attackers always come from the top right corner, so the player always looks in one place for danger.
- **Station:** it is one building. Its sign and its guards change with the side of the trade.
- **Stages, numbers, fire, and endings are identical** for both sides. Only the two animals swap roles.
- **Simpler alternative, if preferred:** bears always attack and bulls always defend, on both sides. It is easier to build by one swap of sprites, and it is wrong for shorts. This document specifies the swap. Say "bears always" to use the simple version instead.

## Fences (add margin)

Fences replace sandbags. Adding coins to an open position builds a fence around the farm and pushes the attackers back.

- **Control:** the Sandbags button becomes Build fence. Same three presets: add 25%, 50%, or 100% of the coins first loaded.
- **Effect:** unchanged from the add-ons spec. Liquidation price moves away, `danger` drops, and entry, size, stop price, and bell price stay where they are.
- **Scene:** workers carry timber from home and raise a wooden fence around the active farm. The attackers fall back along the path to the new `danger` value, and fires beyond that stage go out.
- **Rings:** one fence ring per add, up to three. Further adds still work and draw no new ring.
- **Bulls and fences together:** a fence moves the burn-down point further away, so `stopDanger` gets smaller and the stand line moves toward the forest. The stop price itself has not moved.
- **Live note, unchanged:** on a shared-margin Phoenix account, a fence is a new deposit from the wallet, because coins already deposited are already protecting the farm.

## Toll troll (fees)

The toll gate is kept by a troll, not goblins. Any goblin at the gate, in art, code, or text, becomes a troll.

- **Job, unchanged:** the trading fee, charged on every open and close fill, as in the add-ons spec.
- **Who:** one troll stands at the gate on the road between home and the farms. He is there all the time, whether or not a trade is running.
- **Waiting:** while the wallet approval and confirmation are pending, the crew stands in front of the troll and the gate stays shut.
- **On fill confirmed:** a worker hands the troll the coins, the label floats up (`-0.42 toll`), the troll lifts the gate, and the crew walks on.
- **On wallet rejection or failure:** the troll keeps the gate shut and the crew walks home. No toll, no label.
- **Not an enemy:** the troll never attacks, steals, or chases. He only collects the fee. Danger is bears, slippage is bandits, the fee is the troll. Three characters, three jobs.
- **Bandits stay bandits.** They still appear just past the gate, only at a fill, and only for slippage.
- **Sprite:** Troll, with four states: standing at the shut gate, holding out a hand, taking coins, lifting the gate.
- **Add-ons spec, Gate toll section:** "a worker drops coins at the gate" becomes "a worker pays the troll". Everything else in that section stands.
- **Code names:** the engine keeps `feeUsdc` and `FillReceipt`. The word troll appears only in `game/` and `ui/`, under the layer rule in this document.

## Rain (liquidity)

Rain comes back with a new job. It shows liquidity: how much can be traded in a market right now without moving the price. Steady rain is a deep market. A dry spell is a thin one, where a big order meets more bandits.

- **Measure:** `refSlipBps` = the slippage, in basis points, that a market order of `RAIN_REF_USDC = 10,000` would suffer right now, found by walking the live Phoenix order book. Take the worse of the buy side and the sell side.
- **Why this measure:** it needs no history, it means the same thing on every market, and it is the same calculation the bandits use.

| Level | `refSlipBps` | Code name | What the player sees on that farm |
| --- | --- | --- | --- |
| Steady rain | Under 2 | `deep` | Light rain falling, lush green ground, river full |
| Light rain | 2 to 10 | `normal` | Occasional drizzle, normal ground, river at mid level |
| Dry spell | Over 10 | `thin` | No rain, cracked ground, dust, river low |

- **Per farm:** each farm shows its own market's liquidity, so gold can be lush while meat is cracked.
- **Refresh:** every 15 seconds. A level only changes after two readings in a row agree, so the ground does not flicker.
- **Trip panel line, using the player's own order size:** `Dry spell on gold: this crew would lose about 0.90 to bandits.` or `Steady rain on lumber: the road is clear for this crew.`
- **HUD line, while a position is open:** `Dry spell: packing up now would cost about 0.90 to bandits.`
- **Order book unreadable:** the ground is drawn neutral with no rain, and the panel line reads `Liquidity unknown`. Never guess.
- **Thresholds:** 2 and 10 basis points and the 10,000 reference size are starting values. Tune them after watching real Phoenix books for a day.

**Rules that stop rain being confused with anything else**

- **Rain is not danger.** It never changes `danger`, never brings bears, and never moves a number in the engine.
- **Rain does not put out fires.** To avoid suggesting it does, rainfall is never drawn over a farm at the attacking or ablaze stage. The ground and river still show the level.
- **Rain is always light.** No thunderclouds, no storm, no rising water. Those pictures stay removed.
- **Rain and wind are different.** Wind is how jumpy the price is. Rain is how much can be traded. Strong wind in a dry spell is the most dangerous combination, and the Trip panel says so in one line when both are true: `Strong wind and a dry spell: prices can jump and orders fill badly.`
- **Rain explains bandits before they happen.** Bandits show slippage after a fill. Rain shows the conditions for it beforehand.
- **Traps:** a trap never meets bandits, so a dry spell is the best time to use one. The Trip panel adds `Consider a trap` beside the dry-spell line once traps are built.

**Interface, maths, and tests**

```ts
// added to PriceFeed. Trading words only, under the layer rule.
export type LiquidityLevel = "deep" | "normal" | "thin" | "unknown";
export interface Liquidity { level: LiquidityLevel; refSlipBps: number | null; at: number }
subscribeLiquidity(good: Good, listener: (l: Liquidity) => void): () => void;
```

```
refSlipBps (buy)   = (avgFillPrice - mark) / mark * 10000
refSlipBps (sell)  = (mark - avgFillPrice) / mark * 10000
refSlipBps         = max(buy, sell)
level              = refSlipBps < 2 ? deep : refSlipBps <= 10 ? normal : thin
```

- Tests: 1.5 is deep, 2 is normal, 10 is normal, 10.1 is thin, an empty book is unknown.
- Tests: mark 200.00, average buy fill 200.03, average sell fill 199.98 gives buy 1.5, sell 1.0, result 1.5, deep.
- `mapping.ts` turns `deep`, `normal`, `thin` into steady rain, light rain, dry spell. The engine never says rain.

**Sprites:** ground in three states and river in three levels for each farm, plus light rain particles.

**Build step C6:** liquidity in `priceFeed.ts`, maths, mapping, ground, river, rainfall, and the Trip panel and HUD lines. Owner: Claude Code. It reuses `estimateFill` from add-ons step 24, so it comes after that step. Done when forcing each level from `/debug` shows the right ground, and the Trip panel figure matches the bandit loss on the next Paper fill.

**Cut order for rain:** rainfall particles first, then the river. The ground state and the Trip panel line are the part that teaches.

## Endings, HUD and panel wording

**Endings**

| Ending | Cause | What the player sees |
| --- | --- | --- |
| Packed up | Player closed | Workers walk home, cash stack goes into the vault |
| Bell rang | Take profit hit | Bell rings, workers walk home with a full cash stack |
| Bulls held the line | Stop loss hit | Guards drive the attackers back, fires go out, workers leave with what is left |
| Burned down | Liquidated | Farm and desk are ash, the cash stack is gone, a plain summary of what was lost |

On an IOU trade the third ending reads `Bears held the line`.

**Wording to replace everywhere in the UI**

| Old text | New text |
| --- | --- |
| Flood takes the farm at price X | Farm burns down at price X |
| Distance to flood | Distance to burn-down |
| Gutter | Station bulls (or Station bears on an IOU trade) |
| Gutter held | Bulls held the line |
| Washed away | Burned down |
| Sandbags | Build fence |
| The farm can be washed away (Live warning) | The farm can be burned down |
| A normal gust covers 40% of the way to the flood | A normal gust covers 40% of the way to burn-down |
| Dry streak | Safe streak |
| Washed away 2 hours ago (favourites list) | Burned down 2 hours ago |

**HUD, while a position is open**

- The danger line reads `Bears prowling, 31% of the way to burn-down` and names the current stage.
- With a stop set: `Bulls on guard at 195.00`. Without: `No bulls on guard`, in amber.
- Buttons, in order: Station bulls, Bell, Build fence, Pack up.

**Trip panel, before opening**

- The summary line becomes `Farm burns down at price X`.
- A stop loss can be chosen before opening, shown as `Station bulls: lose at most 25, 50, or 75% of coins`. If none is chosen, the panel says `No bulls on guard` once, without blocking the trade.

## Scene and sprites

**Scene layout changes**

- **Forest and hills** replace the flood edge in the top right corner. Forest for bears, hills for bulls.
- **Attack path:** a visible track from that corner to each farm's fence line.
- **Station:** one stable with a yard beside each farm, on the forest side. With one position at a time, only the active farm's station is ever staffed.
- **Everything else stays where it is:** home, farms, sales desk, carry path, toll gate, watchtower.

**Sprites removed**

| Sprite | From |
| --- | --- |
| Storm: thunderclouds, rain, rising flood water | Main spec |
| Gutter: channel and draining water | Main spec |
| Farm states "flooding" and "washed away" | Main spec |
| Sandbags: carried, ring 1, ring 2, ring 3 | Add-ons spec |

**Sprites added**

| Sprite | States |
| --- | --- |
| Bear | Watching, walking, attacking with a torch, fighting, fleeing, standing guard |
| Bull | Standing guard, charging, fighting, walking, attacking with a torch, fleeing |
| Station | Empty yard with sign, staffed, sign variants for bull and bear |
| Fire | Small on a fence, medium on a pile, large on a farm, going out |
| Farm states | Singed (attacking stage), burning (ablaze), ash (burned down), replacing flooding and washed away, for all three farms and the sales desk |
| Fence | Timber carried by a worker, ring 1, ring 2, ring 3, burning section |
| Forest and hills | Static background pieces for the corner |
| Ash post | For the town, with notches |

- **Both animals need both roles,** because of the IOU swap. Six states each covers it.
- **Movement** stays a simple slide with a small bob. The fight is two sprites meeting, a dust cloud, and the losers sliding away.
- **Tone:** cartoon and readable, never gory. Bears and bulls carry torches and knock things over. Nobody is hurt on screen.
- **Art is original.** No characters or styles from any existing game.

## Corrections document by document

Read each section of the other documents with these replacements applied. Sections not listed are unaffected.

**Main spec**

| Section | Correction |
| --- | --- |
| Summary | "shown as a buyer queue, a cash stack, and a flood" becomes "a buyer queue, a cash stack, and a bear attack" |
| Scope, In v1 | "flood with three stages (thunderclouds, rain, rising water), farm washed away" becomes "bear attack with four stages (prowling, attacking, ablaze, burned down)". "Gutter (stop loss)" becomes "Bull station (stop loss)". The watchtower lines are entry, bulls' line, bell, burn-down |
| Scope, Hard limits | "keeps the flood unambiguous" becomes "keeps the attack unambiguous" |
| Scope, Cut list | "Sandbags" becomes "Fences" |
| Player flow | Every "flood takes the farm" becomes "farm burns down". "Dig a gutter" becomes "station bulls". The Live dialog says the farm can be burned down |
| Endings table | Replaced by the Endings table in this document |
| Game mapping | The five rows for flood, thunderclouds, rain, washed away, and gutter are replaced by the stages table and the Bull station section here. The opening rule reads "bears mean danger" |
| Formulas | `flood` is renamed `danger`. Same formula |
| Paper engine | "check bell, gutter, liquidation" becomes "check bell, stop loss, liquidation". Worked example wording follows the example at the end of this document |
| Live engine | "setGutter" becomes "setStopLoss". "derive flood from margin" becomes "derive danger from margin" |
| Scene and UI | Flood edge becomes forest and hills. Sprite rows for storm and gutter are removed, and the Sprites added table here applies. HUD and panel text follows the wording table here |
| Build steps | Step 17 is replaced by step C1 here. Steps 18 and 19 are amended by C2 to C4 |
| Risks, Cut lines | "The flood, cash stack, and buyer queue are never cut" becomes "The bear attack, cash stack, and buyer queue are never cut" |

**Add-ons spec**

| Section | Correction |
| --- | --- |
| Summary table | "Sandbags around the active farm" becomes "Fence around the active farm" |
| Gate toll | "bell, and gutter" becomes "bell, and stop loss" |
| Bandits | "Gutter and bell closes in Paper" becomes "Stop loss and bell closes in Paper" |
| Sandbags | The whole section is replaced by Fences here. Its margin-type table and shared-account note still apply |
| Formulas | `sandbagsUsdc` becomes `addedMarginUsdc`. "flood = 4/13, clouds clear" becomes "danger = 0.3077, bears fall back to prowling" |
| Interface additions | `addSandbags` becomes `addMargin` |
| HUD, Summary, sprites | Sandbags button becomes Build fence. The sandbag sprite row is removed. "Distance to flood" becomes "Distance to burn-down" |
| Build steps | Step 27 builds the fence and attackers falling back, not sandbag rings and water receding |

**Expansion spec**

| Section | Correction |
| --- | --- |
| Wind | "way to the flood" becomes "way to burn-down". "clouds drift fast" is removed. Wind bends flames and smoke when a fire is burning |
| Traps | "Gutter and bell" becomes "Bulls and bell" |
| Extra crew | "the flood comes closer" becomes "the attackers come closer". "leaves the gutter on the wrong side" becomes "leaves the bulls' line on the wrong side" |
| Send part home | "Flood, Paper" and "Flood, Live" become "Danger, Paper" and "Danger, Live" |
| The World, plot table | "Clear sky, clouds, or rain: their flood stage" becomes "No bears, bears prowling, bears attacking, or farm ablaze: their danger stage". A farm making money while ablaze still looks ablaze |
| The World, visiting | "gutter and bell lines" becomes "bulls' line and bell". A visited trader with a stop loss shows a staffed station |
| The World, rules | "weather on every World plot" becomes "the danger stage on every World plot" |
| Town building | "Flood post" becomes "Ash post". "Gutter works" becomes "Bull yard", growing with trades that had a stop loss set. "wash-away" becomes "burn-down" |
| Leaderboards | "Longest dry streak" becomes "Longest safe streak". "wash-aways" becomes "burn-downs" |
| Interface additions | `WorldPlot.flood` becomes `danger`. `washAways` becomes `liquidations`. `gutters` becomes `stopLosses` |
| Stampede | Unchanged. The stampede is a herd of buyers, not bulls, so the two are never confused |

## Names in code

From now on, engines and maths use trading words, and only the scene and UI use game words. The picture for danger has changed three times in two days. With this rule, the next change touches no engine code.

| Wherever the code says | It becomes | Layer |
| --- | --- | --- |
| `fire` or `flood` (the 0 to 1 value) | `danger` | Maths, store |
| `setFirebreak` or `setGutter` | `setStopLoss` | Engine contract |
| Close reason `"firebreak"` or `"gutter"` | `"stopLoss"` | Engine contract |
| Close reason `"burned"`, `"washedAway"`, or similar | `"liquidated"` | Engine contract |
| `addSandbags` | `addMargin` | Engine contract |
| `sandbagsUsdc` | `addedMarginUsdc` | Position |
| `stopDanger` | New | Maths |
| Stage names `smoke`, `flames`, `clouds`, `rain` | `prowling`, `attacking`, `ablaze`, `destroyed`, plus `quiet` | `mapping.ts` only |

- **Left alone:** `setBell`, close reason `"bell"`, `stopPrice`, `takeProfitPrice`, `liqPrice`. They already work.
- **Layer rule:** `engine/` and `math.ts` must not contain the words bear, bull, fire, flood, fence, station, or any other picture word. `mapping.ts` turns numbers into stages, and `game/` and `ui/` turn stages into pictures and text.
- **A test enforces it:** one unit test scans `src/engine/` for those words and fails if it finds any.
- **Saved Paper state** from before the rename loads through a small migration, as in step 17.

## Build steps

Five steps, numbered C1 to C5. They replace or amend existing steps instead of adding a new phase at the end.

| # | Step | Owner | Replaces or amends | Done when |
| --- | --- | --- | --- | --- |
| C1 | Rename to trading words per the Names in code table, add the layer test, migrate saved Paper state. No behaviour change | Claude Code | Replaces main step 17 | Type check, tests, and build pass, and the app runs as before |
| C2 | Design: forest and hills, bear, bull, station, fire sizes, singed, burning, and ash farm states, fence, ash post | Claude Design | Amends main step 18 and the add-ons sprite list | Scene mock and sprite files delivered, with no storm, gutter, or sandbag art |
| C3 | Mapping and maths: `prowling` stage at 0.25, `stopDanger`, attacker and defender chosen by trade side, with unit tests from the worked example | Claude Code | Amends main step 19 | Tests pass, `/debug` shows stage, bear count, and stand-line position as numbers |
| C4 | Scene: attack path, bears by stage, fire growing and shrinking, station empty and staffed, stand line, the fight, both endings, IOU swap. Remove all storm and gutter visuals | Claude Code | Amends main steps 19 and 11 | A 20x Paper trade plays prowling to burned down, and the same trade with bulls ends in `Bulls held the line` |
| C5 | Fence instead of sandbags, UI wording sweep per the wording table, World plot and town wording | Claude Code | Amends add-ons step 27, expansion steps 37 and 41 | No screen in Paper or Live shows flood, storm clouds, gutter, sandbags, goblins, or washed away |

**Order**

- C1 comes first and can run now. It is safe whatever state the scene is in.
- C2 goes to Claude Design together with the farm scene request, as one brief.
- C3 and C4 are built as part of the farm scene swap, not after it. Building the flood first and replacing it would be wasted work.
- C5 runs when the add-ons scene work (step 27) is built.
- If step 17 has already been run, C1 still applies. It renames from `flood` and `gutter` instead of `fire` and `firebreak`.

**Cut order if time runs short**

1. The fight animation. Attackers simply turn and leave when the line holds.
2. The IOU swap art. Use the same sprites with roles swapped and no hills.
3. Fire shrinking smoothly. Fires switch off by stage instead.

Never cut: the empty station with its `No bulls on guard` sign. It is the clearest stop-loss lesson in the game.

## Worked example and open points

Same numbers as the main spec's example, with the new pictures. Produce (long) on gold, 100 USDC, 3 workers (20x), entry 200.00, liquidation 192.00.

| Mark | `danger` | Stage | No bulls on guard | Bulls stationed at 195.00 (`stopDanger` 0.625) |
| --- | --- | --- | --- | --- |
| 199.00 | 0.125 | Quiet | Still forest | Bulls standing on their line |
| 198.00 | 0.25 | Prowling | One bear at the forest edge | Same, bulls watching |
| 196.00 | 0.50 | Attacking | Three bears at the fence, first fires | Same, fires on the fence |
| 195.00 | 0.625 | Attacking | Bears pressing on | Bears reach the line, bulls charge, fires out, trade closes: `Bulls held the line` |
| 194.00 | 0.75 | Ablaze | Farm and pile burning | Never reached |
| 192.00 | 1.00 | Burned down | Ash, cash stack gone | Never reached |
| 197.00, after 196.00 | 0.375 | Prowling | Fires go out, two bears walk back | Same |

**Unit tests to add**

- `stopDanger`: long, entry 200, stop 195, liq 192 gives 0.625. Stop 197.50 gives 0.3125.
- After a 50 USDC fence, liq is 187.00, so the same stop at 195.00 gives `stopDanger` = 5/13 = 0.3846.
- Stage boundaries: 0.2499 is quiet, 0.25 is prowling, 0.5 is attacking, 0.75 is ablaze, 1 is destroyed.
- Side: long gives attackers `bear` and defenders `bull`. Short gives attackers `bull` and defenders `bear`.
- Short example: IOU on gold, entry 200.00, liquidation 208.00, mark 204.00 gives `danger` 0.50, three bulls attacking.

**Open points**

- [ ] IOU trades: keep the swap specified here, or use "bears always attack"? The swap is the default until told otherwise.
- [ ] The prowling stage at 0.25 is new. The old design showed nothing below 0.5. Tune after watching a few real trades.
- [ ] Can a stop loss be attached when the trade opens, so bulls are on guard from the first second? Otherwise they walk out straight after the fill.
- [ ] Has step 17 been run? The answer only changes which names C1 renames from.
