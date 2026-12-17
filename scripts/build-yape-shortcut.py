"""Generate the unsigned Guardar en Cuenta workflow for distribution signing."""

import argparse
import plistlib
import uuid
from pathlib import Path

ENDPOINT = "https://contabilidad-medina.vercel.app/api/yape-shortcut"
KEY_PLACEHOLDER = "PEGA_AQUI_LA_CLAVE_DE_GUARDAR_EN_CUENTA"
OUTGOING = (
    r"(?:listo[,!:]?\h+)?"
    r"(?:yapeaste|enviaste\h+(?:(?:un|tu)\h+)?yapeo|(?:yapeo|pago)\h+enviad[oa])\b"
)
TITLE_LINE = r"^\h*[¡!¿?]*\h*(?:[il|]\h*(?=yapeaste|listo))?" + OUTGOING
DIRECTION = r"(?im)" + TITLE_LINE
BCP_RECEIPT = (
    r"(?is)\A(?:(?=.*transferencia\s+entre\s+mis\s+cuentas\s+bcp)"
    r"|(?=.*transferencia\s+exitosa\b)(?=.*\bdesde\b)(?=.*\benvia(?:do|r)\s+a\b)(?=.*\bde\s+operaci[oóöå06]n\b)"
    r"|(?=.*operaci[oóöå06]n\s+exitosa)(?=.*envia(?:do|r)\s+a\b)"
    r"(?:(?=.*\bbcp\b)|(?=.*\bdesde\b)(?=.*\bcomisi[oóöå0]n\b))"
    r"|(?=.*\bmonto\s+enviado\b)(?=.*\bde\s+operaci[oóöå06]n\b)(?!.*\byapeaste\b)).+"
)
CURRENCY = r"(?:[s5]\h*(?:[/／|\\]|[il1](?=\h|\R))\.?|s\.)"
AMOUNT_VALUE = r"([0-9]{1,9}(?:\h*[.,]\h*[0-9]{1,2})?)"
AMOUNT = (
    r"(?im)(?:^\h*" + CURRENCY + r"\s*|" + TITLE_LINE
    + r"[!.\h]*(?:compartir\h*)?(?:\R\h*){0,3}(?:compartir\h*(?:\R\h*){1,3})?(?:" + CURRENCY + r"\s*)?)"
    + AMOUNT_VALUE
    + r"(?=\h*(?:\R|$)|\h+(?!de\b|(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)\.?\b)\p{L})"
)
DATE = (
    r"[0-9]{1,2}(?:\s+(?:de\s+)?(?:ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*"
    r"\.?\s+(?:de\s+)?|[/.-][0-9]{1,2}[/.-])[0-9]{4}\b"
)
RECIPIENT = (
    r"(?im)^\h*[\p{L}][\p{L}\p{M}0-9 .,'’&*()\-]{1,159}?"
    r"(?=(?:\h*\R\s*(?:[\p{L}]{1,2}\h+)?|\h+)[^\p{L}\p{N}\r\n]*" + DATE + r")"
)
END_OF_NOTE = r"(?:c[oóö0]dig[oóö0]\h+de\h+seguridad|datos\h+de\h+la\h+transacci[oó0]n)\b"
SHARE_LABEL = r"[^\p{L}\p{N}\r\n]*compart[ií][rø]\b"
NOTE_TAIL = (
    r"(?:\h*\R\h*(?!(?:" + END_OF_NOTE + r"|" + SHARE_LABEL + r"))"
    + r"(?=[^\r\n]*[\p{L}\p{So}])[^\r\n]{1,100}?){0,2}"
)
NOTE = (
    r"(?im)(?<![\p{L}\p{N}])" + DATE + r"[^\r\n]{0,45}\R(?:\h*\R)*"
    + r"(?:\h*(?:[^\p{L}\p{N}\r\n]*|[oO]\h+)[0-9]{1,2}:[0-9]{2}\h*(?:[ap]\.?\h*m\.?)?\h*\R(?:\h*\R)*)?"
    + r"\h*(?!(?:" + END_OF_NOTE + r"|" + SHARE_LABEL + r"))"
    + r"(?!(?:[^\p{L}\p{N}\r\n]*|[oO]\h+)[0-9]{1,2}:[0-9]{2})"
    + r"(?:[▤☰■●]\h*|(?:mensaje|nota)\h*:\h*)?([^\r\n]{1,160}?" + NOTE_TAIL + r")\h*\R(?:\h*\R)*"
    + r"(?=(?:\h*" + SHARE_LABEL + r"\h*\R(?:\h*\R)*)?\h*" + END_OF_NOTE + ")"
)
OPERATION_LABEL = r"\boperaci[oó06]n\b"
OPERATION = (
    r"(?im)(?:" + OPERATION_LABEL + r"[ \t:|#.\-]*(?:\R\h*)?"
    + r"(?:(?:[*•×xX]{2,}\h*){1,3}[0-9]{3}\h*\R\h*)?"
    + r"(?:(?:destino\h*[:\-]?\s*)?yape\h*\R\h*)?"
    + r"|\A(?=[\s\S]*" + OPERATION_LABEL + r")[\s\S]*?^\h*yape\h*\R\h*)"
    + r"([0-9](?:\h?[0-9]){4,29})(?=\h*(?:\R|$))"
)


def action_id(name):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"{ENDPOINT}#{name}")).upper()


def action(identifier, name=None, **parameters):
    if name:
        parameters["UUID"] = action_id(name)
    return {
        "WFWorkflowActionIdentifier": f"is.workflow.actions.{identifier}",
        "WFWorkflowActionParameters": parameters,
    }


def output(name, label):
    return {"Type": "ActionOutput", "OutputUUID": action_id(name), "OutputName": label}


def attachment(variable):
    return {"Value": variable, "WFSerializationType": "WFTextTokenAttachment"}


def text(value, variable=None):
    token = {"string": value}
    if variable:
        token["attachmentsByRange"] = {f"{{{len(value)}, 1}}": variable}
        token["string"] += "\ufffc"
    return {"Value": token, "WFSerializationType": "WFTextTokenString"}


def dictionary(**values):
    return {
        "Value": {
            "WFDictionaryFieldValueItems": [
                {"WFItemType": 0, "WFKey": text(key), "WFValue": value}
                for key, value in values.items()
            ]
        },
        "WFSerializationType": "WFDictionaryFieldValue",
    }


def value_or_ask(name, prompt=None, *, capture_group=False, number=False):
    matched = output(name + "-match", "Matches")
    group = action_id(name + "-condition")
    if capture_group:
        use_match = action("text.match.getgroup", WFGetGroupType="Group At Index", WFGroupIndex=1,
                           matches=attachment(matched))
    else:
        use_match = action("gettext", WFTextActionText=text("", matched))
    fallback = action("gettext", WFTextActionText="") if prompt is None else action(
        "ask", WFInputType="Number" if number else "Text", WFAskActionPrompt=prompt,
        **({"WFAskActionAllowsDecimalNumbers": True, "WFAskActionAllowsNegativeNumbers": False} if number else {}),
    )
    return [
        action("conditional", GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=100,
               WFInput={"Type": "Variable", "Variable": attachment(matched)}),
        use_match,
        action("conditional", GroupingIdentifier=group, WFControlFlowMode=1),
        fallback,
        action("conditional", name, GroupingIdentifier=group, WFControlFlowMode=2),
    ]


def save_actions(prefix, prompt, **fields):
    def name(label):
        return prefix + label

    receipt = output("receipt-image", "If Result")
    auth = dictionary(Authorization=text("Bearer ", output("key", "Text")))
    category_group = action_id(name("category-condition"))
    category_response = output(name("category-response"), "Contents of URL")
    categories = output(name("categories"), "Dictionary Value")
    return [
        action("downloadurl", name("category-response"), WFURL=ENDPOINT, WFHTTPMethod="GET", WFHTTPHeaders=auth),
        action("getvalueforkey", name("categories"), WFGetDictionaryValueType="Value", WFDictionaryKey="categories",
               WFInput=attachment(category_response)),
        action("conditional", GroupingIdentifier=category_group, WFControlFlowMode=0, WFCondition=101,
               WFInput={"Type": "Variable", "Variable": attachment(categories)}),
        action("getvalueforkey", name("category-error"), WFGetDictionaryValueType="Value", WFDictionaryKey="message",
               WFInput=attachment(category_response)),
        action("notification", WFNotificationActionTitle="Cuenta", WFNotificationActionSound=False,
               WFNotificationActionBody=text("", output(name("category-error"), "Dictionary Value"))),
        action("exit"),
        action("conditional", GroupingIdentifier=category_group, WFControlFlowMode=2),
        action("choosefromlist", name("category"), WFInput=attachment(categories),
               WFChooseFromListActionPrompt=prompt, WFChooseFromListActionSelectMultiple=False),
        action("image.convert", name("jpeg"), WFInput=attachment(receipt),
               WFImageFormat="JPEG", WFImageCompressionQuality=0.8, WFImagePreserveMetadata=False),
        action("base64encode", name("image"), WFInput=attachment(output(name("jpeg"), "Converted Image")),
               WFEncodeMode="Encode", WFBase64LineBreakMode="None"),
        action("downloadurl", name("response"), WFURL=ENDPOINT, WFHTTPMethod="POST", WFHTTPBodyType="JSON",
               WFHTTPHeaders=auth, WFJSONValues=dictionary(
                   **fields, category=text("", output(name("category"), "Chosen Item")),
                   image=text("", output(name("image"), "Base64 Encoded")),
               )),
        action("getvalueforkey", name("message"), WFGetDictionaryValueType="Value", WFDictionaryKey="message",
               WFInput=attachment(output(name("response"), "Contents of URL"))),
        action("notification", WFNotificationActionTitle="Cuenta", WFNotificationActionSound=False,
               WFNotificationActionBody=text("", output(name("message"), "Dictionary Value"))),
    ]


def workflow():
    shared_input = {"Type": "ExtensionInput"}
    input_group = action_id("receipt-input-condition")
    ocr = output("ocr", "Text from Image")
    direction = output("direction", "Matches")
    direction_group = action_id("direction-condition")
    bank_group = action_id("bank-condition")
    bank_match = output("bcp-match", "Matches")
    amount = output("amount", "If Result")
    matches = (
        ("amount-match", AMOUNT),
        ("recipient-match", RECIPIENT),
        ("date-match", r"(?i)(?<![\p{L}\p{N}])" + DATE),
        ("operation-match", OPERATION),
        ("note-match", NOTE),
    )
    return {
        "WFWorkflowName": "Guardar en Cuenta con comprobante",
        "WFWorkflowClientVersion": "5037.0.17",
        "WFWorkflowMinimumClientVersion": 1106,
        "WFWorkflowMinimumClientVersionString": "1106",
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": 2071128575, "WFWorkflowIconGlyphNumber": 59511},
        "WFWorkflowTypes": ["ActionExtension"],
        "WFWorkflowInputContentItemClasses": ["WFImageContentItem", "WFGenericFileContentItem"],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowHasShortcutInputVariables": True,
        "WFWorkflowImportQuestions": [{
            "ActionIndex": 1,
            "Category": "Parameter",
            "ParameterKey": "WFTextActionText",
            "Text": "Pega la clave de Conta Medina → Yape en iPhone.",
            "DefaultValue": "",
        }],
        "WFWorkflowActions": [
            action("comment", WFCommentActionText=(
                "Con la constancia de Yape o BCP visible, toca dos veces la parte de atrás del iPhone. "
                "El atajo lee una captura en el iPhone. También acepta una constancia desde Compartir. "
                "Elige un rubro de Cuenta y el atajo guarda la imagen como comprobante. La nota se usa como descripción. "
                "Si falta un dato necesario, el atajo te lo pide."
            )),
            action("gettext", "key", WFTextActionText=KEY_PLACEHOLDER),
            action("conditional", GroupingIdentifier=input_group, WFControlFlowMode=0, WFCondition=100,
                   WFInput={"Type": "Variable", "Variable": attachment(shared_input)}),
            action("detect.images", WFInput=attachment(shared_input)),
            action("conditional", GroupingIdentifier=input_group, WFControlFlowMode=1),
            action("takescreenshot"),
            action("conditional", "receipt-image", GroupingIdentifier=input_group, WFControlFlowMode=2),
            action("extracttextfromimage", "ocr", WFImage=attachment(output("receipt-image", "If Result"))),
            action("text.match", "bcp-match", WFMatchTextPattern=BCP_RECEIPT, text=text("", ocr)),
            action("conditional", GroupingIdentifier=bank_group, WFControlFlowMode=0, WFCondition=100,
                   WFInput={"Type": "Variable", "Variable": attachment(bank_match)}),
            *save_actions("bcp-", "Elige el rubro para guardar este gasto de BCP",
                          version=text("7"), bcpText=text("", ocr)),
            action("conditional", GroupingIdentifier=bank_group, WFControlFlowMode=1),
            action("text.match", "direction", WFMatchTextPattern=DIRECTION, text=text("", ocr)),
            action("conditional", GroupingIdentifier=direction_group, WFControlFlowMode=0, WFCondition=101,
                   WFInput={"Type": "Variable", "Variable": attachment(direction)}),
            action("notification", WFNotificationActionTitle="Cuenta", WFNotificationActionSound=False,
                   WFNotificationActionBody=text("Abre una constancia de Yape o BCP e inténtalo de nuevo.")),
            action("exit"),
            action("conditional", GroupingIdentifier=direction_group, WFControlFlowMode=2),
            *(action("text.match", name, WFMatchTextPattern=pattern, text=text("", ocr)) for name, pattern in matches),
            *value_or_ask("amount", "¿Cuánto dice la constancia? Escribe el importe en soles.", capture_group=True, number=True),
            *value_or_ask("recipient", "¿A quién le yapeaste? Escribe el nombre que aparece en la constancia."),
            *value_or_ask("date", "Escribe la fecha que aparece en la constancia (día/mes/año)."),
            *value_or_ask("operation", "Escribe el Nro. de operación tal como aparece, incluidos los ceros iniciales.", capture_group=True),
            *value_or_ask("note", capture_group=True),
            *save_actions("", text("Elige el rubro para S/ ", amount), version=text("6"),
                          direction=text("", direction), amount=text("", amount),
                          recipient=text("", output("recipient", "If Result")),
                          date=text("", output("date", "If Result")),
                          operation=text("", output("operation", "If Result")),
                          note=text("", output("note", "If Result"))),
            action("conditional", GroupingIdentifier=bank_group, WFControlFlowMode=2),
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    with parser.parse_args().output.open("wb") as file:
        plistlib.dump(workflow(), file, fmt=plistlib.FMT_BINARY, sort_keys=False)
