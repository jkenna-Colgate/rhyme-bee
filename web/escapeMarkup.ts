/**
 * The one escape both build-time renderers use. A miss is a broken document,
 * not a rendering bug: an `&` makes the badge SVG unparseable, and a `"` ends
 * the page's `og:title` early.
 */

/** The apostrophe is left alone: every attribute these renderers write is double-quoted. */
export function escapeMarkup(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
