// Postgres text columns reject U+0000.
export const stripNul = (text) => text.replaceAll('\u0000', '');
