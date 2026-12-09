import { ArrowDownUp, CheckCircle2, Fingerprint, Fuel, Send, Share2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { buildErc4337TransferPreview, type Erc4337CalldataPreview } from '../runtime/erc4337Preview';
import {
  BASE_CHAIN_ID,
  BASE_TOKENS,
  DAILY_GAS_CAP,
  ESTIMATED_SWAP_GAS,
  ESTIMATED_TRANSFER_GAS,
  computeBaseSwapQuote,
  type BaseToken,
  type SwapQuoteResult,
  type SwapReceipt,
  type WalletState,
} from '../runtime/walletEngine';

interface WalletViewProps {
  wallet: WalletState;
  onExecuteSwap: (
    sellSymbol: BaseToken['symbol'],
    buySymbol: BaseToken['symbol'],
    sellAmount: number,
    slippageBps: number,
  ) => SwapReceipt;
  onExecuteTransfer: (tokenSymbol: BaseToken['symbol'], recipient: string, amount: number) => `0x${string}`;
  onShareReceiptInChat: (receipt: SwapReceipt) => Promise<void>;
}

const SLIPPAGE_OPTIONS = [25, 50, 100] as const;
const DEFAULT_RECIPIENT = '0x4E19c42A68b07bD18f62D35c2495A7E9113082B1';

function computePortfolioUsd(wallet: WalletState): number {
  return BASE_TOKENS.reduce((sum, token) => sum + wallet.balances[token.symbol] * token.usdPrice, 0);
}

function formatTokenQty(value: number, symbol: BaseToken['symbol']): string {
  const digits = symbol === 'USDC' || symbol === 'EURC' ? 2 : 5;
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: digits });
}

export function WalletView({
  wallet,
  onExecuteSwap,
  onExecuteTransfer,
  onShareReceiptInChat,
}: WalletViewProps) {
  const [studioTab, setStudioTab] = useState<'swap' | 'send'>('swap');
  const [sellSymbol, setSellSymbol] = useState<BaseToken['symbol']>('USDC');
  const [buySymbol, setBuySymbol] = useState<BaseToken['symbol']>('WETH');
  const [sellInput, setSellInput] = useState('250');
  const [slippageBps, setSlippageBps] = useState<number>(50);
  const [sendSymbol, setSendSymbol] = useState<BaseToken['symbol']>('USDC');
  const [sendRecipient, setSendRecipient] = useState(DEFAULT_RECIPIENT);
  const [sendInput, setSendInput] = useState('50');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const portfolioUsd = computePortfolioUsd(wallet);
  const gasUsedPct = Math.min(100, (wallet.gasUsed24h / DAILY_GAS_CAP) * 100);
  const remainingGas = Math.max(0, DAILY_GAS_CAP - wallet.gasUsed24h);

  const parsedSell = Number.parseFloat(sellInput);
  let swapQuote: SwapQuoteResult | null = null;
  let quoteError: string | null = null;
  if (Number.isFinite(parsedSell) && parsedSell > 0) {
    try {
      swapQuote = computeBaseSwapQuote(sellSymbol, buySymbol, parsedSell, slippageBps);
    } catch (err) {
      quoteError = err instanceof Error ? err.message : 'Unable to quote swap';
    }
  }

  const parsedSend = Number.parseFloat(sendInput);
  const sendToken = BASE_TOKENS.find((t) => t.symbol === sendSymbol)!;
  let calldataPreview: Erc4337CalldataPreview | null = null;
  let sendPreviewError: string | null = null;
  if (sendRecipient.trim()) {
    try {
      calldataPreview = buildErc4337TransferPreview(sendToken, sendRecipient, parsedSend);
    } catch (err) {
      sendPreviewError = err instanceof Error ? err.message : 'Invalid transfer inputs';
    }
  }

  function handleSwapSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (!Number.isFinite(parsedSell) || parsedSell <= 0) throw new Error('Enter a valid sell amount');
      if (parsedSell > wallet.balances[sellSymbol]) throw new Error(`Insufficient ${sellSymbol} balance`);
      if (wallet.gasUsed24h + ESTIMATED_SWAP_GAS > DAILY_GAS_CAP) {
        throw new Error('Daily Pimlico gas sponsorship limit reached (fail-closed)');
      }
      const receipt = onExecuteSwap(sellSymbol, buySymbol, parsedSell, slippageBps);
      setStatusMessage(
        `Swapped ${receipt.sellAmount} ${receipt.sellSymbol} → ${receipt.buyAmount} ${receipt.buySymbol} (0 ETH gas · tx ${receipt.txHash.slice(0, 12)}…)`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Swap failed');
    }
  }

  function handleSendSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (!calldataPreview) throw new Error(sendPreviewError ?? 'Invalid transfer details');
      if (parsedSend > wallet.balances[sendSymbol]) throw new Error(`Insufficient ${sendSymbol} balance`);
      if (wallet.gasUsed24h + ESTIMATED_TRANSFER_GAS > DAILY_GAS_CAP) {
        throw new Error('Daily Pimlico gas sponsorship limit reached (fail-closed)');
      }
      const txHash = onExecuteTransfer(sendSymbol, sendRecipient, parsedSend);
      setStatusMessage(
        `Executed SmartAccount.execute() transfer of ${parsedSend} ${sendSymbol} (tx ${txHash.slice(0, 12)}…)`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Transfer failed');
    }
  }

  return (
    <main className="page-section">
      <div className="container stack-lg">
        <section className="vault-card stack-md">
          <div className="row-between">
            <div className="stack-sm">
              <div className="row-wrap">
                <span className="badge badge-teal">ERC-4337 v0.7 · BASE ({BASE_CHAIN_ID})</span>
                <span className="badge badge-brass">
                  <Fingerprint size={12} />
                  <span>Passkey {wallet.passkeyCredentialId}</span>
                </span>
              </div>
              <div className="mono" style={{ fontSize: 13, color: 'var(--ink-on-vault-muted)' }}>
                Smart Account: {wallet.smartAccountAddress}
              </div>
            </div>

            <div style={{ textAlign: 'right' }}>
              <div className="mono" style={{ fontSize: 11, color: 'var(--ink-on-vault-muted)' }}>
                TOTAL VAULT BALANCE
              </div>
              <div className="tabular" style={{ fontFamily: 'var(--font-display)', fontSize: 34, fontWeight: 700 }}>
                ${portfolioUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          <div className="stack-sm">
            <div className="row-between" style={{ fontSize: 12.5 }}>
              <span className="row-wrap" style={{ color: 'var(--ink-on-vault-muted)' }}>
                <Fuel size={14} />
                <span>Pimlico Verifying Paymaster · 24h Gas Sponsorship Budget</span>
              </span>
              <span className="mono tabular" style={{ color: 'var(--ink-on-vault)' }}>
                {wallet.gasUsed24h.toLocaleString()} / {DAILY_GAS_CAP.toLocaleString()} gas ({(100 - gasUsedPct).toFixed(1)}% left ·{' '}
                {remainingGas.toLocaleString()} remaining)
              </span>
            </div>
            <div className="progress-track" aria-label="Daily gas budget usage">
              <div className="progress-fill" style={{ width: `${Math.max(2, gasUsedPct)}%` }} />
            </div>
          </div>
        </section>

        {statusMessage && (
          <div className="callout callout-emerald">
            <CheckCircle2 size={17} />
            <span>{statusMessage}</span>
          </div>
        )}
        {errorMessage && <div className="callout callout-danger">{errorMessage}</div>}

        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div className="stack-lg">
            <section className="sheet">
              <div className="sheet-pad row-between" style={{ paddingBottom: 14 }}>
                <div>
                  <span className="eyebrow" style={{ marginBottom: 4 }}>
                    CURATED BASE ALLOWLIST
                  </span>
                  <h2 style={{ fontSize: 20 }}>Vault Balances</h2>
                </div>
                <span className="badge badge-neutral">4 Verified Contracts</span>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Asset</th>
                      <th className="num">Balance</th>
                      <th className="num">Price</th>
                      <th className="num">USD Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {BASE_TOKENS.map((token) => {
                      const qty = wallet.balances[token.symbol];
                      const usd = qty * token.usdPrice;
                      return (
                        <tr key={token.symbol}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{token.symbol}</div>
                            <div className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
                              {token.address.slice(0, 10)}…{token.address.slice(-4)}
                            </div>
                          </td>
                          <td className="num">{formatTokenQty(qty, token.symbol)}</td>
                          <td className="num">${token.usdPrice.toLocaleString()}</td>
                          <td className="num" style={{ fontWeight: 600 }}>
                            ${usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="sheet sheet-pad stack-md">
              <div className="row-between">
                <div>
                  <span className="eyebrow" style={{ marginBottom: 4 }}>
                    SIGNED USEROPERATION RECEIPTS
                  </span>
                  <h2 style={{ fontSize: 20 }}>Recent Gasless Swaps</h2>
                </div>
                <span className="badge badge-teal tabular">{wallet.receipts.length} recorded</span>
              </div>

              <div className="stack-sm">
                {wallet.receipts.map((receipt) => (
                  <div key={receipt.txHash} className="recessed row-between">
                    <div className="stack-sm" style={{ gap: 2 }}>
                      <div className="mono" style={{ fontWeight: 600, fontSize: 13 }}>
                        {receipt.sellAmount} {receipt.sellSymbol} → {receipt.buyAmount} {receipt.buySymbol}
                      </div>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        tx {receipt.txHash.slice(0, 14)}… · ${receipt.usdValue.toFixed(2)} · 0 ETH gas
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void onShareReceiptInChat(receipt)}
                    >
                      <Share2 size={14} />
                      <span>Share in E2EE Chat</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="sheet sheet-pad stack-md">
            <div className="row-between">
              <div>
                <span className="eyebrow" style={{ marginBottom: 4 }}>
                  GASLESS EXECUTION STUDIO
                </span>
                <h2 style={{ fontSize: 20 }}>
                  {studioTab === 'swap' ? '0x Swap v2 on Base' : 'ERC-4337 SmartAccount.execute()'}
                </h2>
              </div>

              <div className="segmented" role="tablist" aria-label="Wallet action mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={studioTab === 'swap'}
                  className={`segmented-btn ${studioTab === 'swap' ? 'active' : ''}`}
                  onClick={() => setStudioTab('swap')}
                >
                  Gasless Swap
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={studioTab === 'send'}
                  className={`segmented-btn ${studioTab === 'send' ? 'active' : ''}`}
                  onClick={() => setStudioTab('send')}
                >
                  ERC-4337 Send
                </button>
              </div>
            </div>

            {studioTab === 'swap' ? (
              <form onSubmit={handleSwapSubmit} className="stack-md">
                <div className="grid-2">
                  <div>
                    <label className="field-label" htmlFor="sell-token">
                      Sell Token (Allowlist)
                    </label>
                    <select
                      id="sell-token"
                      className="select"
                      value={sellSymbol}
                      onChange={(e) => setSellSymbol(e.target.value as BaseToken['symbol'])}
                    >
                      {BASE_TOKENS.map((t) => (
                        <option key={t.symbol} value={t.symbol}>
                          {t.symbol} (Bal: {formatTokenQty(wallet.balances[t.symbol], t.symbol)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="field-label" htmlFor="buy-token">
                      Buy Token (Allowlist)
                    </label>
                    <select
                      id="buy-token"
                      className="select"
                      value={buySymbol}
                      onChange={(e) => setBuySymbol(e.target.value as BaseToken['symbol'])}
                    >
                      {BASE_TOKENS.map((t) => (
                        <option key={t.symbol} value={t.symbol}>
                          {t.symbol} ({t.name})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div className="row-between">
                    <label className="field-label" htmlFor="sell-amount">
                      Sell Amount ({sellSymbol})
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ padding: '2px 8px', fontSize: 11.5 }}
                      onClick={() => setSellInput(String(wallet.balances[sellSymbol]))}
                    >
                      Max: {formatTokenQty(wallet.balances[sellSymbol], sellSymbol)}
                    </button>
                  </div>
                  <input
                    id="sell-amount"
                    type="number"
                    step="any"
                    min="0"
                    className="input mono"
                    value={sellInput}
                    onChange={(e) => setSellInput(e.target.value)}
                  />
                </div>

                <div>
                  <span className="field-label">Slippage Protection (bps)</span>
                  <div className="segmented">
                    {SLIPPAGE_OPTIONS.map((bps) => (
                      <button
                        key={bps}
                        type="button"
                        className={`segmented-btn ${slippageBps === bps ? 'active' : ''}`}
                        onClick={() => setSlippageBps(bps)}
                      >
                        {(bps / 100).toFixed(2)}% ({bps} bps)
                      </button>
                    ))}
                  </div>
                </div>

                {quoteError && <div className="callout callout-brass">{quoteError}</div>}

                {swapQuote && (
                  <div className="recessed stack-sm">
                    <div className="row-between">
                      <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>Estimated Output</span>
                      <strong className="mono tabular">
                        {formatTokenQty(swapQuote.buyAmount, swapQuote.buyToken.symbol)} {swapQuote.buyToken.symbol}
                      </strong>
                    </div>
                    <div className="row-between">
                      <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>Minimum Received</span>
                      <span className="mono tabular" style={{ fontSize: 13 }}>
                        {formatTokenQty(swapQuote.minBuyAmount, swapQuote.buyToken.symbol)} {swapQuote.buyToken.symbol}
                      </span>
                    </div>
                    <div className="row-between">
                      <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>0x Routing Spread (15 bps)</span>
                      <span className="mono tabular" style={{ fontSize: 13 }}>
                        ${swapQuote.feeUsd.toFixed(2)}
                      </span>
                    </div>
                    <div className="row-between">
                      <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>Gas Fee (Pimlico Paymaster)</span>
                      <span className="badge badge-emerald">0.00 ETH · Sponsored ({swapQuote.estimatedGas.toLocaleString()} gas)</span>
                    </div>
                  </div>
                )}

                <button type="submit" className="btn btn-accent" disabled={!swapQuote}>
                  <ArrowDownUp size={16} />
                  <span>Sign with Passkey &amp; Execute Swap</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleSendSubmit} className="stack-md">
                <div className="grid-2">
                  <div>
                    <label className="field-label" htmlFor="send-token">
                      Allowlist Asset
                    </label>
                    <select
                      id="send-token"
                      className="select"
                      value={sendSymbol}
                      onChange={(e) => setSendSymbol(e.target.value as BaseToken['symbol'])}
                    >
                      {BASE_TOKENS.map((t) => (
                        <option key={t.symbol} value={t.symbol}>
                          {t.symbol} (Bal: {formatTokenQty(wallet.balances[t.symbol], t.symbol)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="field-label" htmlFor="send-amount">
                      Amount ({sendSymbol})
                    </label>
                    <input
                      id="send-amount"
                      type="number"
                      step="any"
                      min="0"
                      className="input mono"
                      value={sendInput}
                      onChange={(e) => setSendInput(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <label className="field-label" htmlFor="send-recipient">
                    Recipient Base Address (0x…)
                  </label>
                  <input
                    id="send-recipient"
                    type="text"
                    className="input mono"
                    value={sendRecipient}
                    onChange={(e) => setSendRecipient(e.target.value)}
                  />
                </div>

                {sendPreviewError && <div className="callout callout-brass">{sendPreviewError}</div>}

                {calldataPreview && (
                  <div className="stack-sm">
                    <span className="eyebrow" style={{ marginBottom: 0 }}>
                      HARDENED USEROP CALLDATA (SMARTACCOUNT.EXECUTE)
                    </span>
                    <pre className="code-panel">
                      {JSON.stringify(
                        {
                          userOp_sender: wallet.smartAccountAddress,
                          outer_call: 'execute(address dest, uint256 value, bytes func)',
                          dest_token: calldataPreview.tokenAddress,
                          inner_call: `ERC20.transfer(${calldataPreview.recipient.slice(0, 12)}…, ${calldataPreview.amountBaseUnits.toString()})`,
                          outer_calldata_prefix: `${calldataPreview.outerExecuteCalldata.slice(0, 52)}…`,
                          sender_binding_enforced: true,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                )}

                <button type="submit" className="btn btn-primary" disabled={!calldataPreview}>
                  <Send size={15} />
                  <span>Sponsor &amp; Broadcast ERC-4337 Transfer</span>
                </button>
              </form>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
