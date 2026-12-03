// Fuentes agregadas por los usuarios: se cargan desde su archivo (las del catálogo inicial ya están).
import { registerFonts } from '../render/fontreg.js';

export function fontFace(f) {
  registerFonts([f]);
}
