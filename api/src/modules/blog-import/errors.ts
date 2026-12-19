/** Why an export file was not read (spec 074). The message is for the person who uploaded it. */
export type ParseErrorCode = 'NOT_XML' | 'NOT_AN_EXPORT' | 'DOCTYPE' | 'TOO_LARGE' | 'TOO_MANY' | 'TOO_DEEP' | 'ENCODING';

export class BlogExportError extends Error {
  constructor(
    public readonly code: ParseErrorCode,
    message: string,
    public readonly line?: number
  ) {
    super(message);
    this.name = 'BlogExportError';
  }
}
