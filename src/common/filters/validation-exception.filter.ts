import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { Request, Response } from "express";

@Catch(BadRequestException)
export class ValidationExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ValidationExceptionFilter.name);

  catch(exception: BadRequestException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();
    const status = exception.getStatus?.() ?? HttpStatus.BAD_REQUEST;
    const body = exception.getResponse() as any;

    this.logger.warn(
      `Validation error on ${request.method} ${request.url} — ${JSON.stringify(body?.message ?? body)}`,
    );

    response.status(status).json({
      status,
      message: Array.isArray(body?.message)
        ? body.message.join(", ")
        : (body?.message ?? "Bad request"),
      error: body?.message,
    });
  }
}
