/**
 * Reads a Mermaid diagram into Excalidraw skeletons with the converter Excalidraw ships.
 * The converter uses the renderer's DOMParser to read the layout.
 */

import type { ExSkeleton, PlannedFile } from '../board/skeleton';

/** A laid-out diagram. `files` holds the picture when the converter could not make shapes. */
export interface Diagram {
  skeletons: ExSkeleton[];
  files: PlannedFile[];
}

export async function parseMermaid(text: string): Promise<Diagram> {
  // Load the layout engine on first use.
  const { parseMermaidToExcalidraw } = await import('@excalidraw/mermaid-to-excalidraw');
  try {
    const { elements, files } = await parseMermaidToExcalidraw(text);
    if (elements.length === 0) throw new Error('It has nothing to draw.');
    return {
      skeletons: bindTitles(elements as unknown as ExSkeleton[]),
      files: Object.values(files ?? {}).map(({ id, dataURL, mimeType }) => ({ id, dataURL, mimeType })),
    };
  } catch (err) {
    const reason = String((err as Error)?.message ?? err).trim();
    throw Object.assign(new Error(`Mermaid could not read the diagram. ${reason}`), { code: 'bad_request' });
  }
}

// Converter v3 gives a subgraph a separate transparent title rectangle.
// Keep the title editable on the original shape and preserve its CLI id.
function bindTitles(elements: ExSkeleton[]): ExSkeleton[] {
  const byId = new Map(elements.map((e) => [e.id, e]));
  return elements.filter((title) => {
    if (title.type !== 'rectangle' || title.strokeColor !== 'transparent' || !title.id?.endsWith('__title') || !title.label) return true;
    const box = byId.get(title.id.slice(0, -'__title'.length));
    if (!box || box.type !== 'rectangle' || box.label || title.angle) return true;
    box.label = { ...title.label, verticalAlign: 'top' };
    return false;
  });
}
