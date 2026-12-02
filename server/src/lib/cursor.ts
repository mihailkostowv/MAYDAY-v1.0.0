export interface ListCursor {
  occurredOn: string;
  id: number;
}

export function encodeCursor(cursor: ListCursor): string {
  return Buffer.from(`${cursor.occurredOn}|${cursor.id}`, 'utf8').toString('base64url');
}

export function decodeCursor(value: string | undefined): ListCursor | null {
  if (!value) return null;
  const decoded = Buffer.from(value, 'base64url').toString('utf8');
  const match = /^(\d{4}-\d{2}-\d{2})\|(\d+)$/.exec(decoded);
  if (!match) return null;
  return { occurredOn: match[1]!, id: Number(match[2]) };
}
