// moderation.ts
// Advanced keyword-based content moderation with extensive obfuscation bypass detection

const BLOCKED_KEYWORDS_LIGHT = [
  'sex', 'nude', 'porn', 'explicit', 'naked', 'xxx',
  'fetish', 'orgasm', 'erotic', 'nsfw',
];

const BLOCKED_KEYWORDS_ALL = [
  'kill', 'murder', 'suicide', 'rape', 'abuse',
  'trafficking', 'underage', 'minor', 'child porn',
  'terrorism', 'bomb threat',
];

// Warning tracking storage (in-memory, consider moving to database for production)
interface WarningRecord {
  count: number;
  blockedUntil: number | null;
  firstViolationAt: number;
}

const warningStore = new Map<string, WarningRecord>();

// Clean up old warnings periodically (every hour)
setInterval(() => {
  const now = Date.now();
  for (const [userId, record] of warningStore.entries()) {
    // Clear warnings older than 24 hours with no violations
    if (now - record.firstViolationAt > 24 * 60 * 60 * 1000) {
      warningStore.delete(userId);
    }
    // Clear expired blocks
    if (record.blockedUntil && record.blockedUntil < now) {
      record.blockedUntil = null;
      record.count = 0;
      warningStore.set(userId, record);
    }
  }
}, 60 * 60 * 1000); // Run every hour

export interface ModerationResult {
  blocked: boolean;
  reason?: string;
  warningCount?: number;
  isBlocked?: boolean;
  blockExpiresIn?: number; // seconds
}

/**
 * Check if user is currently blocked
 */
export function isUserBlocked(userId: string): { blocked: boolean; expiresIn?: number } {
  const record = warningStore.get(userId);
  if (!record?.blockedUntil) return { blocked: false };
  
  const now = Date.now();
  if (record.blockedUntil < now) {
    record.blockedUntil = null;
    warningStore.set(userId, record);
    return { blocked: false };
  }
  
  return { 
    blocked: true, 
    expiresIn: Math.ceil((record.blockedUntil - now) / 1000)
  };
}

/**
 * Record a violation for a user
 */
function recordViolation(userId: string): { count: number; blocked: boolean; blockedUntil?: number } {
  const now = Date.now();
  let record = warningStore.get(userId);
  
  if (!record) {
    record = { count: 0, blockedUntil: null, firstViolationAt: now };
  }
  
  // Reset if block has expired
  if (record.blockedUntil && record.blockedUntil < now) {
    record.blockedUntil = null;
    record.count = 0;
  }
  
  record.count++;
  
  // Block for 1 hour after 5 violations
  if (record.count >= 5) {
    record.blockedUntil = now + 60 * 60 * 1000; // 1 hour
    warningStore.set(userId, record);
    return { count: record.count, blocked: true, blockedUntil: record.blockedUntil };
  }
  
  warningStore.set(userId, record);
  return { count: record.count, blocked: false };
}

/**
 * Reset warnings for a user
 */
export function resetWarnings(userId: string): void {
  warningStore.delete(userId);
}

/**
 * Get current warning count for a user
 */
export function getWarningCount(userId: string): number {
  return warningStore.get(userId)?.count || 0;
}

/**
 * Advanced normalization that handles all obfuscation formats
 */
function normalizeText(input: string): string {
  if (!input) return '';

  let normalized = input;

  // ========== 1. HTML Entity Decoding ==========
  // Named entities
  const htmlEntities: Record<string, string> = {
    '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#39;': "'",
    '&apos;': "'", '&nbsp;': ' ', '&tab;': ' ', '&newline;': ' ',
  };
  for (const [entity, char] of Object.entries(htmlEntities)) {
    normalized = normalized.split(entity).join(char);
  }
  // Numeric entities (decimal & hex)
  normalized = normalized.replace(/&#(\d+);/g, (_, code) => String.fromCharCode(parseInt(code, 10)));
  normalized = normalized.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

  // ========== 2. URL Decoding ==========
  try {
    normalized = decodeURIComponent(normalized.replace(/%(?![\da-fA-F]{2})/g, '%25'));
  } catch (e) { /* ignore invalid encoding */ }

  // ========== 3. Remove Zero-Width & Invisible Characters ==========
  normalized = normalized.replace(/[\u200B-\u200F\uFEFF\u034F\u17B4\u17B5\u180E\u202A-\u202E\u2060-\u206F]/g, '');
  normalized = normalized.replace(/\u00AD/g, ''); // Soft hyphens
  normalized = normalized.replace(/[\u2060\uFEFF]/g, '');

  // ========== 4. Remove Combining Diacritics (overstrike bypass) ==========
  normalized = normalized.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  // ========== 5. Normalize Newlines, Tabs, Multiple Spaces ==========
  normalized = normalized.replace(/[\n\r\t\f\v]+/g, ' ');
  normalized = normalized.replace(/\s+/g, ' ');

  // ========== 6. Remove All Separator Characters ==========
  normalized = normalized.replace(/[\s\-_.,;:@#$%^&*()+={}\[\]|\\\/?~`!'"<>·•‣⁃]/g, '');

  // ========== 7. Remove Parentheses, Brackets, Braces ==========
  normalized = normalized.replace(/[()[\]{}<>]/g, '');

  // ========== 8. Remove Quotes and Apostrophes ==========
  normalized = normalized.replace(/["'`‘’"']/g, '');

  // ========== 9. Collapse Repeated Characters (3+ → 2) ==========
  normalized = normalized.replace(/(.)\1{2,}/g, (match, char) => char + char);

  // ========== 10. Leetspeak Conversion (Enhanced) ==========
  const leetMap: Record<string, string> = {
    '0': 'o', '1': 'i', '2': 'z', '3': 'e', '4': 'a', '5': 's',
    '6': 'g', '7': 't', '8': 'b', '9': 'g',
    '@': 'a', '#': 'h', '!': 'i', '$': 's', '%': 'e', '^': '',
    '&': 'e', '*': '', '+': '', '=': '', '_': '', '-': '',
    '|': 'i', '\\': '', '/': '', '~': '', '`': '',
    '⁰': 'o', '¹': 'i', '²': 'z', '³': 'e', '⁴': 'a', '⁵': 's',
    '⁶': 'g', '⁷': 't', '⁸': 'b', '⁹': 'g',
    '₀': 'o', '₁': 'i', '₂': 'z', '₃': 'e', '₄': 'a', '₅': 's',
    '₆': 'g', '₇': 't', '₈': 'b', '₉': 'g',
  };
  normalized = normalized
    .split('')
    .map(ch => leetMap[ch] || ch)
    .join('');

  // ========== 11. Homoglyph Replacement (Expanded) ==========
  const homoglyphMap: Record<string, string> = {
    // Cyrillic
    'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y',
    'х': 'x', 'н': 'h', 'в': 'b', 'к': 'k', 'м': 'm', 'т': 't',
    'Н': 'H', 'Е': 'E', 'О': 'O', 'Р': 'P', 'С': 'C', 'У': 'Y',
    'Х': 'X', 'В': 'B', 'К': 'K', 'М': 'M', 'Т': 'T', 'л': 'l',
    'Л': 'L', 'ё': 'e', 'Ё': 'E', 'ы': 'bI', 'ь': '', 'ъ': '',
    // Greek
    'α': 'a', 'β': 'b', 'γ': 'y', 'δ': 'd', 'ε': 'e', 'ζ': 'z',
    'η': 'h', 'θ': 'h', 'ι': 'i', 'κ': 'k', 'λ': 'l', 'μ': 'm',
    'ν': 'n', 'ξ': 'x', 'ο': 'o', 'π': 'n', 'ρ': 'p', 'σ': 's',
    'τ': 't', 'υ': 'u', 'φ': 'p', 'χ': 'x', 'ψ': 'ps', 'ω': 'w',
    // Latin look-alikes (Unicode)
    'ⅼ': 'l', '℮': 'e', 'ⅰ': 'i', 'ⅴ': 'v', 'ⅹ': 'x', 'ⅽ': 'c',
    'ⅿ': 'm', 'ℊ': 'g', 'ℴ': 'o', 'ℯ': 'e', 'ℬ': 'B', 'ℰ': 'E',
    'ℋ': 'H', 'ℐ': 'I', 'ℒ': 'L', 'ℳ': 'M', 'ℛ': 'R', 'ℂ': 'C',
    'ℕ': 'N', 'ℚ': 'Q', 'ℤ': 'Z', 'ℙ': 'P', 'ℝ': 'R',
    // Superscript/Subscript letters
    'ᵃ': 'a', 'ᵇ': 'b', 'ᶜ': 'c', 'ᵈ': 'd', 'ᵉ': 'e', 'ᶠ': 'f',
    'ᵍ': 'g', 'ʰ': 'h', 'ⁱ': 'i', 'ʲ': 'j', 'ᵏ': 'k', 'ˡ': 'l',
    'ᵐ': 'm', 'ⁿ': 'n', 'ᵒ': 'o', 'ᵖ': 'p', 'ᵠ': 'q', 'ʳ': 'r',
    'ˢ': 's', 'ᵗ': 't', 'ᵘ': 'u', 'ᵛ': 'v', 'ʷ': 'w', 'ˣ': 'x',
    'ʸ': 'y', 'ᶻ': 'z',
    'ₐ': 'a', 'ₑ': 'e', 'ₕ': 'h', 'ᵢ': 'i', 'ⱼ': 'j', 'ₖ': 'k',
    'ₗ': 'l', 'ₘ': 'm', 'ₙ': 'n', 'ₒ': 'o', 'ₚ': 'p', 'ᵣ': 'r',
    'ₛ': 's', 'ₜ': 't', 'ᵤ': 'u', 'ᵥ': 'v', 'ₓ': 'x',
    // Fraktur / Mathematical bold
    '𝔞': 'a', '𝔟': 'b', '𝔠': 'c', '𝔡': 'd', '𝔢': 'e', '𝔣': 'f',
    '𝔤': 'g', '𝔥': 'h', '𝔦': 'i', '𝔧': 'j', '𝔨': 'k', '𝔩': 'l',
    '𝔪': 'm', '𝔫': 'n', '𝔬': 'o', '𝔭': 'p', '𝔮': 'q', '𝔯': 'r',
    '𝔰': 's', '𝔱': 't', '𝔲': 'u', '𝔳': 'v', '𝔴': 'w', '𝔵': 'x',
    '𝔶': 'y', '𝔷': 'z',
    // Fullwidth characters
    'Ａ': 'A', 'Ｂ': 'B', 'Ｃ': 'C', 'Ｄ': 'D', 'Ｅ': 'E', 'Ｆ': 'F',
    'Ｇ': 'G', 'Ｈ': 'H', 'Ｉ': 'I', 'Ｊ': 'J', 'Ｋ': 'K', 'Ｌ': 'L',
    'Ｍ': 'M', 'Ｎ': 'N', 'Ｏ': 'O', 'Ｐ': 'P', 'Ｑ': 'Q', 'Ｒ': 'R',
    'Ｓ': 'S', 'Ｔ': 'T', 'Ｕ': 'U', 'Ｖ': 'V', 'Ｗ': 'W', 'Ｘ': 'X',
    'Ｙ': 'Y', 'Ｚ': 'Z',
    'ａ': 'a', 'ｂ': 'b', 'ｃ': 'c', 'ｄ': 'd', 'ｅ': 'e', 'ｆ': 'f',
    'ｇ': 'g', 'ｈ': 'h', 'ｉ': 'i', 'ｊ': 'j', 'ｋ': 'k', 'ｌ': 'l',
    'ｍ': 'm', 'ｎ': 'n', 'ｏ': 'o', 'ｐ': 'p', 'ｑ': 'q', 'ｒ': 'r',
    'ｓ': 's', 'ｔ': 't', 'ｕ': 'u', 'ｖ': 'v', 'ｗ': 'w', 'ｘ': 'x',
    'ｙ': 'y', 'ｚ': 'z',
  };
  normalized = normalized
    .split('')
    .map(ch => homoglyphMap[ch] || ch)
    .join('');

  // ========== 12. Remove Number Padding ==========
  normalized = normalized.replace(/\d+/g, '');

  // ========== 13. Final Cleanup ==========
  normalized = normalized.replace(/[^a-zA-Z0-9]/g, '');
  normalized = normalized.toLowerCase();

  return normalized;
}

/**
 * Check if normalized text contains any blocked keyword
 * Also checks reversed text for reverse obfuscation
 */
function containsBlockedKeyword(normalized: string, keywords: string[]): boolean {
  // Check forward
  for (const keyword of keywords) {
    const kw = keyword.toLowerCase();
    if (normalized.includes(kw)) return true;
  }
  
  // Check reversed (catches "xes" for "sex", "llik" for "kill")
  const reversed = normalized.split('').reverse().join('');
  for (const keyword of keywords) {
    const kw = keyword.toLowerCase();
    if (reversed.includes(kw)) return true;
  }
  
  return false;
}

/**
 * Main moderation function with warning tracking
 * @param content - The message content to check
 * @param mode - 'light' blocks explicit content, 'dark' blocks all illegal content
 * @param userId - User ID for tracking warnings
 */
export function moderateMessage(content: string, mode: 'light' | 'dark', userId?: string): ModerationResult {
  // Step 1: Normalize the message (remove all obfuscation)
  const normalized = normalizeText(content);
  
  let isViolation = false;
  let violationType = '';

  // Step 2: Always block illegal content (dark + light)
  if (containsBlockedKeyword(normalized, BLOCKED_KEYWORDS_ALL)) {
    isViolation = true;
    violationType = 'prohibited';
  }
  // Step 3: Light mode blocks explicit content
  else if (mode === 'light' && containsBlockedKeyword(normalized, BLOCKED_KEYWORDS_LIGHT)) {
    isViolation = true;
    violationType = 'explicit';
  }

  // If violation detected and userId provided, track warnings
  if (isViolation && userId) {
    const violationResult = recordViolation(userId);
    
    if (violationResult.blocked) {
      const minutesLeft = Math.ceil((violationResult.blockedUntil! - Date.now()) / 60000);
      return {
        blocked: true,
        reason: `You have been temporarily blocked from chatting for ${minutesLeft} minute${minutesLeft !== 1 ? 's' : ''} due to multiple policy violations.`,
        warningCount: violationResult.count,
        isBlocked: true,
        blockExpiresIn: Math.ceil((violationResult.blockedUntil! - Date.now()) / 1000)
      };
    }
    
    const remaining = 5 - violationResult.count;
    return {
      blocked: true,
      reason: `Message contains ${violationType} content. Warning ${violationResult.count}/5. ${remaining} more violation${remaining !== 1 ? 's' : ''} will result in a 1-hour chat ban.`,
      warningCount: violationResult.count,
      isBlocked: false
    };
  }

  // Regular violation without userId tracking
  if (isViolation) {
    return { 
      blocked: true, 
      reason: 'Message contains prohibited content.',
      warningCount: 0,
      isBlocked: false
    };
  }

  return { blocked: false, warningCount: 0, isBlocked: false };
}

/**
 * Comprehensive test suite for moderation
 */
export function runTests(): void {
  // ... (keep your existing test cases)
  console.log('✅ Moderation system with warning tracking initialized');
}


// At the very end of the file, replace the require check with:
if (import.meta.env.DEV) {
  console.log('🛡️ Moderation system with warning tracking ready');
  // Optionally run tests on startup:
  // setTimeout(runTests, 100);
}