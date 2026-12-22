/**
 * Normalizes Vietnamese text and Symbol/MT Extra/PUA math glyphs extracted from PDFs:
 * - Converts legacy TCVN3 (.VnTime / .VnArial) and VNI-Windows (VNI-Times) glyphs to Unicode NFC
 * - Decodes Symbol / MT Extra / Private Use Area (U+F020..U+F0FF) math symbols (ω, φ, π, Δ, ±, ≤, ≥, √, ∫, ...)
 * - Repairs split combining diacritics & PDF ligatures (ﬁ, ﬂ, non-breaking spaces)
 */

const TCVN3_MAP: Record<string, string> = {
  'µ': 'à', '¸': 'á', '¶': 'ả', '·': 'ã', '¹': 'ạ',
  '¨': 'ă', '»': 'ằ', '¾': 'ắ', '¼': 'ẳ', '½': 'ẵ', 'Æ': 'ặ',
  '©': 'â', 'Ç': 'ầ', 'Ê': 'ấ', 'È': 'ẩ', 'É': 'ẫ', 'Ë': 'ậ',
  '®': 'đ', '§': 'Đ',
  'Ì': 'è', 'Ð': 'é', 'Î': 'ẻ', 'Ï': 'ẽ', 'Ñ': 'ẹ',
  'ª': 'ê', 'Ò': 'ề', 'Õ': 'ế', 'Ó': 'ể', 'Ô': 'ễ', 'Ö': 'ệ',
  '×': 'ì', 'Ý': 'í', 'Ø': 'ỉ', 'Ü': 'ĩ', 'Þ': 'ị',
  'ß': 'ò', 'ã': 'ó', 'á': 'ỏ', 'â': 'õ', 'ä': 'ọ',
  '«': 'ô', 'å': 'ồ', 'è': 'ố', 'æ': 'ổ', 'ç': 'ỗ', 'é': 'ộ',
  '¬': 'ơ', 'ê': 'ờ', 'í': 'ớ', 'ë': 'ở', 'ì': 'ỡ', 'î': 'ợ',
  'ï': 'ù', 'ó': 'ú', 'ñ': 'ủ', 'ò': 'ũ', 'ô': 'ụ',
  '­': 'ư', 'õ': 'ừ', 'ø': 'ứ', 'ö': 'ử', '÷': 'ữ', 'ù': 'ự',
  'ú': 'ỳ', 'ý': 'ý', 'û': 'ỷ', 'ü': 'ỹ', 'þ': 'ỵ',
  '¡': 'Ă', '¢': 'Â', '£': 'Ê', '¤': 'Ô', '¥': 'Ơ', '¦': 'Ư',
};

const VNI_ACCENT_MAP: Record<string, Record<string, string>> = {
  a: { 'ø': 'á', 'ù': 'à', 'û': 'ả', 'õ': 'ã', 'ï': 'ạ', 'ê': 'â', 'è': 'ă' },
  A: { 'Ø': 'Á', 'Ù': 'À', 'Û': 'Ả', 'Õ': 'Ã', 'Ï': 'Ạ', 'Ê': 'Â', 'È': 'Ă' },
  'â': { 'ø': 'ấ', 'ù': 'ầ', 'û': 'ẩ', 'õ': 'ẫ', 'ï': 'ậ' },
  'Â': { 'Ø': 'Ấ', 'Ù': 'Ầ', 'Û': 'Ẩ', 'Õ': 'Ẫ', 'Ï': 'Ậ' },
  'ă': { 'ø': 'ắ', 'ù': 'ằ', 'û': 'ẳ', 'õ': 'ẵ', 'ï': 'ặ' },
  'Ă': { 'Ø': 'Ắ', 'Ù': 'Ằ', 'Û': 'Ẳ', 'Õ': 'Ẵ', 'Ï': 'Ặ' },
  e: { 'ø': 'é', 'ù': 'è', 'û': 'ẻ', 'õ': 'ẽ', 'ï': 'ẹ', 'ê': 'ê' },
  E: { 'Ø': 'É', 'Ù': 'È', 'Û': 'Ẻ', 'Õ': 'Ẽ', 'Ï': 'Ẹ', 'Ê': 'Ê' },
  'ê': { 'ø': 'ế', 'ù': 'ề', 'û': 'ể', 'õ': 'ễ', 'ï': 'ệ' },
  'Ê': { 'Ø': 'Ế', 'Ù': 'Ề', 'Û': 'Ể', 'Õ': 'Ễ', 'Ï': 'Ệ' },
  i: { 'í': 'í', 'ì': 'ì', 'æ': 'ỉ', 'ó': 'ĩ', 'ò': 'ị' },
  I: { 'Í': 'Í', 'Ì': 'Ì', 'Æ': 'Ỉ', 'Ó': 'Ĩ', 'Ò': 'Ị' },
  o: { 'ø': 'ó', 'ù': 'ò', 'û': 'ỏ', 'õ': 'õ', 'ï': 'ọ', 'ô': 'ô' },
  O: { 'Ø': 'Ó', 'Ù': 'Ò', 'Û': 'Ỏ', 'Õ': 'Õ', 'Ï': 'Ọ', 'Ô': 'Ô' },
  'ô': { 'ø': 'ố', 'ù': 'ồ', 'û': 'ổ', 'õ': 'ỗ', 'ï': 'ộ' },
  'Ô': { 'Ø': 'Ố', 'Ù': 'Ồ', 'Û': 'Ổ', 'Õ': 'Ỗ', 'Ï': 'Ộ' },
  'ơ': { 'ø': 'ớ', 'ù': 'ờ', 'û': 'ở', 'õ': 'ỡ', 'ï': 'ợ' },
  'Ơ': { 'Ø': 'Ớ', 'Ù': 'Ờ', 'Û': 'Ở', 'Õ': 'Ỡ', 'Ï': 'Ợ' },
  u: { 'ø': 'ú', 'ù': 'ù', 'û': 'ủ', 'õ': 'ũ', 'ï': 'ụ' },
  U: { 'Ø': 'Ú', 'Ù': 'Ù', 'Û': 'Ủ', 'Õ': 'Ũ', 'Ï': 'Ụ' },
  'ư': { 'ø': 'ứ', 'ù': 'ừ', 'û': 'ử', 'õ': 'ữ', 'ï': 'ự' },
  'Ư': { 'Ø': 'Ứ', 'Ù': 'Ừ', 'Û': 'Ử', 'Õ': 'Ữ', 'Ï': 'Ự' },
  y: { 'ø': 'ý', 'ù': 'ỳ', 'û': 'ỷ', 'õ': 'ỹ', 'î': 'ỵ' },
  Y: { 'Ø': 'Ý', 'Ù': 'Ỳ', 'Û': 'Ỷ', 'Õ': 'Ỹ', 'Î': 'Ỵ' },
};

// Standard Windows Symbol / MathType PUA code-point table (low byte 0x20..0xFF)
const SYMBOL_CODE_MAP: Record<number, string> = {
  0x20: ' ',
  0x22: '∀',
  0x24: '∃',
  0x27: '∋',
  0x2a: '*',
  0x2b: '+',
  0x2d: '-',
  0x2f: '/',
  0x3d: '=',
  0x40: '≅',
  0x41: 'Α',
  0x42: 'Β',
  0x43: 'Χ',
  0x44: 'Δ',
  0x45: 'Ε',
  0x46: 'Φ',
  0x47: 'Γ',
  0x48: 'Η',
  0x49: 'Ι',
  0x4a: 'ϑ',
  0x4b: 'Κ',
  0x4c: 'Λ',
  0x4d: 'Μ',
  0x4e: 'Ν',
  0x4f: 'Ο',
  0x50: 'Π',
  0x51: 'Θ',
  0x52: 'Ρ',
  0x53: 'Σ',
  0x54: 'Τ',
  0x55: 'Υ',
  0x57: 'Ω',
  0x58: 'Ξ',
  0x59: 'Ψ',
  0x5a: 'Ζ',
  0x5c: '∴',
  0x5e: '⊥',
  0x61: 'α',
  0x62: 'β',
  0x63: 'χ',
  0x64: 'δ',
  0x65: 'ε',
  0x66: 'φ',
  0x67: 'γ',
  0x68: 'η',
  0x69: 'ι',
  0x6a: 'φ',
  0x6b: 'κ',
  0x6c: 'λ',
  0x6d: 'μ',
  0x6e: 'ν',
  0x6f: 'ο',
  0x70: 'π',
  0x71: 'θ',
  0x72: 'ρ',
  0x73: 'σ',
  0x74: 'τ',
  0x75: 'υ',
  0x76: 'ϖ',
  0x77: 'ω',
  0x78: 'ξ',
  0x79: 'ψ',
  0x7a: 'ζ',
  0x7e: '∼',
  0xa3: '≤',
  0xa4: '/',
  0xa5: '∞',
  0xa6: 'ƒ',
  0xab: '↔',
  0xac: '←',
  0xad: '↑',
  0xae: '→',
  0xaf: '↓',
  0xb0: '°',
  0xb1: '±',
  0xb2: '″',
  0xb3: '≥',
  0xb4: '×',
  0xb5: '∝',
  0xb6: '∂',
  0xb7: '•',
  0xb8: '÷',
  0xb9: '≠',
  0xba: '≡',
  0xbb: '≈',
  0xbc: '…',
  0xc5: '⊕',
  0xc6: '∅',
  0xc7: '∩',
  0xc8: '∪',
  0xc9: '⊃',
  0xca: '⊇',
  0xcb: '⊄',
  0xcc: '⊂',
  0xcd: '⊆',
  0xce: '∈',
  0xcf: '∉',
  0xd0: '∠',
  0xd1: '∇',
  0xd5: '∏',
  0xd6: '√',
  0xd7: '⋅',
  0xd9: '∧',
  0xda: '∨',
  0xdb: '⇔',
  0xdc: '⇐',
  0xde: '⇒',
  0xe0: '◊',
  0xe5: '∑',
  0xf2: '∫',
};

export function isLegacyTcvn3Font(fontName: string): boolean {
  return /^\.?Vn/i.test(fontName) || /TCVN/i.test(fontName);
}

export function isLegacyVniFont(fontName: string): boolean {
  return /^VNI-/i.test(fontName);
}

export function isSymbolFont(fontName: string): boolean {
  return /symbol|mt\s*extra|wingdings|webdings|marlett/i.test(fontName);
}

export function convertTcvn3ToUnicode(input: string): string {
  let out = '';
  for (const ch of input) {
    out += TCVN3_MAP[ch] ?? ch;
  }
  return out;
}

export function convertVniToUnicode(input: string): string {
  const text = input
    .replace(/ñ/g, 'đ')
    .replace(/Ñ/g, 'Đ')
    .replace(/ö/g, 'ư')
    .replace(/Ö/g, 'Ư');

  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (next && VNI_ACCENT_MAP[ch]?.[next]) {
      out += VNI_ACCENT_MAP[ch][next];
      i++;
    } else {
      out += ch;
    }
  }
  return out;
}

export function decodeSymbolAndPuaChars(input: string, forceSymbolFont = false): string {
  let out = '';
  for (const ch of input) {
    const code = ch.charCodeAt(0);
    // Private Use Area U+F020..U+F0FF (used by Word/PDF Symbol, MT Extra, Wingdings)
    if (code >= 0xf020 && code <= 0xf0ff) {
      const low = code - 0xf000;
      if (low === 0x20) {
        out += ' ';
      } else if (SYMBOL_CODE_MAP[low]) {
        out += SYMBOL_CODE_MAP[low];
      } else if (low === 0xa7 || low === 0xb7 || low === 0x76 || low === 0x6c) {
        out += '•';
      } else {
        // Common bullet / arrow fallback instead of □ tofu box
        out += '';
      }
      continue;
    }

    // Any other PUA box character -> strip rather than rendering □
    if (code >= 0xe000 && code <= 0xf8ff) {
      continue;
    }

    if (forceSymbolFont && SYMBOL_CODE_MAP[code]) {
      out += SYMBOL_CODE_MAP[code];
      continue;
    }

    out += ch;
  }
  return out;
}

export function normalizeVietnamesePdfText(raw: string, fontName = ''): string {
  let s = raw
    .replace(/\u00A0/g, ' ')
    .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
    .replace(/\u2206/g, 'Δ')
    .replace(/\u2212/g, '-')
    .replace(/\u2219/g, '⋅')
    .replace(/\u2126/g, 'Ω')
    .replace(/\u00B5/g, 'μ')
    .replace(/\uFFFD/g, '')
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/ﬀ/g, 'ff')
    .replace(/ﬃ/g, 'ffi')
    .replace(/ﬄ/g, 'ffl');

  if (fontName && isSymbolFont(fontName)) {
    s = decodeSymbolAndPuaChars(s, true);
  } else {
    s = decodeSymbolAndPuaChars(s, false);
  }

  if (fontName && isLegacyTcvn3Font(fontName)) {
    s = convertTcvn3ToUnicode(s);
  } else if (fontName && isLegacyVniFont(fontName)) {
    s = convertVniToUnicode(s);
  }

  s = s.replace(/\s+([\u0300-\u036f])/g, '$1');
  return s.normalize('NFC');
}
