import { env } from '../../config/env.js';

const REFUND_TIMEOUT_MS = 20_000;

export interface RefundGatewayResponse {
  APIConnect?: unknown;
  status?: unknown;
  bank_tran_id?: unknown;
  tran_id?: unknown;
  trans_id?: unknown;
  refund_ref_id?: unknown;
  initiated_on?: unknown;
  refunded_on?: unknown;
  errorReason?: unknown;
}

export class PaymentRefundGatewayError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentRefundGatewayError';
  }
}

function getRefundApiUrl(): string {
  return env.SSLCOMMERZ_MODE === 'live'
    ? 'https://securepay.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php'
    : 'https://sandbox.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php';
}

function getText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function requestRefundApi(
  parameters: URLSearchParams,
): Promise<RefundGatewayResponse> {
  const url = new URL(getRefundApiUrl());
  url.search = parameters.toString();

  let response: Response;

  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(REFUND_TIMEOUT_MS),
    });
  } catch {
    throw new PaymentRefundGatewayError(
      502,
      'Unable to connect to the SSLCOMMERZ Refund API. The refund outcome may require reconciliation.',
    );
  }

  if (!response.ok) {
    throw new PaymentRefundGatewayError(
      502,
      'SSLCOMMERZ Refund API returned an unsuccessful HTTP response.',
    );
  }

  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new PaymentRefundGatewayError(
      502,
      'SSLCOMMERZ returned an invalid Refund API response.',
    );
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new PaymentRefundGatewayError(
      502,
      'SSLCOMMERZ returned an unexpected Refund API response.',
    );
  }

  return payload as RefundGatewayResponse;
}

export async function initiateGatewayRefund(input: {
  bankTransactionId: string;
  refundTransactionId: string;
  amount: number;
  reason: string;
  orderReference: string;
}): Promise<RefundGatewayResponse> {
  const parameters = new URLSearchParams();

  parameters.set('bank_tran_id', input.bankTransactionId);
  parameters.set('refund_trans_id', input.refundTransactionId);
  parameters.set('refund_amount', input.amount.toFixed(2));
  parameters.set('refund_remarks', input.reason.slice(0, 255));
  parameters.set('refe_id', input.orderReference);
  parameters.set('store_id', env.SSLCOMMERZ_STORE_ID);
  parameters.set('store_passwd', env.SSLCOMMERZ_STORE_PASSWORD);
  parameters.set('v', '1');
  parameters.set('format', 'json');

  return requestRefundApi(parameters);
}

export async function queryGatewayRefundStatus(
  refundReferenceId: string,
): Promise<RefundGatewayResponse> {
  if (
    typeof refundReferenceId !== 'string' ||
    !refundReferenceId.trim() ||
    refundReferenceId.length > 50
  ) {
    throw new PaymentRefundGatewayError(400, 'Invalid SSLCOMMERZ Refund Reference ID.');
  }

  const parameters = new URLSearchParams();

  parameters.set('refund_ref_id', refundReferenceId);
  parameters.set('store_id', env.SSLCOMMERZ_STORE_ID);
  parameters.set('store_passwd', env.SSLCOMMERZ_STORE_PASSWORD);
  parameters.set('format', 'json');

  return requestRefundApi(parameters);
}

export function getRefundGatewayText(value: unknown): string | null {
  return getText(value);
}
