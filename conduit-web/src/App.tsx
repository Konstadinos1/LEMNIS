import { useCallback, useEffect, useState } from 'react';
import { AuditLabView } from './components/AuditLabView';
import { ChatView } from './components/ChatView';
import { LandingView } from './components/LandingView';
import { SecurityPrivacyView } from './components/SecurityPrivacyView';
import { TopNav, type ConduitRoute } from './components/TopNav';
import { WalletView } from './components/WalletView';
import { toHex } from './crypto/pqxdhEngine';
import {
  bootstrapLivePqxdhSession,
  sendEncryptedChatMessage,
  type ChatParticipant,
  type LivePqxdhState,
} from './runtime/chatSession';
import {
  ESTIMATED_SWAP_GAS,
  ESTIMATED_TRANSFER_GAS,
  computeBaseSwapQuote,
  createInitialWalletState,
  randomTxHash,
  type BaseToken,
  type SwapReceipt,
  type WalletState,
} from './runtime/walletEngine';

const VALID_ROUTES: readonly ConduitRoute[] = ['overview', 'chat', 'wallet', 'security', 'audit'];
const ONE_DAY_MS = 86_400_000;

function readHashRoute(): ConduitRoute {
  const cleaned = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if ((VALID_ROUTES as readonly string[]).includes(cleaned)) {
    return cleaned as ConduitRoute;
  }
  return 'overview';
}

function randomShortKey(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = toHex(bytes);
  return `0x04${hex.slice(0, 6)}…${hex.slice(6)} (P-256)`;
}

export function App() {
  const [route, setRoute] = useState<ConduitRoute>(() => readHashRoute());
  const [wallet, setWallet] = useState<WalletState>(() => createInitialWalletState());
  const [chatSession, setChatSession] = useState<LivePqxdhState | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);

  const navigate = useCallback((nextRoute: ConduitRoute) => {
    setRoute(nextRoute);
    const targetHash = nextRoute === 'overview' ? '#/' : `#/${nextRoute}`;
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
  }, []);

  useEffect(() => {
    const onHashChange = () => setRoute(readHashRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    let active = true;
    const initialReceipt = wallet.receipts[0];
    bootstrapLivePqxdhSession(initialReceipt)
      .then((session) => {
        if (active) setChatSession(session);
      })
      .catch((err) => {
        if (active) setBootError(err instanceof Error ? err.message : 'Failed to bootstrap PQXDH session');
      });
    return () => {
      active = false;
    };
    // Run once on initial mount with the initial wallet receipt
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSendMessage = useCallback(
    async (sender: ChatParticipant, text: string) => {
      if (!chatSession) throw new Error('PQXDH session not ready');
      const next = await sendEncryptedChatMessage(chatSession, sender, { kind: 'text', text });
      setChatSession(next);
    },
    [chatSession],
  );

  const handleShareReceipt = useCallback(
    async (sender: ChatParticipant, receipt: SwapReceipt) => {
      if (!chatSession) throw new Error('PQXDH session not ready');
      const next = await sendEncryptedChatMessage(chatSession, sender, {
        kind: 'swap_receipt',
        text: `Verified Base gasless swap receipt (${receipt.sellSymbol} → ${receipt.buySymbol}).`,
        receipt,
      });
      setChatSession(next);
    },
    [chatSession],
  );

  const handleShareReceiptFromWallet = useCallback(
    async (receipt: SwapReceipt) => {
      await handleShareReceipt('alice', receipt);
      navigate('chat');
    },
    [handleShareReceipt, navigate],
  );

  const handleRekeySession = useCallback(async () => {
    const fresh = await bootstrapLivePqxdhSession(wallet.receipts[0]);
    setChatSession(fresh);
  }, [wallet.receipts]);

  const handleExecuteSwap = useCallback(
    (
      sellSymbol: BaseToken['symbol'],
      buySymbol: BaseToken['symbol'],
      sellAmount: number,
      slippageBps: number,
    ): SwapReceipt => {
      const quote = computeBaseSwapQuote(sellSymbol, buySymbol, sellAmount, slippageBps);
      const buyDecimals = buySymbol === 'USDC' || buySymbol === 'EURC' ? 2 : 6;
      const sellDecimals = sellSymbol === 'USDC' || sellSymbol === 'EURC' ? 2 : 5;
      const receipt: SwapReceipt = {
        txHash: randomTxHash(),
        sellSymbol,
        buySymbol,
        sellAmount: sellAmount.toFixed(sellDecimals),
        buyAmount: quote.buyAmount.toFixed(buyDecimals),
        usdValue: quote.usdValue,
        gasSponsored: ESTIMATED_SWAP_GAS,
        timestamp: Date.now(),
      };

      setWallet((prev) => ({
        ...prev,
        balances: {
          ...prev.balances,
          [sellSymbol]: Math.max(0, prev.balances[sellSymbol] - sellAmount),
          [buySymbol]: prev.balances[buySymbol] + quote.buyAmount,
        },
        gasUsed24h: prev.gasUsed24h + ESTIMATED_SWAP_GAS,
        receipts: [receipt, ...prev.receipts],
      }));
      return receipt;
    },
    [],
  );

  const handleExecuteTransfer = useCallback(
    (tokenSymbol: BaseToken['symbol'], _recipient: string, amount: number): `0x${string}` => {
      const txHash = randomTxHash();
      setWallet((prev) => ({
        ...prev,
        balances: {
          ...prev.balances,
          [tokenSymbol]: Math.max(0, prev.balances[tokenSymbol] - amount),
        },
        gasUsed24h: prev.gasUsed24h + ESTIMATED_TRANSFER_GAS,
      }));
      return txHash;
    },
    [],
  );

  const handleAddGuardian = useCallback((label: string, address: string) => {
    setWallet((prev) => ({
      ...prev,
      guardians: [
        ...prev.guardians,
        { id: `g-${Date.now()}`, label, address, addedAt: Date.now(), active: true },
      ],
    }));
  }, []);

  const handleToggleGuardian = useCallback((id: string) => {
    setWallet((prev) => {
      const nextGuardians = prev.guardians.map((g) => (g.id === id ? { ...g, active: !g.active } : g));
      const activeCount = Math.max(1, nextGuardians.filter((g) => g.active).length);
      return {
        ...prev,
        guardians: nextGuardians,
        recoveryThreshold: Math.min(prev.recoveryThreshold, activeCount),
      };
    });
  }, []);

  const handleUpdateThreshold = useCallback((nextThreshold: number) => {
    setWallet((prev) => ({ ...prev, recoveryThreshold: nextThreshold }));
  }, []);

  const handleCreateSessionKey = useCallback((label: string, dailyLimitUsd: number) => {
    setWallet((prev) => ({
      ...prev,
      sessionKeys: [
        {
          id: `sk-${Date.now()}`,
          label,
          publicKeyShort: randomShortKey(),
          dailyLimitUsd,
          spentTodayUsd: 0,
          allowedScope: '0x Permit2 Swap · Base Allowlist only',
          expiresAt: Date.now() + ONE_DAY_MS,
          revoked: false,
        },
        ...prev.sessionKeys,
      ],
    }));
  }, []);

  const handleRevokeSessionKey = useCallback((id: string) => {
    setWallet((prev) => ({
      ...prev,
      sessionKeys: prev.sessionKeys.map((k) => (k.id === id ? { ...k, revoked: true } : k)),
    }));
  }, []);

  const safetyNumberPreview = chatSession
    ? `${chatSession.safetyNumber.slice(0, 5)} ${chatSession.safetyNumber.slice(5, 10)} ${chatSession.safetyNumber.slice(10, 15)} …`
    : 'Negotiating ML-KEM-768…';

  return (
    <div>
      <TopNav
        activeRoute={route}
        onNavigate={navigate}
        verifiedMessagesCount={chatSession?.messages.length ?? 0}
      />

      {bootError && (
        <div className="container" style={{ marginTop: 18 }}>
          <div className="callout callout-danger">{bootError}</div>
        </div>
      )}

      {route === 'overview' && (
        <LandingView onNavigate={navigate} safetyNumberPreview={safetyNumberPreview} />
      )}
      {route === 'chat' && (
        <ChatView
          session={chatSession}
          latestReceipt={wallet.receipts[0] ?? null}
          onSendMessage={handleSendMessage}
          onShareReceipt={handleShareReceipt}
          onRekeySession={handleRekeySession}
        />
      )}
      {route === 'wallet' && (
        <WalletView
          wallet={wallet}
          onExecuteSwap={handleExecuteSwap}
          onExecuteTransfer={handleExecuteTransfer}
          onShareReceiptInChat={handleShareReceiptFromWallet}
        />
      )}
      {route === 'security' && (
        <SecurityPrivacyView
          wallet={wallet}
          aliceFingerprint={chatSession?.alice.fingerprint ?? 'initializing…'}
          onAddGuardian={handleAddGuardian}
          onToggleGuardian={handleToggleGuardian}
          onUpdateThreshold={handleUpdateThreshold}
          onCreateSessionKey={handleCreateSessionKey}
          onRevokeSessionKey={handleRevokeSessionKey}
        />
      )}
      {route === 'audit' && <AuditLabView />}

      <footer className="footer">
        <div className="container row-between">
          <span>Conduit Protocol · Signal PQXDH (ML-KEM-768 + Double Ratchet) &amp; ERC-4337 Base Smart Accounts</span>
          <span className="mono">Zero Server-Side Join Key · Non-Custodial</span>
        </div>
      </footer>
    </div>
  );
}
