export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function badRequest(message: string, code = "bad_request"): ApiError {
  return new ApiError(400, code, message);
}

export function notFound(what: string): ApiError {
  return new ApiError(404, "not_found", `${what} not found`);
}

export function conflict(message: string, code = "conflict"): ApiError {
  return new ApiError(409, code, message);
}

export function unauthorized(message = "Admin token required"): ApiError {
  return new ApiError(401, "unauthorized", message);
}
