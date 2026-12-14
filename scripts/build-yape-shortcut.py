"""Generate the unsigned Guardar en Cuenta workflow for distribution signing."""

import argparse
import plistlib
import uuid
from pathlib import Path

ENDPOINT = "https://contabilidad-medina.vercel.app/api/yape-shortcut"
KEY_PLACEHOLDER = "PEGA_AQUI_LA_CLAVE_DE_GUARDAR_EN_CUENTA"
DIRECTION = (
    r"(?im)^\h*[¡!¿?]*\h*(?:listo[,!:]?\h+)?"
    r"(?:yapeaste|enviaste\h+(?:(?:un|tu)\h+)?yapeo|(?:yapeo|pago)\h+enviad[oa]"
    r"|te\h+yapearon|recibiste\h+(?:(?:un|tu)\h+)?yapeo|(?:yapeo|pago)\h+recibid[oa])\b"
)
AMOUNT = r"(?im)^\h*[s5]\h*[/／]\.?\s*[0-9]{1,3}(?:\h*[.,]\h*[0-9]{1,2})?(?=\s|$)"
DETAILS = (
    AMOUNT
    + r"\s+[\p{L}][\p{L}\p{M}0-9 .,'’&*()\-]{0,159}?"
    + r"(?:\h*\R\h*[\p{L}][\p{L}\p{M} .,'’&*()\-]{0,75}?)?"
    + r"\s+[^\p{L}\p{N}\r\n]*[0-9]{1,2}"
    + r"(?:\s+(?:de\s+)?[a-z]{3,10}\.?\s+(?:de\s+)?|[/.-][0-9]{1,2}[/.-])[0-9]{4}\b"
)
OPERATION = (
    r"(?im)\boperaci[oó]n[ \t:|#.\-]*(?:\R\h*)?"
    r"(?:(?:[*•×xX]{2,}\h*){1,3}[0-9]{3}\h*\R\h*)?"
    r"(?:(?:destino\h*[:\-]?\s*)?yape\h*\R\h*)?"
    r"([0-9](?:\h?[0-9]){4,29})(?!\h*[0-9])"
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


def workflow():
    ocr = output("ocr", "Text from Image")
    matches = (
        ("direction", DIRECTION),
        ("amount", AMOUNT),
        ("details", DETAILS),
        ("operation-match", OPERATION),
    )
    return {
        "WFWorkflowName": "Guardar en Cuenta",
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
                "Desde la constancia de un yapeo enviado de menos de S/ 10, toca Compartir → Guardar en Cuenta. "
                "El iPhone lee la constancia y envía a Conta Medina el monto, destinatario, fecha y número de operación."
            )),
            action("gettext", "key", WFTextActionText=KEY_PLACEHOLDER),
            action("detect.images", "images", WFInput=attachment({"Type": "ExtensionInput"})),
            action("extracttextfromimage", "ocr", WFImage=attachment(output("images", "Images"))),
            *(action("text.match", name, WFMatchTextPattern=pattern, text=text("", ocr)) for name, pattern in matches),
            action("text.match.getgroup", "operation", WFGetGroupType="Group At Index", WFGroupIndex=1,
                   matches=attachment(output("operation-match", "Matches"))),
            action(
                "downloadurl", "response", WFURL=ENDPOINT, WFHTTPMethod="POST", WFHTTPBodyType="JSON",
                WFHTTPHeaders=dictionary(Authorization=text("Bearer ", output("key", "Text"))),
                WFJSONValues=dictionary(
                    direction=text("", output("direction", "Matches")),
                    amount=text("", output("amount", "Matches")),
                    header=text("", output("details", "Matches")),
                    operation=text("", output("operation", "Group from Matched Text")),
                ),
            ),
            action("getvalueforkey", "message", WFGetDictionaryValueType="Value", WFDictionaryKey="message",
                   WFInput=attachment(output("response", "Contents of URL"))),
            action("showresult", Text=text("", output("message", "Dictionary Value"))),
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    with parser.parse_args().output.open("wb") as file:
        plistlib.dump(workflow(), file, fmt=plistlib.FMT_BINARY, sort_keys=False)
