import { env } from '../../config/env.js';

import { PaymentGatewayError } from './payment.gateway.service.js';

import type { PaymentAttemptDocument } from './payment.types.js';

const QUERY_TIMEOUT_MS = 20_000;

type GatewayTransactionStatus = 'VALID' | 'VALIDATED' | 'PENDING' | 'FAILED' | 'UNKNOWN';

type QueryMethod = 'sessionkey' | 'tran_id';

interface GatewayTransactionRecord {
  APIConnect?: unknown;
  status?: unknown;
  sessionkey?: unknown;
  tran_id?: unknown;
  val_id?: unknown;
  bank_tran_id?: unknown;
  currency_type?: unknown;
  currency_amount?: unknown;
  value_a?: unknown;
  value_b?: unknown;
  value_c?: unknown;
  risk_level?: unknown;
  tran_date?: unknown;
}

interface GatewayTransactionQueryResponse extends GatewayTransactionRecord {
  no_of_trans_found?: unknown;
  element?: unknown;
}

export interface GatewayTransactionQueryResult {
  found: boolean;
  ambiguous: boolean;
  queryMethod: QueryMethod;
  matchingRecordCount: number;
  status: GatewayTransactionStatus | null;
  transactionId: string | null;
  validationId: string | null;
  bankTransactionId: string | null;
  currency: string | null;
  amount: number | null;
  riskLevel: 0 | 1 | null;
  transactionDate: string | null;
  identityMatches: boolean;
  amountMatches: boolean;
  currencyMatches: boolean;
  referencesMatch: boolean;
  matches: boolean;
  mismatchReasons: string[];
}

function getQueryApiUrl(): string {
  return env.SSLCOMMERZ_MODE === 'live'
    ? 'https://securepay.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php'
    : 'https://sandbox.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php';
}

function toRecord(value: unknown): GatewayTransactionRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  return value as GatewayTransactionRecord;
}

function getString(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return null;
  }

  return value.trim();
}

function getStatus(value: unknown): GatewayTransactionStatus {
  const status = getString(value)?.toUpperCase();

  if (status === 'VALID' || status === 'VALIDATED' || status === 'PENDING' || status === 'FAILED') {
    return status;
  }

  return 'UNKNOWN';
}

function getRiskLevel(value: unknown): 0 | 1 | null {
  if (value === 0 || value === '0') {
    return 0;
  }

  if (value === 1 || value === '1') {
    return 1;
  }

  return null;
}

function moneyToCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100);
}

function getAmount(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }

  const amount = Number(value);

  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function createNotFoundResult(
  queryMethod: QueryMethod,
  reason: string,
): GatewayTransactionQueryResult {
  return {
    found: false,
    ambiguous: false,
    queryMethod,
    matchingRecordCount: 0,
    status: null,
    transactionId: null,
    validationId: null,
    bankTransactionId: null,
    currency: null,
    amount: null,
    riskLevel: null,
    transactionDate: null,
    identityMatches: false,
    amountMatches: false,
    currencyMatches: false,
    referencesMatch: false,
    matches: false,
    mismatchReasons: [reason],
  };
}

function createAmbiguousResult(
  queryMethod: QueryMethod,
  recordCount: number,
): GatewayTransactionQueryResult {
  return {
    found: true,
    ambiguous: true,
    queryMethod,
    matchingRecordCount: recordCount,
    status: null,
    transactionId: null,
    validationId: null,
    bankTransactionId: null,
    currency: null,
    amount: null,
    riskLevel: null,
    transactionDate: null,
    identityMatches: false,
    amountMatches: false,
    currencyMatches: false,
    referencesMatch: false,
    matches: false,
    mismatchReasons: [
      'Multiple matching Gateway transactions were found. Manual reconciliation is required.',
    ],
  };
}

// Return only safe transaction metadata.
// Never return card_no, raw card details or merchant credentials.
function inspectTransactionRecord(
  attempt: PaymentAttemptDocument,
  record: GatewayTransactionRecord,
  queryMethod: QueryMethod,
): GatewayTransactionQueryResult {
  const transactionId = getString(record.tran_id);

  const validationId = getString(record.val_id);

  const bankTransactionId = getString(record.bank_tran_id);

  const currency = getString(record.currency_type);

  const amount = getAmount(record.currency_amount);

  const riskLevel = getRiskLevel(record.risk_level);

  const status = getStatus(record.status);

  const returnedSessionKey = getString(record.sessionkey);

  const transactionIdMatches = transactionId === attempt.transactionId;

  const sessionKeyMatches =
    !attempt.gatewaySessionKey ||
    !returnedSessionKey ||
    returnedSessionKey === attempt.gatewaySessionKey;

  const identityMatches = transactionIdMatches && sessionKeyMatches;

  const amountMatches = amount !== null && moneyToCents(amount) === moneyToCents(attempt.amount);

  const currencyMatches = currency === attempt.currency;

  const referencesMatch =
    record.value_a === attempt.orderId.toHexString() &&
    record.value_b === attempt._id.toHexString() &&
    record.value_c === attempt.buyerId;

  const mismatchReasons: string[] = [];

  if (!transactionIdMatches) {
    mismatchReasons.push('Gateway transaction ID does not match the stored Payment Attempt.');
  }

  if (!sessionKeyMatches) {
    mismatchReasons.push('Gateway Session ID does not match the stored Payment Attempt.');
  }

  if (!amountMatches) {
    mismatchReasons.push('Gateway original transaction amount does not match.');
  }

  if (!currencyMatches) {
    mismatchReasons.push('Gateway original transaction currency does not match.');
  }

  if (!referencesMatch) {
    mismatchReasons.push('Gateway Order, Attempt or Buyer references do not match.');
  }

  if (status === 'UNKNOWN') {
    mismatchReasons.push('Gateway returned an unknown transaction status.');
  }

  return {
    found: true,
    ambiguous: false,
    queryMethod,
    matchingRecordCount: 1,
    status,
    transactionId,
    validationId,
    bankTransactionId,
    currency,
    amount,
    riskLevel,
    transactionDate: getString(record.tran_date),
    identityMatches,
    amountMatches,
    currencyMatches,
    referencesMatch,
    matches:
      identityMatches &&
      amountMatches &&
      currencyMatches &&
      referencesMatch &&
      status !== 'UNKNOWN',
    mismatchReasons,
  };
}

async function requestGatewayQuery(attempt: PaymentAttemptDocument): Promise<{
  queryMethod: QueryMethod;
  response: GatewayTransactionQueryResponse;
}> {
  const url = new URL(getQueryApiUrl());

  const queryMethod: QueryMethod = attempt.gatewaySessionKey ? 'sessionkey' : 'tran_id';

  if (attempt.gatewaySessionKey) {
    url.searchParams.set('sessionkey', attempt.gatewaySessionKey);
  } else {
    url.searchParams.set('tran_id', attempt.transactionId);
  }

  url.searchParams.set('store_id', env.SSLCOMMERZ_STORE_ID);

  url.searchParams.set('store_passwd', env.SSLCOMMERZ_STORE_PASSWORD);

  url.searchParams.set('v', '1');
  url.searchParams.set('format', 'json');

  let response: Response;

  try {
    response = await fetch(url, {
      method: 'GET',

      headers: {
        Accept: 'application/json',
      },

      cache: 'no-store',

      signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
    });
  } catch {
    throw new PaymentGatewayError(
      502,
      'Unable to connect to the SSLCOMMERZ Transaction Query API.',
    );
  }

  if (!response.ok) {
    throw new PaymentGatewayError(502, 'SSLCOMMERZ Transaction Query request failed.');
  }

  let result: unknown;

  try {
    result = await response.json();
  } catch {
    throw new PaymentGatewayError(
      502,
      'SSLCOMMERZ returned an invalid Transaction Query response.',
    );
  }

  const queryResponse = toRecord(result);

  if (!queryResponse) {
    throw new PaymentGatewayError(
      502,
      'SSLCOMMERZ returned an unexpected Transaction Query response.',
    );
  }

  const connectionStatus = getString(queryResponse.APIConnect);

  if (connectionStatus !== 'DONE') {
    throw new PaymentGatewayError(
      502,
      'SSLCOMMERZ Transaction Query could not authenticate or complete the request.',
    );
  }

  return {
    queryMethod,
    response: queryResponse,
  };
}

// Read-only Gateway query.
// This function never changes Order, Payment Attempt or Cart records.
export async function queryGatewayTransaction(
  attempt: PaymentAttemptDocument,
): Promise<GatewayTransactionQueryResult> {
  const { queryMethod, response } = await requestGatewayQuery(attempt);

  // Session ID Query returns one transaction directly.
  if (queryMethod === 'sessionkey') {
    const record = toRecord(response);

    if (!record || !getString(record.status)) {
      return createNotFoundResult(
        queryMethod,
        'SSLCOMMERZ did not return a transaction for this Gateway Session.',
      );
    }

    const result = inspectTransactionRecord(attempt, record, queryMethod);

    if (getString(record.sessionkey) !== attempt.gatewaySessionKey) {
      return {
        ...result,
        identityMatches: false,
        matches: false,
        mismatchReasons: [
          ...result.mismatchReasons,
          'The returned Gateway Session ID does not match the stored Session ID.',
        ],
      };
    }

    return result;
  }

  // Transaction ID Query can return multiple records.
  if (!Array.isArray(response.element)) {
    const count = Number(response.no_of_trans_found);

    if (Number.isFinite(count) && count === 0) {
      return createNotFoundResult(
        queryMethod,
        'SSLCOMMERZ did not find a transaction for this merchant Transaction ID.',
      );
    }

    throw new PaymentGatewayError(
      502,
      'SSLCOMMERZ returned an invalid Transaction Query record list.',
    );
  }

  const records = response.element
    .map(toRecord)
    .filter(
      (record): record is GatewayTransactionRecord =>
        record !== null && getString(record.tran_id) === attempt.transactionId,
    );

  if (records.length === 0) {
    return createNotFoundResult(
      queryMethod,
      'No matching transaction was found in the SSLCOMMERZ response.',
    );
  }

  if (records.length > 1) {
    return createAmbiguousResult(queryMethod, records.length);
  }

  const matchingRecord = records[0];

  if (!matchingRecord) {
    return createNotFoundResult(
      queryMethod,
      'No matching transaction record was available.',
    );
  }

  return inspectTransactionRecord(
    attempt,
    matchingRecord,
    queryMethod,
  );
}
