/** Styles shared by every developer tool section. */
export const DEV_STYLES = `
  :host {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .grid2 {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 20px;
  }
  @media (max-width: 800px) {
    .grid2 {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
  }
  textarea,
  .mono {
    width: 100%;
    box-sizing: border-box;
    padding: 9px 10px;
    border: 1px solid #cfd5dc;
    border-radius: 8px;
    font: 0.85rem/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  textarea {
    min-height: 120px;
    resize: vertical;
  }
  textarea.tall {
    min-height: 260px;
  }
  textarea[readonly] {
    background: #f8fafc;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .bar .secondary,
  .bar .primary {
    padding: 8px 14px;
  }
  .bar .grow {
    flex: 1;
  }
  .warn {
    margin: 0;
    padding: 8px 10px;
    border-radius: 8px;
    background: #fff7e6;
    color: #8a5300;
    font-size: 0.85rem;
  }
  .ok {
    color: #067647;
    font-weight: 600;
  }
  .bad {
    color: #b42318;
    font-weight: 600;
  }
  .note {
    margin: 0;
    font-size: 0.85rem;
    color: #5b6470;
  }
  code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 0.85em;
    background: #f1f3f5;
    padding: 1px 4px;
    border-radius: 4px;
    word-break: break-all;
  }
  table.kv {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }
  table.kv td {
    padding: 6px 8px;
    border-top: 1px solid #eef0f2;
    vertical-align: top;
  }
  table.kv td:first-child {
    white-space: nowrap;
    color: #5b6470;
    width: 1%;
  }
  table.kv td.val {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    word-break: break-all;
  }
`;

/** Copies text to the clipboard; returns false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Reads a text file the user picked. */
export function readTextFile(event: Event): Promise<string | null> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  return file ? file.text() : Promise.resolve(null);
}
