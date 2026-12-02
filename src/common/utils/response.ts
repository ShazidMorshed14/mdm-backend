import { HttpException, HttpStatus, Logger } from "@nestjs/common";

/**
 * Standard response envelopes. Services return these; controllers send them
 * with `res.status(result.status).json(result)`.
 *
 *   web routes → message: string
 *   app routes → message: { en, bn }
 */

type Bilingual = { en: string; bn: string };

const logger = new Logger("Response");

export function success(message: string, data?: any) {
  return { status: HttpStatus.OK, message, data };
}

export function created(message: string, data?: any) {
  return { status: HttpStatus.CREATED, message, data };
}

export function appSuccess(message: Bilingual, data: any = null) {
  return { status: HttpStatus.OK, message, data };
}

export function serverError(message: string, error?: any) {
  logger.error(`${message}: ${errorToMessage(error)}`, error?.stack);
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message,
    error: errorToMessage(error),
  };
}

export function appServerError(message: Bilingual, error?: any) {
  logger.error(`${message.en}: ${errorToMessage(error)}`, error?.stack);
  return { status: HttpStatus.INTERNAL_SERVER_ERROR, message };
}

export function notFound(message: string) {
  return { status: HttpStatus.NOT_FOUND, message };
}

export function appNotFound(message: Bilingual) {
  return { status: HttpStatus.NOT_FOUND, message };
}

export function badRequest(message: string, data?: any) {
  return { status: HttpStatus.BAD_REQUEST, message, ...data };
}

export function appBadRequest(message: Bilingual, data?: any) {
  return { status: HttpStatus.BAD_REQUEST, message, ...data };
}

export function conflict(message: string, data?: any) {
  return { status: HttpStatus.CONFLICT, message, ...data };
}

export function forbidden(message: string | Bilingual) {
  return { status: HttpStatus.FORBIDDEN, message };
}

export function unauthorized(message: string) {
  return { status: HttpStatus.UNAUTHORIZED, message };
}

export function appUnauthorized(message: Bilingual) {
  return { status: HttpStatus.UNAUTHORIZED, message };
}

/**
 * Google API errors carry a useful message deep inside the response body.
 * Pull it out so the admin panel shows "Policy is invalid: ..." instead of
 * "Request failed with status code 400".
 */
export function errorToMessage(error: any): string | undefined {
  if (!error) return undefined;
  const google =
    error?.response?.data?.error?.message ?? error?.errors?.[0]?.message;
  return google ?? error?.message ?? String(error);
}

/** HTTP status from a Google API error, if any. */
export function googleErrorStatus(error: any): number | undefined {
  const code = error?.response?.status ?? error?.code;
  return typeof code === "number" ? code : undefined;
}

/**
 * In service catch-blocks: let Nest HttpExceptions (e.g. ForbiddenException
 * from tenant checks) propagate to the global exception layer instead of
 * being turned into a 500 envelope.
 */
export function rethrowHttp(error: unknown): void {
  if (error instanceof HttpException) throw error;
}
