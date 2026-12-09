import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { runConduitSecurityProbes } from '../crypto/pqxdhEngine';
import { bootstrapLivePqxdhSession, sendEncryptedChatMessage } from '../runtime/chatSession';
import { buildErc4337TransferPreview } from '../runtime/erc4337Preview';
import { BASE_TOKENS, computeBaseSwapQuote } from '../runtime/walletEngine';

afterEach(() => {
  cleanup();
  window.location.hash = '#/';
});

describe('Conduit cryptographic engine & ERC-4337 helpers', () => {
  it('test_pqxdh_all_seven_live_security_probes_pass', async () => {
    const probes = await runConduitSecurityProbes();
    expect(probes).toHaveLength(7);
    for (const probe of probes) {
      expect(probe.passed, `${probe.id}: ${probe.detail}`).toBe(true);
    }
  });

  it('test_live_double_ratchet_rotates_dh_key_across_bidirectional_turns', async () => {
    const session = await bootstrapLivePqxdhSession();
    expect(session.messages).toHaveLength(2);
    expect(session.safetyNumber).toHaveLength(60);

    const aliceDhBefore = session.messages[0].wire.dhPubB64;
    const bobDh = session.messages[1].wire.dhPubB64;
    expect(aliceDhBefore).not.toBe(bobDh);

    const next = await sendEncryptedChatMessage(session, 'alice', {
      kind: 'text',
      text: 'Ratchet turn verification',
    });
    expect(next.messages).toHaveLength(3);
    expect(next.messages[2].payload.text).toBe('Ratchet turn verification');
    expect(next.messages[2].wire.dhPubB64).not.toBe(aliceDhBefore);
  });

  it('test_erc4337_transfer_wraps_erc20_call_inside_smart_account_execute', () => {
    const usdc = BASE_TOKENS[0];
    const preview = buildErc4337TransferPreview(usdc, '0x4E19c42A68b07bD18f62D35c2495A7E9113082B1', 12.5);
    expect(preview.outerExecuteCalldata.startsWith('0xb61d27f6')).toBe(true);
    expect(preview.innerTransferCalldata.startsWith('0xa9059cbb')).toBe(true);
    expect(preview.amountBaseUnits).toBe(12_500_000n);
  });

  it('test_swap_quote_rejects_same_token_and_out_of_range_slippage', () => {
    expect(() => computeBaseSwapQuote('USDC', 'USDC', 100, 50)).toThrow(/must differ/i);
    expect(() => computeBaseSwapQuote('USDC', 'WETH', 0, 50)).toThrow(/greater than zero/i);
    expect(() => computeBaseSwapQuote('USDC', 'WETH', 100, 999)).toThrow(/1–500 bps/i);
  });
});

describe('Conduit Web App end-to-end UI workflows', () => {
  it('test_user_navigates_overview_chat_wallet_security_and_audit_lab', async () => {
    render(<App />);
    expect(screen.getByText(/Private messaging and gasless Base wallets/i)).toBeInTheDocument();

    // Switch to E2EE Chat and send a real encrypted message
    fireEvent.click(screen.getAllByRole('button', { name: /E2EE Chat/i })[0]);
    await waitFor(() => expect(screen.getByText(/Alice ↔ Bob · Live PQXDH Thread/i)).toBeInTheDocument());

    const input = screen.getByLabelText('Message text');
    fireEvent.change(input, { target: { value: 'Hello over ML-KEM-768!' } });
    fireEvent.click(screen.getByRole('button', { name: /Encrypt & Send/i }));

    await waitFor(() => expect(screen.getByText('Hello over ML-KEM-768!')).toBeInTheDocument());
    expect(screen.getByLabelText('Encrypted wire payload')).toHaveTextContent('"plaintext_visible_to_relay": false');

    // Switch to Smart Wallet and execute a gasless 0x swap
    fireEvent.click(screen.getAllByRole('button', { name: /Smart Wallet/i })[0]);
    expect(screen.getByText(/0x Swap v2 on Base/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sign with Passkey & Execute Swap/i }));
    expect(screen.getByText(/Swapped 250\.00 USDC/i)).toBeInTheDocument();

    // Switch to Passkey & Privacy and inspect Guardians + Zero-Join Matrix
    fireEvent.click(screen.getAllByRole('button', { name: /Passkey & Privacy/i })[0]);
    expect(screen.getByText(/Zero-Join-Key Separation Matrix/i)).toBeInTheDocument();

    // Switch to Security Audit Lab and verify all 7 live probes pass
    fireEvent.click(screen.getAllByRole('button', { name: /Security Audit/i })[0]);
    await waitFor(() => expect(screen.getByText('7 / 7 Passed')).toBeInTheDocument());
  });
});
