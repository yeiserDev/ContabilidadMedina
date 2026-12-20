// Lectura en el servidor de una constancia de Yape a partir del texto OCR.
//
// El atajo comprueba primero si la captura «parece de BCP» (menciona
// «operación») y solo la descarta si encuentra la palabra «yapeaste». El OCR
// suele leer «¡Yapeaste!» como «iYapeaste», sin límite de palabra, y algunas
// constancias dicen «Pago enviado»: esos yapeos llegaban por la rama BCP y se
// rechazaban. Aquí se aplican las mismas expresiones del atajo
// (scripts/build-yape-shortcut.py) para leerlos sin volver a firmarlo.

// Copias literales de las expresiones de Python (sintaxis ICU del iPhone).
export const PY = {
  OUTGOING: String.raw`(?:listo[,!:]?\h+)?` + String.raw`(?:yapeaste|enviaste\h+(?:(?:un|tu)\h+)?yapeo|(?:yapeo|pago)\h+enviad[oa])\b`,
  CURRENCY: String.raw`(?:[s5]\h*(?:[/／|\\]|[il1](?=\h|\R))\.?|s\.)`,
  DATE: String.raw`[0-9]{1,2}(?:\s+(?:de\s+)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*`
    + String.raw`\.?\s+(?:de\s+)?|[/.-][0-9]{1,2}[/.-])[0-9]{4}\b`,
  END_OF_NOTE: String.raw`(?:c[oóö0]dig[oóö0]\h+de\h+seguridad|datos\h+de\h+la\h+transacci[oó0]n)\b`,
  SHARE_LABEL: String.raw`[^\p{L}\p{N}\r\n]*compart[ií][rø]\b`,
  OPERATION_LABEL: String.raw`\boperaci[oó06]n\b`,
};
const TITLE_LINE = String.raw`^\h*[¡!¿?]*\h*(?:[il|]\h*(?=yapeaste|listo))?` + PY.OUTGOING;
// El atajo no admite separador de miles (1,200.00 se leía 1,20); aquí sí.
const AMOUNT_VALUE = String.raw`([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]{1,9}(?:\h*[.,]\h*[0-9]{1,2})?)`;
const AMOUNT = String.raw`(?:^\h*` + PY.CURRENCY + String.raw`\s*|` + TITLE_LINE
  + String.raw`[!.\h]*(?:compartir\h*)?(?:\R\h*){0,3}(?:compartir\h*(?:\R\h*){1,3})?(?:` + PY.CURRENCY + String.raw`\s*)?)`
  + AMOUNT_VALUE
  + String.raw`(?=\h*(?:\R|$)|\h+(?!de\b|(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)\.?\b)\p{L})`;
const RECIPIENT = String.raw`^\h*[\p{L}][\p{L}\p{M}0-9 .,'’&*()\-]{1,159}?`
  + String.raw`(?=(?:\h*\R\s*(?:[\p{L}]{1,2}\h+)?|\h+)[^\p{L}\p{N}\r\n]*` + PY.DATE + ")";
const NOTE_TAIL = String.raw`(?:\h*\R\h*(?!(?:` + PY.END_OF_NOTE + "|" + PY.SHARE_LABEL + String.raw`))`
  + String.raw`(?=[^\r\n]*[\p{L}\p{So}])[^\r\n]{1,100}?){0,2}`;
const NOTE = String.raw`(?<![\p{L}\p{N}])` + PY.DATE + String.raw`[^\r\n]{0,45}\R(?:\h*\R)*`
  + String.raw`(?:\h*(?:[^\p{L}\p{N}\r\n]*|[oO]\h+)[0-9]{1,2}:[0-9]{2}\h*(?:[ap]\.?\h*m\.?)?\h*\R(?:\h*\R)*)?`
  + String.raw`\h*(?!(?:` + PY.END_OF_NOTE + "|" + PY.SHARE_LABEL + "))"
  + String.raw`(?!(?:[^\p{L}\p{N}\r\n]*|[oO]\h+)[0-9]{1,2}:[0-9]{2})`
  + String.raw`(?:[▤☰■●]\h*|(?:mensaje|nota)\h*:\h*)?([^\r\n]{1,160}?` + NOTE_TAIL + String.raw`)\h*\R(?:\h*\R)*`
  + String.raw`(?=(?:\h*` + PY.SHARE_LABEL + String.raw`\h*\R(?:\h*\R)*)?\h*` + PY.END_OF_NOTE + ")";
const OPERATION = String.raw`(?:` + PY.OPERATION_LABEL + String.raw`[ \t:|#.\-]*(?:\R\h*)?`
  + String.raw`(?:(?:[*•×xX]{2,}\h*){1,3}[0-9]{3}\h*\R\h*)?`
  + String.raw`(?:(?:destino\h*[:\-]?\s*)?yape\h*\R\h*)?`
  + String.raw`|\A(?=[\s\S]*` + PY.OPERATION_LABEL + String.raw`)[\s\S]*?^\h*yape\h*\R\h*)`
  + String.raw`([0-9](?:\h?[0-9]){4,29})(?=\h*(?:\R|$))`;

// ICU → JavaScript: \h, \R y \A no existen en JS.
function icu(pattern: string, flags = "imu") {
  let out = "";
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "\\") {
      const next = pattern[i + 1];
      i++;
      if (next === "h") out += inClass ? " \\t" : "[ \\t]";
      else if (next === "R" && !inClass) out += "(?:\\r\\n|\\n|\\r)";
      else if (next === "A" && !inClass) out += "(?<![\\s\\S])";
      else out += c + next;
      continue;
    }
    if (c === "[" && !inClass) inClass = true;
    else if (c === "]" && inClass) inClass = false;
    out += c;
  }
  return new RegExp(out, flags);
}

const direction = icu(TITLE_LINE);
const amount = icu(AMOUNT);
const recipient = icu(RECIPIENT);
const date = icu(String.raw`(?<![\p{L}\p{N}])` + PY.DATE);
const operation = icu(OPERATION);
const note = icu(NOTE);

export function looksLikeYapeReceipt(text: string) {
  return direction.test(text);
}

// Devuelve los mismos campos que manda el atajo en su rama de Yape (versión 6).
export function readYapeOcr(text: string) {
  const amountText = amount.exec(text)?.[1]?.replace(/[ \t]/g, "") ?? "";
  return {
    direction: direction.exec(text)?.[0] ?? "",
    amount: /,\d{3}/.test(amountText) ? amountText.replaceAll(",", "") : amountText,
    recipient: recipient.exec(text)?.[0] ?? "",
    date: date.exec(text)?.[0] ?? "",
    operation: operation.exec(text)?.[1] ?? "",
    note: note.exec(text)?.[1] ?? "",
  };
}
