/** The shape Bunko's services log in: an object of details and a message, or just a message. */
export interface LogSink {
  info(details: unknown, message?: string): void;
  warn(details: unknown, message?: string): void;
  error(details: unknown, message?: string): void;
}

let sink: LogSink = { info() {}, warn() {}, error() {} };

export function setLogger(next: LogSink): void {
  sink = next;
}

export const logger: LogSink = {
  info: (details, message) => sink.info(details, message),
  warn: (details, message) => sink.warn(details, message),
  error: (details, message) => sink.error(details, message),
};
