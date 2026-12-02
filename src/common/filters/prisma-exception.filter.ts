import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Response } from "express";

@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(exception: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    this.logger.error(`Prisma error ${exception.code}: ${exception.message}`);

    let status: number;
    let message: string;

    switch (exception.code) {
      case "P2002": {
        status = HttpStatus.CONFLICT;
        const fields =
          (exception.meta?.target as string[])?.join(", ") ?? "unknown";
        message = `Unique constraint violation on: ${fields}`;
        break;
      }
      case "P2025":
        status = HttpStatus.NOT_FOUND;
        message = "Record not found";
        break;
      case "P2003":
        status = HttpStatus.BAD_REQUEST;
        message = "Foreign key constraint failed";
        break;
      case "P2014":
        status = HttpStatus.BAD_REQUEST;
        message = "Required relation violation";
        break;
      default:
        status = HttpStatus.INTERNAL_SERVER_ERROR;
        message = "An unexpected database error occurred";
    }

    response.status(status).json({
      status,
      message,
      error: exception.code,
    });
  }
}
