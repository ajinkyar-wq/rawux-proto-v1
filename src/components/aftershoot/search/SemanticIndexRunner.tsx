import { useEffect } from "react";
import { useCullStore } from "@/features/import/store/useCullStore";
import { SAMPLE_COUNT, sampleThumbUrl } from "../cull-data";
import { disposeSemanticIndex, indexSamples } from "./semantic-index";

// Embeds the open album's distinct sample photos with CLIP for search and AI
// sections. Mounted while an album is open; re-indexes when another album
// opens (cached photos are skipped).
export function SemanticIndexRunner() {
  const session = useCullStore((s) => s.albumSession);
  useEffect(() => {
    indexSamples(Array.from({ length: SAMPLE_COUNT }, (_, i) => sampleThumbUrl(i)));
  }, [session]);
  useEffect(() => () => disposeSemanticIndex(), []);
  return null;
}
