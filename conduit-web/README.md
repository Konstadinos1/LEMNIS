# Conduit Web App

Post-quantum end-to-end encrypted messaging (`PQXDH` + `ML-KEM-768` + Signal Double Ratchet) paired with a non-custodial ERC-4337 Passkey Smart Wallet on Base (`chainId: 8453`), built with zero server-side join key between messaging identity and on-chain addresses.

## Features

- **Real Client-Side PQXDH & Double Ratchet (`src/crypto/pqxdhEngine.ts`)**: X25519 + Ed25519 (`tweetnacl`), FIPS 203 ML-KEM-768 (`@noble/post-quantum`), WebCrypto AES-256-GCM / HKDF-SHA-256 / HMAC-SHA-256, bounded skip queues, and 60-digit iterative SHA-256 Signal Safety Numbers.
- **Blind Relay Wire Inspector (`src/components/ChatView.tsx`)**: Live Alice ↔ Bob workbench showing the exact ciphertext, 12-byte IV, 16-byte authentication tag, and rotating X25519 DH ratchet key transmitted across the relay.
- **ERC-4337 Base Smart Wallet (`src/components/WalletView.tsx`)**: Curated Base allowlist (`USDC`, `EURC`, `WETH`, `cbBTC`), gasless 0x Swap v2 studio backed by Pimlico's 50M gas / 24h budget, inline E2EE swap receipt sharing, and hardened `SmartAccount.execute()` calldata preview.
- **Passkey Recovery & Privacy Isolation (`src/components/SecurityPrivacyView.tsx`)**: Social Recovery Guardians (M-of-N threshold), scoped P-256 session keys, and the Zero-Join-Key architectural boundary matrix.
- **Live Security Audit Lab (`src/components/AuditLabView.tsx`)**: Runs 7 real cryptographic & protocol verification probes directly in the browser.

## Commands

```bash
npm install
npm run dev        # http://localhost:5174
npm run typecheck
npm run build
npm test
```

## Vercel Deployment

Conduit Web is standalone and independent of the LEMNIS workspace (`console/`). To deploy on Vercel, point a Vercel project's **Root Directory** to `conduit-web` with default Vite settings (`npm run build`, output directory `dist`).
