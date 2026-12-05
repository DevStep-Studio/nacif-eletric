export class AppError extends Error {
  statusCode: number;
  code?: string;

  constructor(message: string, statusCode = 400, code?: string) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    if (code) this.code = code;
  }
}

export const isAppError = (error: unknown): error is AppError => error instanceof AppError;
