import { SetMetadata } from "@nestjs/common";

export const RESPONSE_MESSAGE_KEY = "response:message";

/** Documentation-only success message for the wrapped response envelope. */
export const ResponseMessage = (message: string) =>
  SetMetadata(RESPONSE_MESSAGE_KEY, message);
