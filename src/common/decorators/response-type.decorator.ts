import { SetMetadata } from "@nestjs/common";
import { ResponseKind } from "../interfaces/response.interface";

export const RESPONSE_TYPE_KEY = "response:type";

/** Admin-panel route — plain string messages. */
export const WebRoute = () =>
  SetMetadata(RESPONSE_TYPE_KEY, "web" as ResponseKind);

/** Field-app route — bilingual { en, bn } messages. */
export const AppRoute = () =>
  SetMetadata(RESPONSE_TYPE_KEY, "app" as ResponseKind);
