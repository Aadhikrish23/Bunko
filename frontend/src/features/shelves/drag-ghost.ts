import { overlayRoot } from '../../lib/host';
import type { DragEvent } from 'react';

/**
 * What follows the pointer: the book's front, tilted, as if held. The browser's own picture of a
 * 3D book is a smeared snapshot.
 */
export function showDragGhost(event: DragEvent, book: { title: string; image: string | null; color: string }) {
  const ghost = document.createElement('div');
  ghost.style.cssText = `position:fixed;top:-1000px;left:0;padding:16px;`;
  const face = document.createElement('div');
  face.style.cssText = `width:96px;height:144px;border-radius:3px 6px 6px 3px;transform:rotate(-7deg);overflow:hidden;
    background:${book.color};color:#fbf8f3;font:600 13px/1.3 Georgia,serif;text-align:center;
    box-shadow:0 8px 14px rgba(0,0,0,.45),inset 6px 0 6px -3px rgba(0,0,0,.5);`;
  // An image already on screen is cached, so its copy is drawn in time for the snapshot.
  const loaded = book.image && [...document.images].find((img) => img.getAttribute('src') === book.image);
  if (loaded) {
    const copy = loaded.cloneNode() as HTMLImageElement;
    copy.style.cssText = 'width:100%;height:100%;object-fit:cover;';
    face.appendChild(copy);
  } else {
    face.textContent = book.title;
    face.style.padding = '14px 8px';
  }
  ghost.appendChild(face);
  overlayRoot().appendChild(ghost);
  event.dataTransfer.setDragImage(ghost, 64, 88);
  // The browser has its picture once this handler returns.
  setTimeout(() => ghost.remove(), 0);
}
