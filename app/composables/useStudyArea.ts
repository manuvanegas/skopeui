import { hasStudyArea } from "@/utils/studyArea";
import { wrapLongitudes } from "@/utils/maplibre/geometry";
import { useMessagesStore } from "@/stores/messages";
import { useDatasetStore } from "@/stores/dataset";
import { usePersistenceStorage } from "@/composables/usePersistenceStorage";

/** Dataset-scoped persistence for the single active, normalized study feature.
 * Saved and restored areas have longitudes in -180..180 (wrapLongitudes), so
 * one dragged past the map's edge, or saved by an earlier version on another
 * world copy, reaches the API intact. */
export function useStudyArea() {
  const datasetStore = useDatasetStore();
  const messages = useMessagesStore();
  const persistenceStorage = usePersistenceStorage(() => {
    const warning =
      "Browser storage is unavailable. Study-area changes may be lost when you reload.";
    if (!messages.messages.some((message) => message.message === warning))
      messages.warning(warning);
  });

  function restore() {
    if (datasetStore.hasGeoJson) {
      return;
    }
    const key = datasetStore.geoJsonKey;
    const geoJson = Object.hasOwn(datasetStore.unpersistedStudyAreas, key)
      ? datasetStore.unpersistedStudyAreas[key]
      : persistenceStorage.get(key) || null;
    let restored: unknown = null;
    try {
      if (hasStudyArea(geoJson)) restored = wrapLongitudes(geoJson);
    } catch (error) {
      messages.warning(
        `Unable to restore the saved study area. ${error instanceof Error ? error.message : ""} Draw or upload a replacement.`,
      );
    }
    datasetStore.setGeoJson(restored);
  }

  function clear() {
    const key = datasetStore.geoJsonKey;
    if (persistenceStorage.remove(key))
      delete datasetStore.unpersistedStudyAreas[key];
    else datasetStore.unpersistedStudyAreas[key] = null;
    datasetStore.clearGeoJson();
  }

  function save(drawn: unknown) {
    const geoJson = wrapLongitudes(drawn);
    const key = datasetStore.geoJsonKey;
    if (persistenceStorage.set(key, geoJson))
      delete datasetStore.unpersistedStudyAreas[key];
    else datasetStore.unpersistedStudyAreas[key] = geoJson;
    datasetStore.setGeoJson(geoJson);
  }

  return { restore, save, clear };
}
