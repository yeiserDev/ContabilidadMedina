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
// Segunda lectura del monto, más tolerante: «S/ 28 50» (decimales pequeños que el
// OCR separa con un espacio), «$/ 28.50» (la S leída como $) y «2 8.50».
const looseCurrency = String.raw`(?:^|[^\p{L}\d])[s5$§][ \t]*(?:[/|／\\]|[il1](?=[ \t]|$))\.?\s*`;
const splitDecimals = new RegExp(looseCurrency + String.raw`(\d{1,6})[ \t]+(\d{2})[ \t]*$`, "imu");
const looseAmount = new RegExp(looseCurrency
  + String.raw`(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d(?:[ \t]?\d){0,8}(?:[ \t]*[.,][ \t]*\d{1,2})?)(?![\d.,])`, "imu");

// En la constancia el monto va entre el título y la fecha. Ahí basta con que la línea
// termine en un número, aunque el OCR haya leído mal el «S/» pequeño («$ 12.50», «8/12.50», «SI12.50»).
const bareAmount = /^[ \t]*(?:[s$][ \t]*[ijl!]|[^\p{L}\d\s]{0,2}[\p{L}\d]?[^\p{L}\d\s]{0,2})[ \t]*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:[ \t]*[.,][ \t]*\d{1,2})?)[^\p{L}\d]{0,4}$/iu;

function matchAmount(text: string) {
  const strict = amount.exec(text)?.[1];
  if (strict) return strict;
  const split = splitDecimals.exec(text);
  if (split) return `${split[1]}.${split[2]}`;
  return looseAmount.exec(text)?.[1] ?? "";
}

// Los anuncios («S/10 DSCTO.») también traen montos. El texto no dice el tamaño de la
// letra, pero sí el orden: el monto de la constancia va antes del número de operación y
// los anuncios después. Una oferta que aparezca más arriba se quita. Vale para Yape, BCP y Plin.
const operationNumber = /(?<!\p{L})n[^\s\d]{0,6}[ \t]*de\s+operaci[oóöå06]n/iu;
const price = String.raw`[s5$][ \t]*[/|／\\]\.?[ \t]*\d[\d.,]*`;
const offer = new RegExp(String.raw`^.*(?:${price}[ \t]*(?:(?:de[ \t]+)?(?:dsct?o|dcto|descuento|off)|\r?\n[ \t]*(?:de[ \t]+)?(?:dsct?o|dcto|descuento))(?!\p{L})`
  + String.raw`|(?<!\p{L})(?:desde|hasta|solo|sólo|antes)[ \t]+${price}).*$`, "gimu");

export function withoutOffers(text: string) {
  const end = operationNumber.exec(text);
  return (end ? text.slice(0, end.index) : text).replace(offer, "");
}

// Del título a la fecha: ahí están el monto y el nombre.
function receiptHead(text: string) {
  const body = text.slice(direction.exec(text)?.index ?? 0);
  return body.slice(0, date.exec(body)?.index);
}

function readAmount(text: string) {
  const head = receiptHead(text).replace(/(?<=\d[.,]?)o(?=[\d.,\s]|$)/gimu, "0");
  const found = matchAmount(head)
    || head.split(/\r?\n/).slice(1).map(line => bareAmount.exec(line)?.[1]).find(Boolean)
    || matchAmount(withoutOffers(text));
  return found.replace(/[ \t]/g, "");
}

// Línea sin el monto, «Compartir», la hora ni los iconos que el OCR lee como signos sueltos.
function nameIn(line: string) {
  const name = line.replace(/compart[ií][rø](?!\p{L})/giu, " ")
    .replace(/^[ \t]*(?:[s5$][ \t]*[/|／\\il]\.?[ \t]*)?\d[\d.,]*(?=[ \t]+\p{L}{2})/iu, "")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}*.)]+$/gu, "");
  return /\p{L}{2}/u.test(name) && !bareAmount.test(name) && !/^s[il]$/iu.test(name)
    && !/^(?:\p{L}{1,2}[ \t]+)?\d{1,2}[:.]\d{2}[ \t]*[ap]\.?[ \t]*m/iu.test(name) ? name : "";
}

// La lectura exacta exige el nombre pegado a la fecha; un icono de calendario mal leído
// («8 23 dic.», «E3 23 dic.») la rompe. Si falla, vale la primera línea con un nombre.
// Sin nombre legible queda «Yapeo»: monto, fecha y operación bastan para guardarlo.
export const UNKNOWN_RECIPIENT = "Yapeo";
function readRecipient(text: string) {
  const strict = nameIn(recipient.exec(text)?.[0] ?? "");
  if (strict.length > 4) return strict;
  const lines = receiptHead(text).split(/\r?\n/).slice(1);
  const besideDate = nameIn(lines.pop() ?? "");
  return lines.map(nameIn).find(Boolean) || (besideDate.length > 3 ? besideDate : "") || UNKNOWN_RECIPIENT;
}

// Fecha con los espacios perdidos o un cero leído como O: «23dic.2026», «23 dic. 2O26».
const looseDate = /(?<![\p{L}\d])(\d{1,2})[ \t]*(?:de[ \t]+)?(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*[ \t]*[.,]?\s*(?:de[ \t]+)?2[0o](\d{2})(?!\d)/giu;

export function readYapeOcr(raw: string) {
  const text = raw.replace(looseDate, "$1 $2. 20$3");
  const amountText = readAmount(text);
  let person = readRecipient(text), message = note.exec(text)?.[1] ?? "";
  // El nombre leído debajo de la fecha parece la nota; Yape lo corta y le pone «*».
  if (person === UNKNOWN_RECIPIENT && /^\p{L}[\p{L}\p{M} .'’]+\*$/u.test(message.trim())) [person, message] = [message.trim(), ""];
  return {
    direction: direction.exec(text)?.[0] ?? "",
    amount: /,\d{3}/.test(amountText) ? amountText.replaceAll(",", "") : amountText,
    recipient: person,
    date: date.exec(text)?.[0] ?? "",
    operation: operation.exec(text)?.[1] ?? "",
    note: message,
  };
}

// Texto OCR listo para leer. Los decimales en superíndice («28⁵⁰») se pasan a
// «28.50» antes de normalizar, porque NFKC los convertiría en «2850».
const superscripts = "⁰¹²³⁴⁵⁶⁷⁸⁹";
export function yapeOcrText(raw: string) {
  return raw.replace(/(\d)[ \t]*([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2})(?![⁰¹²³⁴⁵⁶⁷⁸⁹])/g,
    (_, digit: string, sup: string) => digit + "." + [...sup].map(c => superscripts.indexOf(c)).join(""))
    .normalize("NFKC");
}

// Forma del texto sin datos: letras → a, dígitos → 9. Sirve para ver en los
// registros por qué no se leyó una constancia sin guardar nombres ni montos.
export function ocrShape(text: string) {
  return text.slice(0, 600).replace(/\p{L}/gu, "a").replace(/\d/g, "9");
}
