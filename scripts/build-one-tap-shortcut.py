"""Genera «Guardar gasto» sin firmar: el atajo de un solo gesto (versión 8).

El iPhone solo captura, lee el texto y lo envía con la imagen. El servidor
(app/api/yape-shortcut) reconoce la constancia, elige el rubro y responde un
mensaje. Si no está seguro del rubro responde además `categories`: el atajo
muestra esa lista y reenvía con la elección. Si responde `url` abre esa página
(la confirmación animada); si no, muestra `message` como notificación. Un banco nuevo o un cambio de
diseño se arregla en el servidor sin volver a firmar.
"""

import argparse
import plistlib
import runpy
from pathlib import Path

BASE = runpy.run_path(str(Path(__file__).with_name("build-yape-shortcut.py")), run_name="base")
action, action_id, attachment = BASE["action"], BASE["action_id"], BASE["attachment"]
dictionary, output, text = BASE["dictionary"], BASE["output"], BASE["text"]
ENDPOINT, KEY_PLACEHOLDER = BASE["ENDPOINT"], BASE["KEY_PLACEHOLDER"]


def workflow():
    shared = {"Type": "ExtensionInput"}
    input_group = action_id("one-tap-input-condition")
    ask_group = action_id("one-tap-ask-condition")
    receipt = output("one-tap-receipt", "If Result")
    categories = output("one-tap-categories", "Dictionary Value")

    def send(name, **extra):
        return action(
            "downloadurl", name, WFURL=ENDPOINT, WFHTTPMethod="POST", WFHTTPBodyType="JSON",
            WFHTTPHeaders=dictionary(Authorization=text("Bearer ", output("one-tap-key", "Text"))),
            WFJSONValues=dictionary(
                version=text("8"), text=text("", output("one-tap-ocr", "Text from Image")),
                image=text("", output("one-tap-image", "Base64 Encoded")), **extra,
            ))

    def value(name, key, response):
        return action("getvalueforkey", name, WFGetDictionaryValueType="Value", WFDictionaryKey=key,
                      WFInput=attachment(output(response, "Contents of URL")))

    def notify(name):
        return action("notification", WFNotificationActionTitle="Conta Medina", WFNotificationActionSound=False,
                      WFNotificationActionBody=text("", output(name, "Dictionary Value")))

    def confirm(name, response):
        """Abre la pantalla animada; sin ella (clave inválida, por ejemplo), notifica."""
        group = action_id(name + "-condition")
        page = output(name + "-url", "Dictionary Value")
        return [
            value(name + "-message", "message", response),
            value(name + "-url", "url", response),
            action("conditional", GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=100,
                   WFInput={"Type": "Variable", "Variable": attachment(page)}),
            action("showwebpage", WFURL=text("", page), WFEnterSafariReader=False),
            action("conditional", GroupingIdentifier=group, WFControlFlowMode=1),
            notify(name + "-message"),
            action("conditional", GroupingIdentifier=group, WFControlFlowMode=2),
        ]

    return {
        "WFWorkflowName": "Guardar gasto",
        "WFWorkflowClientVersion": "5037.0.17",
        "WFWorkflowMinimumClientVersion": 1106,
        "WFWorkflowMinimumClientVersionString": "1106",
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": 463140863, "WFWorkflowIconGlyphNumber": 59511},
        "WFWorkflowTypes": ["ActionExtension"],
        "WFWorkflowInputContentItemClasses": ["WFImageContentItem", "WFGenericFileContentItem"],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowHasShortcutInputVariables": True,
        "WFWorkflowImportQuestions": [{
            "ActionIndex": 1,
            "Category": "Parameter",
            "ParameterKey": "WFTextActionText",
            "Text": "Pega tu clave de Conta Medina (Yape en iPhone).",
            "DefaultValue": "",
        }],
        "WFWorkflowActions": [
            action("comment", WFCommentActionText=(
                "Con la constancia abierta, toca dos veces la parte de atrás del iPhone. "
                "Conta Medina la lee y la guarda con su captura. Solo pregunta el rubro si no conoce a la persona "
                "o si le has puesto rubros distintos. También funciona desde Compartir."
            )),
            action("gettext", "one-tap-key", WFTextActionText=KEY_PLACEHOLDER),
            action("conditional", GroupingIdentifier=input_group, WFControlFlowMode=0, WFCondition=100,
                   WFInput={"Type": "Variable", "Variable": attachment(shared)}),
            action("detect.images", WFInput=attachment(shared)),
            action("conditional", GroupingIdentifier=input_group, WFControlFlowMode=1),
            action("takescreenshot"),
            action("conditional", "one-tap-receipt", GroupingIdentifier=input_group, WFControlFlowMode=2),
            action("extracttextfromimage", "one-tap-ocr", WFImage=attachment(receipt)),
            action("image.convert", "one-tap-jpeg", WFInput=attachment(receipt),
                   WFImageFormat="JPEG", WFImageCompressionQuality=0.8, WFImagePreserveMetadata=False),
            action("base64encode", "one-tap-image", WFInput=attachment(output("one-tap-jpeg", "Converted Image")),
                   WFEncodeMode="Encode", WFBase64LineBreakMode="None"),
            send("one-tap-response"),
            value("one-tap-question", "message", "one-tap-response"),
            value("one-tap-categories", "categories", "one-tap-response"),
            action("conditional", GroupingIdentifier=ask_group, WFControlFlowMode=0, WFCondition=100,
                   WFInput={"Type": "Variable", "Variable": attachment(categories)}),
            action("choosefromlist", "one-tap-category", WFInput=attachment(categories),
                   WFChooseFromListActionPrompt=text("", output("one-tap-question", "Dictionary Value")),
                   WFChooseFromListActionSelectMultiple=False),
            send("one-tap-final", category=text("", output("one-tap-category", "Chosen Item"))),
            *confirm("one-tap-chosen", "one-tap-final"),
            action("conditional", GroupingIdentifier=ask_group, WFControlFlowMode=1),
            *confirm("one-tap-direct", "one-tap-response"),
            action("conditional", GroupingIdentifier=ask_group, WFControlFlowMode=2),
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    with parser.parse_args().output.open("wb") as file:
        plistlib.dump(workflow(), file, fmt=plistlib.FMT_BINARY, sort_keys=False)
