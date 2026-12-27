import { env } from '../../config/env.js';

const VALIDATION_TIMEOUT_MS = 20_000;

export interface GatewayValidationResponse {
  APIConnect?: unknown;
  status?: unknown;
  tran_id?: unknown;
  val_id?: unknown;
  currency_type?: unknown;
  currency_amount?: unknown;
  value_a?: unknown;
  value_b?: unknown;
  value_c?: unknown;
  risk_level?: unknown;
  bank_tran_id?: unknown;
  tran_date?: unknown;
  errorReason?: unknown;
}

export class PaymentGatewayError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentGatewayError';
  }
}

function getValidationApiUrl(): string {
  return env.SSLCOMMERZ_MODE === 'live'
    ? 'https://securepay.sslcommerz.com/validator/api/validationserverAPI.php'
    : 'https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php';
}

// Retrieve the authoritative transaction status directly
// from SSLCOMMERZ. Store credentials remain server-side.
export async function validateGatewayTransaction(
  validationId: string,
): Promise<GatewayValidationResponse> {
  if (typeof validationId !== 'string' || !validationId.trim() || validationId.length > 200) {
    throw new PaymentGatewayError(400, 'Invalid SSLCOMMERZ Validation ID.');
  }

  const url = new URL(getValidationApiUrl());

  url.searchParams.set('val_id', validationId);
  url.searchParams.set('store_id', env.SSLCOMMERZ_STORE_ID);
  url.searchParams.set('store_passwd', env.SSLCOMMERZ_STORE_PASSWORD);
  url.searchParams.set('format', 'json');

  let response: Response;

  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(VALIDATION_TIMEOUT_MS),
    });
  } catch {
    throw new PaymentGatewayError(502, 'Unable to connect to the SSLCOMMERZ Validation API.');
  }

  if (!response.ok) {
    throw new PaymentGatewayError(502, 'SSLCOMMERZ Transaction Validation failed.');
  }

  let result: unknown;

  try {
    result = await response.json();
  } catch {
    throw new PaymentGatewayError(502, 'SSLCOMMERZ returned an invalid Validation response.');
  }

  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new PaymentGatewayError(502, 'SSLCOMMERZ returned an unexpected Validation response.');
  }

  const validation = result as GatewayValidationResponse;

  // Fail closed if SSLCOMMERZ API authentication
  // was not explicitly confirmed.
  if (validation.APIConnect !== 'DONE') {
    throw new PaymentGatewayError(
      502,
      'SSLCOMMERZ Transaction Validation could not authenticate or complete the request.',
    );
  }

  return validation;
}
