/**
 * @file frontend/src/lib/proofScanner/textParsers.js
 * @description Currency amount and payment date parsers for OCR receipt text.
 */

const MONTH_MAP = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function toIsoIfValid(yearNum, monthNum, dayNum) {
  const y = yearNum < 100 ? 2000 + yearNum : yearNum;
  if (y < 2020 || y > 2040 || monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) {
    return "";
  }
  const dt = new Date(Date.UTC(y, monthNum - 1, dayNum));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== monthNum - 1 ||
    dt.getUTCDate() !== dayNum
  ) {
    return "";
  }
  return `${y}-${String(monthNum).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
}

export function extractPaymentDateFromText(rawText) {
  const text = String(rawText || "")
    .replace(/\b([123])0(ct|ec)\b/gi, "$1 O$2")
    .replace(/\b(?:0ec|Oec)\b/gi, "Dec")
    .replace(/\b(?:0ct|Ocf|0cf|Qct|Ocl|Od)\b/gi, "Oct")
    .replace(/\bN0v\b/gi, "Nov")
    .replace(/\b(?:Sapt|5ept|Sep1|Sepl|Sepf)\b/gi, "Sept")
    .replace(/\b(?:Auaust|Auqust|Augu5t|Augus1|Au9ust)\b/gi, "August")
    .replace(/(^|[\s,(])([lI|])\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/gi, "$11 $3")
    .replace(/\b2[0Oo]2([0-9bBsS])\b/g, (_, d) => {
      const fixed = d === "b" || d === "B" ? "6" : d === "s" || d === "S" ? "5" : d;
      return `202${fixed}`;
    })
    .replace(/\s+/g, " ");

  const dmyWord =
    /\b(\d{1,2})\s*[^\w\n]{0,2}\s*(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s*[.,]?\s*(\d{2,4})\b/i.exec(
      text,
    );
  if (dmyWord) {
    const iso = toIsoIfValid(
      Number(dmyWord[3]),
      MONTH_MAP[dmyWord[2].toLowerCase()],
      Number(dmyWord[1]),
    );
    if (iso) return iso;
  }

  const mdyWord =
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})\s*[.,]?\s*(\d{2,4})\b/i.exec(
      text,
    );
  if (mdyWord) {
    const iso = toIsoIfValid(
      Number(mdyWord[3]),
      MONTH_MAP[mdyWord[1].toLowerCase()],
      Number(mdyWord[2]),
    );
    if (iso) return iso;
  }

  const ymdNum = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(text);
  if (ymdNum) {
    const iso = toIsoIfValid(Number(ymdNum[1]), Number(ymdNum[2]), Number(ymdNum[3]));
    if (iso) return iso;
  }

  const dmyNum = /\b(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})\b/.exec(text);
  if (dmyNum) {
    const iso = toIsoIfValid(Number(dmyNum[3]), Number(dmyNum[2]), Number(dmyNum[1]));
    if (iso) return iso;
  }

  return "";
}

export function parseStrictCurrencyNumber(rawToken) {
  if (!rawToken) return null;
  const trimmed = String(rawToken)
    .replace(/^[₹$€£?%ftzFrR(]+/i, "")
    .trim();
  if (/[a-zA-Z]/.test(trimmed)) return null;
  const cleaned = trimmed.replace(/,/g, "").trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const integerPart = cleaned.split(".")[0];
  if (integerPart.length > 1 && integerPart.startsWith("0")) return null;
  if (integerPart.length >= 8) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val <= 0 || val > 10000000) return null;
  return val;
}

export function stripMisreadRupeePrefixAgainstBill(candidate, billAmount) {
  if (candidate === null || billAmount === null || billAmount <= 0) return candidate;
  const candStr = String(candidate);
  const intPart = candStr.split(".")[0];
  if (intPart.length >= 4 && /^[1237]/.test(intPart) && candidate > billAmount * 1.8) {
    const stripped = parseStrictCurrencyNumber(candStr.slice(1));
    if (stripped !== null && stripped >= billAmount * 0.95 && stripped <= billAmount * 1.5) {
      return stripped;
    }
  }
  return candidate;
}

export function extractBillAmountFromText(rawText) {
  if (!rawText) return null;
  const lines = String(rawText)
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/(\d)\s*[.,]\s*(\d{2})$/, "$1.$2")
        .replace(/(\d)\s*\.\s*(\d)/g, "$1.$2")
        .trim(),
    )
    .filter(Boolean);
  for (const line of lines) {
    const m = line.match(
      /\bbill\s*amount\b[^0-9₹$a-zA-Z]*(?:[₹$%?ftzFrR]\s*)?([1-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    );
    if (m) {
      const val = parseStrictCurrencyNumber(m[1]);
      if (val !== null) return val;
    }
  }
  return null;
}

export function extractAmountFromFullText(rawText) {
  if (!rawText) return null;
  const lines = String(rawText)
    .split(/\r?\n/)
    .map((l) => l.replace(/(\d)\s*\.\s*(\d)/g, "$1.$2").trim())
    .filter(Boolean);

  let paymentOfRaw = null;
  for (const line of lines) {
    const totalMatch = line.match(
      /\b(?:total\s*amount|grand\s*total|net\s*(?:amount|payable)|total\s*payable|amount\s*paid|you\s*paid)\b[^0-9₹$a-zA-Z]*(?:[₹$%?ftzFrR]\s*)?([1-9][0-9,]*(?:\.[0-9]{1,2})?)(?=\s|$)/i,
    );
    if (totalMatch) {
      const val = parseStrictCurrencyNumber(totalMatch[1]);
      if (val !== null) {
        const cleanedTotal = stripMisreadRupeePrefixAgainstBill(
          val,
          extractBillAmountFromText(rawText),
        );
        const totalStr = String(cleanedTotal);
        if (String(Math.floor(cleanedTotal)).length >= 4 && /^[1237]/.test(totalStr)) {
          const withoutFirst = parseStrictCurrencyNumber(totalStr.slice(1));
          if (withoutFirst !== null) {
            const strippedStr = String(withoutFirst);
            if (lines.some((other) => other !== line && other.includes(strippedStr))) {
              return withoutFirst;
            }
          }
        }
        return cleanedTotal;
      }
    }

    const paidMatch = line.match(/(?:^|[\s₹$])[₹$]?\s*([1-9][0-9,]*(?:\.[0-9]{1,2})?)\s+\bpaid\b/i);
    if (paidMatch) {
      const val = parseStrictCurrencyNumber(paidMatch[1]);
      if (val !== null) return val;
    }

    const completedMatch = line.match(
      /payment\s+of\s+([₹$%?ftzFrR]?\s*[0-9][0-9,.]*)\s+completed/i,
    );
    if (completedMatch && !paymentOfRaw) {
      paymentOfRaw = completedMatch[1].replace(/[^0-9.]/g, "");
    }
  }

  let heroRaw = null;
  const toIdx = lines.findIndex((l) => /^to\s+/i.test(l));
  const completedIdx = lines.findIndex((l) => /\b(?:completed|pay\s*again)\b/i.test(l));
  if (toIdx !== -1 && completedIdx !== -1 && completedIdx > toIdx) {
    for (let i = toIdx + 1; i < completedIdx; i += 1) {
      const m = lines[i].match(/^[₹$%?ftzFrR]?\s*([0-9][0-9,.]*)$/);
      if (m) {
        heroRaw = m[1].replace(/,/g, "");
        break;
      }
    }
  }

  if (!heroRaw && completedIdx > 0) {
    for (let i = completedIdx - 1; i >= Math.max(0, completedIdx - 3); i -= 1) {
      const m = lines[i].match(/^[₹$%?ftzFrR]?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)$/);
      if (m) {
        heroRaw = m[1].replace(/,/g, "");
        break;
      }
    }
  }

  if (!heroRaw) {
    const paidToIdx = lines.findIndex((l) => /^paid\s+to\b/i.test(l));
    if (paidToIdx > 0) {
      for (let i = paidToIdx - 1; i >= 0; i -= 1) {
        const m = lines[i].match(/^[₹$%?ftzFrR]?\s*([0-9][0-9,.]*)$/);
        if (m) {
          heroRaw = m[1].replace(/,/g, "");
          break;
        }
      }
    }
  }

  if (heroRaw && paymentOfRaw) {
    if (heroRaw.length === paymentOfRaw.length - 1 && paymentOfRaw.endsWith(heroRaw)) {
      return parseStrictCurrencyNumber(heroRaw);
    }
    if (paymentOfRaw.length === heroRaw.length - 1 && heroRaw.endsWith(paymentOfRaw)) {
      return parseStrictCurrencyNumber(paymentOfRaw);
    }
  }

  if (heroRaw) {
    const val = parseStrictCurrencyNumber(heroRaw);
    if (val !== null) return val;
  }

  const bankOrMetaPattern =
    /\b(?:bank|banking\s*name|a\/c|account|upi\s*transaction|google\s*transaction|transaction\s*id|@|phonepe|okicici|oksbi|okaxis|okhdfcbank)\b/i;
  const subItemPattern =
    /\b(?:bill\s*amount|platform\s*fee|convenience\s*fee|fee\s*for|gst|tax|discount|cashback)\b/i;

  for (const line of lines) {
    if (bankOrMetaPattern.test(line) || subItemPattern.test(line)) continue;
    const m = line.match(
      /(?:₹|rs\.?|inr)\s*([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]{1,2})?|[1-9][0-9]*(?:\.[0-9]{1,2})?)/i,
    );
    if (m) {
      const val = parseStrictCurrencyNumber(m[1]);
      if (val !== null) return val;
    }
  }

  if (paymentOfRaw) {
    return parseStrictCurrencyNumber(paymentOfRaw);
  }

  return null;
}

