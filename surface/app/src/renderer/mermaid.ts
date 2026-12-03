/**
 * Reads a Mermaid diagram into Excalidraw skeletons with the converter Excalidraw ships.
 * The converter renders the diagram off-screen to lay it out, so it needs the renderer's DOM.
 */

import type { ExSkeleton, PlannedFile } from '../board/skeleton';

/** A laid-out diagram. `files` holds the picture when the converter could not make shapes. */
export interface Diagram {
  skeletons: ExSkeleton[];
  files: PlannedFile[];
}

export async function parseMermaid(text: string): Promise<Diagram> {
  // The converter pulls in all of Mermaid, so it loads on first use.
  const { parseMermaidToExcalidraw } = await import('@excalidraw/mermaid-to-excalidraw');
  try {
    const { elements, files } = await parseMermaidToExcalidraw(text);
    if (elements.length === 0) throw new Error('It has nothing to draw.');
    return {
      skeletons: elements as unknown as ExSkeleton[],
      files: Object.values(files ?? {}).map(({ id, dataURL, mimeType }) => ({ id, dataURL, mimeType })),
    };
  } catch (err) {
    const reason = String((err as Error)?.message ?? err).trim();
    throw Object.assign(new Error(`Mermaid could not read the diagram. ${reason}`), { code: 'bad_request' });
  }
}
