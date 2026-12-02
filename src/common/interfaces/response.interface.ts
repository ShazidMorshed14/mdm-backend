export interface WebServiceResponse<T = unknown> {
  status: number;
  message: string;
  data?: T;
  error?: unknown;
}

export interface AppServiceResponse<T = unknown> {
  status: number;
  message: {
    en: string;
    bn: string;
  };
  data?: T;
  error?: unknown;
}

export type ResponseKind = "web" | "app";
