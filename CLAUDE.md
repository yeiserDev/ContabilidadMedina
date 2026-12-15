@AGENTS.md

# Reglas para cualquier proyecto

## Producción y publicación
- NUNCA hagas push a la rama de producción (main/master), deploy ni nada que publique sin
  mi confirmación explícita en ESE momento. Un "súbelo" anterior no vale para cambios nuevos.
- Antes de publicar, verifica que lo que está en producción venga del repositorio:
  si el último deploy de producción no corresponde al último commit (por ejemplo, se publicó
  con `vercel deploy` o hay cambios locales sin subir), NO publiques. Avísame primero.
- No asumas que el repositorio refleja lo que está publicado.
- Trabaja en una rama aparte. Los cambios visuales se muestran en un deploy de preview
  y yo los apruebo antes de pasarlos a producción.

## Si algo sale mal
- Detente y explícame qué pasó antes de hacer otro push.
- Para deshacer en producción, primero propón volver al deploy anterior (rollback/promote).
  No arregles con más commits a producción sin preguntarme.
- Nunca uses force push, ni borres o sobrescribas trabajo que no hiciste tú, sin preguntarme.

## Trabajo de otros
- Si hay cambios que no reconoces (locales, en otra rama o publicados por otro medio),
  pregunta antes de tocarlos o de reemplazarlos.
