// Kept free of imports (client.ts reads import.meta.env) so it can be unit tested directly.

interface ValidationLike {
  code: string;
  details?: { field: string; issue: string }[];
}

function humanizeField(field: string): string {
  const last = field.split('.').pop() ?? field;
  const spaced = last.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function friendlyIssue(issue: string): string | null {
  if (/at least 1 character/i.test(issue) || /^required$/i.test(issue)) return "can't be empty";
  const atMost = issue.match(/at most (\d+) character/i);
  if (atMost) return `must be ${atMost[1]} characters or fewer`;
  const atLeast = issue.match(/at least (\d+) character/i);
  if (atLeast) return `must be at least ${atLeast[1]} characters`;
  return null;
}

/**
 * "Request failed validation" says nothing the reader can act on; the server also sends which
 * field failed and why, so use that when it's there (R13-06).
 */
export function validationMessage(error: ValidationLike): string | null {
  if (error.code !== 'VALIDATION_ERROR' || !error.details?.length) return null;
  return error.details
    .map((d) => {
      const friendly = friendlyIssue(d.issue);
      const sentence = d.issue.endsWith('.') ? d.issue : `${d.issue}.`;
      if (!d.field) return sentence;
      return friendly ? `${humanizeField(d.field)} ${friendly}.` : `${humanizeField(d.field)}: ${sentence}`;
    })
    .join(' ');
}
