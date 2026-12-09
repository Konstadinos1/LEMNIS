/**
 * Deterministic ERC-4337 v0.7 SmartAccount.execute(token, 0, ERC20.transfer(to, amount))
 * ABI encoder & validator for the Conduit Web Smart Wallet preview.
 * Mirrors the hardened backend encoding in conduit-backend/api/src/routes/wallet.ts.
 */

import type { BaseToken } from './walletEngine';

const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const ERC20_TRANSFER_SELECTOR = 'a9059cbb'; // transfer(address,uint256)
const SMART_ACCOUNT_EXECUTE_SELECTOR = 'b61d27f6'; // execute(address,uint256,bytes)
const WORD_HEX_LEN = 64;

export interface Erc4337CalldataPreview {
  tokenAddress: `0x${string}`;
  recipient: `0x${string}`;
  amountBaseUnits: bigint;
  innerTransferCalldata: `0x${string}`;
  outerExecuteCalldata: `0x${string}`;
}

function padHex32(hexWithoutPrefix: string): string {
  return hexWithoutPrefix.toLowerCase().padStart(WORD_HEX_LEN, '0');
}

function toBaseUnits(amount: number, decimals: number): bigint {
  const scaled = Math.round(amount * 10 ** Math.min(decimals, 6));
  const multiplier = decimals > 6 ? 10n ** BigInt(decimals - 6) : 1n;
  return BigInt(scaled) * multiplier;
}

export function isValidEvmAddress(value: string): value is `0x${string}` {
  return EVM_ADDRESS_PATTERN.test(value.trim());
}

export function buildErc4337TransferPreview(
  token: BaseToken,
  recipient: string,
  amount: number,
): Erc4337CalldataPreview {
  const trimmed = recipient.trim();
  if (!isValidEvmAddress(trimmed)) {
    throw new Error('Recipient must be a valid 20-byte 0x EVM address');
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Transfer amount must be greater than zero');
  }

  const amountBaseUnits = toBaseUnits(amount, token.decimals);
  if (amountBaseUnits <= 0n) {
    throw new Error('Transfer amount rounds to zero base units');
  }

  const innerBody = `${padHex32(trimmed.slice(2))}${padHex32(amountBaseUnits.toString(16))}`;
  const innerTransferCalldata = `0x${ERC20_TRANSFER_SELECTOR}${innerBody}` as `0x${string}`;
  const innerBytesLen = (innerTransferCalldata.length - 2) / 2;
  const innerPadded = innerTransferCalldata.slice(2).padEnd(Math.ceil((innerTransferCalldata.length - 2) / WORD_HEX_LEN) * WORD_HEX_LEN, '0');

  // ABI encoding for execute(address dest, uint256 value, bytes func)
  const destWord = padHex32(token.address.slice(2));
  const valueWord = padHex32('0');
  const bytesOffsetWord = padHex32((96).toString(16));
  const bytesLenWord = padHex32(innerBytesLen.toString(16));
  const outerExecuteCalldata = `0x${SMART_ACCOUNT_EXECUTE_SELECTOR}${destWord}${valueWord}${bytesOffsetWord}${bytesLenWord}${innerPadded}` as `0x${string}`;

  return {
    tokenAddress: token.address,
    recipient: trimmed,
    amountBaseUnits,
    innerTransferCalldata,
    outerExecuteCalldata,
  };
}
