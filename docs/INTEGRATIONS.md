# Circle and Arc integrations

AMONIX is an onchain wallet on **Arc Testnet** using **Circle** infrastructure (User-Controlled Wallets with Passkey/PIN authorization).

| Concern | Published here | Private |
| --- | --- | --- |
| Network and token definitions | `src/lib/arc/`, `src/lib/tokens/` | RPC credentials |
| Circle types and constants | `src/lib/circle/` | Circle API access, entity secret, challenge signing |
| Transaction preparation and validation | `src/lib/validation/`, `src/lib/pay/`, `src/lib/swap/` | Authorization and submission |
| Wallet tracking calculations | `src/lib/tracking/` | Data providers |

```mermaid
flowchart LR
  UI[App UI] --> L[Published pure logic]
  UI --> API[Private API routes]
  API --> C[Circle wallets and challenges]
  C --> A[Arc Testnet]
```

Execution boundary: the public source prepares and validates values; authorization and submission happen only in private services. Swap routing uses third-party providers and community Arc Testnet pools are not Circle infrastructure.
