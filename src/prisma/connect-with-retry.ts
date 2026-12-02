import { Logger } from "@nestjs/common";

/**
 * `$connect()` with retries and exponential backoff (1s, 2s, 4s ... capped at 10s),
 * so a briefly unavailable DB at startup doesn't crash the process.
 */
export async function connectWithRetry(
  client: { $connect: () => Promise<void> },
  logger: Logger,
  label: string,
  attempts = Number(process.env.DB_CONNECT_ATTEMPTS ?? 6),
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await client.$connect();
      if (attempt > 1) logger.log(`${label} connected on attempt ${attempt}`);
      return;
    } catch (error: any) {
      if (attempt >= attempts) throw error;
      const waitMs = Math.min(1000 * 2 ** (attempt - 1), 10_000);
      logger.warn(
        `${label} connect failed (attempt ${attempt}/${attempts}): ` +
          `${error?.message?.split("\n")[0] ?? error} — retrying in ${waitMs}ms`,
      );
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }
}
