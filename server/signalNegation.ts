export const PRECEDING_NEGATION_REGEX =
  /\b(?:no|not|never|neither|nor|none|zero|without|lack(?:s|ed|ing)?|fail(?:s|ed)?\s+to|unable\s+to|cannot|can['’]t|won['’]t|didn['’]t|doesn['’]t|don['’]t|refut(?:e|ed|es|ing)|disprov(?:e|ed|en|es)|debunk(?:ed|s|ing)?|reject(?:ed|s|ing)?|dismiss(?:ed|es|ing)?|abandon(?:ed|s|ing)?|withdraw(?:n|s|ing)?|scrap(?:ped|s|ping)?|block(?:ed|s|ing)?|halt(?:ed|s|ing)?|stall(?:ed|s|ing)?|derail(?:ed|s|ing)?|collaps(?:e|ed|es)|unsubstantiated|unlikely\s+to|ruled\s+out|no\s+evidence\s+of|no\s+signs?\s+of|no\s+proof\s+of|little\s+evidence\s+of)\b/i;

export const TRAILING_REJECTION_REGEX =
  /\b(?:(?:is|are|was|were|be|been)\s+)?(?:reject(?:ed|s)?|disprov(?:ed|en)|debunk(?:ed)?|refut(?:ed)?|retract(?:ed)?|denied|unfounded|unverified|unsubstantiated|abandon(?:ed)?|withdrawn|scrapped|blocked|halted|stalled|collapsed|derailed|failed(?:\s+to\s+(?:pass|confirm|materialize|adopt|enact|ratify))?|did\s+not\s+(?:pass|confirm|materialize|occur|emerge)|never\s+(?:passed|adopted|enacted|materialized|signed|ratified)|not\s+(?:found|detected|observed|confirmed|verified|adopted|enacted|passed))\b/i;

export const CLAUSE_BREAK_REGEX =
  /[.!?;:\n]|\b(?:but|however|although|though|whereas|yet|despite|while)\b/gi;

/**
 * Returns true when a matched cue falls inside a clause-scoped preceding negation
 * or trailing rejection/disconfirmation window, preventing inverted polarity assignments.
 */
export function isCueNegatedOrRejected(text: string, start: number, end: number): boolean {
  const rawPrefix = text.slice(Math.max(0, start - 65), start);
  let prefixStart = 0;
  CLAUSE_BREAK_REGEX.lastIndex = 0;
  let br: RegExpExecArray | null = CLAUSE_BREAK_REGEX.exec(rawPrefix);
  while (br !== null) {
    prefixStart = br.index + br[0].length;
    br = CLAUSE_BREAK_REGEX.exec(rawPrefix);
  }
  const clausePrefix = rawPrefix
    .slice(prefixStart)
    .replace(/\bnot\s+only\b/gi, " ")
    .replace(/\bnot\s+just\b/gi, " ");
  const prefixWords = clausePrefix.trim().split(/\s+/).filter(Boolean);
  const tightPrefix = prefixWords.slice(-7).join(" ");
  if (PRECEDING_NEGATION_REGEX.test(tightPrefix)) {
    return true;
  }

  const rawSuffix = text.slice(end, Math.min(text.length, end + 45));
  CLAUSE_BREAK_REGEX.lastIndex = 0;
  const suffixBreak = CLAUSE_BREAK_REGEX.exec(rawSuffix);
  const clauseSuffix = suffixBreak ? rawSuffix.slice(0, suffixBreak.index) : rawSuffix;
  const suffixWords = clauseSuffix.trim().split(/\s+/).filter(Boolean);
  const tightSuffix = suffixWords.slice(0, 5).join(" ");
  if (TRAILING_REJECTION_REGEX.test(tightSuffix)) {
    return true;
  }

  return false;
}
