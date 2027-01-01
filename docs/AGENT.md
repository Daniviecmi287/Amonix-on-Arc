# AMONIX Agent

The Agent evaluates markets against a user-defined strategy and either proposes (Copilot) or executes within limits (Autopilot). Everything below marked **published** is real production source in this repository. Execution wiring, schedulers and signing are private.

```mermaid
flowchart LR
  M[Market data] --> E[engine: scoring, momentum, pullback]
  S[Strategy + limits] --> V[strategyValidation / effectiveLimits]
  E --> D[engine/decision]
  V --> D
  D -->|Copilot| P[Proposal for the user]
  D -->|Autopilot| X[execution/policy + authority]
  X --> Q[Private: Circle execution]
  Q --> T[positionTriggers: TP / SL]
```

| Area | Published modules |
| --- | --- |
| Opportunity scoring, Momentum and Pullback | `src/lib/agent/engine/` (`scoring.ts`, `momentum.ts`, `criteria.ts`, `decision.ts`, `discovery.ts`) |
| Strategy configuration and validation | `strategyDraft.ts`, `strategyIntent.ts`, `strategyValidation.ts`, `engine/config.ts` |
| Effective risk limits and sizing | `effectiveLimits.ts`, `starterSizing.ts`, `execution/allocationRoom.ts` |
| Execution policy and authority | `execution/policy.ts`, `execution/authority.ts`, `execution/reservation.ts`, `execution/lifecycle.ts` |
| Position monitoring, TP/SL | `execution/positionTriggers.ts`, `execution/realtime/positionSignal.ts`, `positionIndex.ts` |

**Not published:** scheduler and smoke tooling, Live execution wiring, provider integrations, AI Ask tooling and prompts, account and Circle handling.

Tested in `tests/agent.test.ts` (take-profit and stop-loss triggers on a synthetic position). A full decision walkthrough on synthetic market data is not yet included.
