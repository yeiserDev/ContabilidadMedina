"""Generate the unsigned Guardar en Cuenta workflow for distribution signing."""

import argparse
import plistlib
import uuid
from pathlib import Path

ENDPOINT = "https://contabilidad-medina.vercel.app/api/yape-shortcut"
KEY_PLACEHOLDER = "PEGA_AQUI_LA_CLAVE_DE_GUARDAR_EN_CUENTA"
HEADER = (
    r"(?im)^\h*[¡!]*\h*yapeaste[!. \t]*(?:\R\h*compartir|compartir)?\h*\R"
    r"(?:\h*\R)*\h*s\h*/\h*(?:\R\h*)?\d{1,3}(?:[.,]\d{1,2})?\h*\R"
    r"(?:\h*\R)*\h*[^\r\n]{2,160}\R(?:\h*\R)*"
    r"[^\p{L}\d\r\n]*\d{1,2}(?:\h+(?:de\h+)?[a-z]{3,10}\.?\h+(?:de\h+)?|[/.-]\d{1,2}[/.-])\d{4}\b"
)
OPERATION = r"(?im)^\h*(?:n(?:ro\.?|\.?[º°]|[o.]|[úu]mero)\h+de\h+)?operaci[oó]n[\s:]*(?:\d{5,30})(?!\d)"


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
            action("extracttextfromimage", "ocr", WFImage=attachment({"Type": "ExtensionInput"})),
            action("text.match", "header", WFMatchTextPattern=HEADER, text=text("", ocr)),
            action("text.match", "operation", WFMatchTextPattern=OPERATION, text=text("", ocr)),
            action(
                "downloadurl", "response", WFURL=ENDPOINT, WFHTTPMethod="POST", WFHTTPBodyType="JSON",
                WFHTTPHeaders=dictionary(Authorization=text("Bearer ", output("key", "Text"))),
                WFJSONValues=dictionary(
                    header=text("", output("header", "Matches")),
                    operation=text("", output("operation", "Matches")),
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
