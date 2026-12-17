"""Generate the unsigned Conta Medina Apple Pay workflow for distribution signing.

Reproduce el atajo original (clave, fecha ISO y envío de Amount/Merchant de la
transacción de Wallet a /api/apple-pay) y agrega al final una notificación con
el "message" que devuelve el servidor: "Guardado en Conta Medina: S/ 2.50 · …"
o el motivo si no se guardó. Antes la respuesta se descartaba.
"""

import argparse
import plistlib
import uuid
from pathlib import Path

ENDPOINT = "https://contabilidad-medina.vercel.app/api/apple-pay"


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


def transaction(prop):
    """Propiedad de la transacción de Wallet que dispara la automatización."""
    return {"Type": "ExtensionInput",
            "Aggrandizements": [{"Type": "WFPropertyVariableAggrandizement", "PropertyName": prop}]}


def dictionary(**values):
    return {
        "Value": {"WFDictionaryFieldValueItems": [
            {"WFItemType": 0, "WFKey": text(key), "WFValue": value} for key, value in values.items()
        ]},
        "WFSerializationType": "WFDictionaryFieldValue",
    }


def workflow():
    actions = [
        action("gettext", "key", WFTextActionText=text("")),
        action("format.date", "date", WFDateFormatStyle="Custom", WFTimeFormatStyle="Long",
               WFDateFormat="yyyy-MM-dd'T'HH:mm:ssZZZZZ",
               WFDate=text("", {"Type": "CurrentDate"})),
        action("downloadurl", "response", WFURL=text(ENDPOINT), WFHTTPMethod="POST", WFHTTPBodyType="JSON",
               ShowHeaders=True,
               WFHTTPHeaders=dictionary(Authorization=text("Bearer ", output("key", "Text"))),
               WFJSONValues=dictionary(
                   amount=text("", transaction("Amount")),
                   merchant=text("", transaction("Merchant")),
                   currency=text("PEN"),
                   occurredAt=text("", output("date", "Formatted Date")),
               )),
        action("getvalueforkey", "message", WFGetDictionaryValueType="Value", WFDictionaryKey="message",
               WFInput=attachment(output("response", "Contents of URL"))),
        action("notification", WFNotificationActionTitle="Conta Medina", WFNotificationActionSound=False,
               WFNotificationActionBody=text("", output("message", "Dictionary Value"))),
    ]
    return {
        "WFWorkflowHasShortcutInputVariables": True,
        "WFWorkflowMinimumClientVersionString": "1106",
        "WFWorkflowMinimumClientVersion": 1106,
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": -12365313, "WFWorkflowIconGlyphNumber": 61440},
        "WFWorkflowClientVersion": "5037.0.17",
        "WFWorkflowActions": actions,
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowInputContentItemClasses": [],
        "WFWorkflowImportQuestions": [{
            "Category": "Parameter", "ParameterKey": "WFTextActionText", "ActionIndex": 0,
            "Text": "Pega la clave generada en Conta Medina > Privacidad > Apple Pay en iPhone.", "DefaultValue": "",
        }],
        "WFWorkflowTypes": ["WFWorkflowTypeShowInSearch"],
        "WFQuickActionSurfaces": [],
        "WFWorkflowTriggers": [{
            "WFTriggerIdentifier": "WFWalletTransactionTrigger",
            "WFTriggerUUID": action_id("wallet-trigger"),
            "WFTriggerSerializedParameters": {},
        }],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    with parser.parse_args().output.open("wb") as file:
        plistlib.dump(workflow(), file, fmt=plistlib.FMT_BINARY, sort_keys=False)


if __name__ == "__main__":
    main()
