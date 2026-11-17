export class HttpError extends Error {
  constructor(status, message, fields, code) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.code = code;
  }
}

export function dataOf({ data, error }, message = 'CropWatch could not reach its database. Please try again.') {
  if (error) throw new HttpError(503, message, undefined, error.code);
  return data;
}

export function mutationData({ data, error }) {
  if (!error) return data;
  const statuses = { P0002: 404, '42501': 403, '22023': 422, CW409: 409, CW429: 429, CW503: 503 };
  if (statuses[error.code]) throw new HttpError(statuses[error.code], error.message);
  return dataOf({ data, error }, 'CropWatch could not confirm the change. Check the case before trying again.');
}
